# syntax=docker/dockerfile:1.29

# ================ #
#   Base Stage     #
# ================ #

# Do NOT pin to $BUILDPLATFORM: the `runner` stage inherits from `base`, so pinning
# the base image to the builder's architecture bakes build-host binaries (dumb-init,
# node, …) into the runtime image. Under a QEMU-emulated multi-arch build the arm64
# manifest entry then contains amd64 binaries (and vice versa), so the container
# crashes on start with `/usr/bin/dumb-init: Exec format error`. Omitting --platform
# lets Docker build natively for $TARGETPLATFORM so every binary matches the run arch.
FROM node:26-alpine AS base

WORKDIR /usr/src/app

ENV CI="true"
ENV LOG_LEVEL=info
ENV FORCE_COLOR=true

RUN apk add --no-cache dumb-init

ENTRYPOINT ["dumb-init", "--"]

# ================ #
#   pnpm Stage     #
# ================ #

# Only the stages that install or build need pnpm: the runtime image does not carry it.
FROM base AS pnpm

ENV PNPM_HOME="/pnpm"
ENV PATH="/opt/pnpm:$PNPM_HOME:$PATH"
ENV pnpm_config_store_dir="/pnpm/store"

# Node 25 and later no longer ship Corepack, so `corepack enable` exits 127 and no image builds.
# pnpm comes from its official image instead: a standalone binary, pinned to `packageManager` in
# package.json, with no npm install and nothing fetched at run time. Keep the two in step: on a
# mismatch pnpm downloads the `packageManager` version during the build.
COPY --from=ghcr.io/pnpm/pnpm:12.21.0-alpine /opt/pnpm /opt/pnpm

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./

# ================ #
#   Builder Stage  #
# ================ #

FROM pnpm AS builder

ENV NODE_ENV="development"

# Installed before the sources are copied, so a source change keeps this layer cached.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY prisma.config.ts prisma.config.ts
COPY scripts/ scripts/
COPY src/ src/
COPY tsconfig.base.json tsconfig.base.json
COPY stars.config.ts stars.config.ts

# `tsconfig.base.json` extends `.stars/tsconfig.app.json`, which `stars prepare` writes and git
# ignores. Without it `prisma contract emit` stops at "File './.stars/tsconfig.app.json' not found",
# as CI would without the same step.
RUN pnpm exec stars prepare \
    && pnpm run prisma:generate \
    && pnpm run build

# ================ #
#   Deps Stage     #
# ================ #

FROM pnpm AS deps

ENV NODE_ENV="production"

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --prod --frozen-lockfile

# ================ #
#   Runner Stage   #
# ================ #

FROM base AS runner

ENV NODE_ENV="production"
ENV NODE_OPTIONS="--enable-source-maps --max_old_space_size=4096"

# The manifests and the production `node_modules`, without pnpm or its store.
COPY --from=deps /usr/src/app ./
COPY --chown=node:node --from=builder /usr/src/app/dist dist
COPY --chown=node:node --from=builder /usr/src/app/src/.env src/.env

# What the pre-deploy command `node scripts/deploy-database.ts` reads. Copied after the install,
# which does not read them, so a schema change keeps the install layer cached.
COPY --chown=node:node prisma.config.ts prisma.config.ts
COPY --chown=node:node migrations/ migrations/
COPY --chown=node:node scripts/check-migrations.ts scripts/deploy-database.ts scripts/
COPY --chown=node:node src/contract.prisma src/contract.prisma
COPY --chown=node:node --from=builder /usr/src/app/src/generated/prisma src/generated/prisma

USER node

CMD [ "node", "dist/main.mjs" ]
