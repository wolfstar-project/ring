# Agent Instructions

The authoritative agent guidance for this repository lives in
[.github/copilot-instructions.md](.github/copilot-instructions.md). All
planners, reviewers, and implementers must read that file first — it documents
the architecture, naming conventions, import aliases, command/API patterns, and
the pre-commit checklist (`pnpm build`, `pnpm lint:fix`, `pnpm prisma:generate`
when the contract changes).

## Quick reference

- Package manager: `pnpm`
- Build: `pnpm build` (Stars CLI — `@wolfstar/cli`, backed by tsdown/rolldown;
  config in `stars.config.ts`)
- Lint + format: `pnpm lint` (oxlint + oxfmt --check); auto-fix with
  `pnpm lint:fix`
- Data contract: `src/contract.prisma`; output in `src/generated/prisma/`,
  regenerate with `pnpm prisma:generate`
- Guild limit defaults and ranges: `src/lib/common/limits.ts`
  (`LimitDefinitions`)
- Plans produced by **prometheus** are stored under `.atlas/plans/`.
- Conventional Commits are required; PR titles are linted by CI with a sticky
  comment on failures.

## Cursor Cloud specific instructions

### Node.js

`package.json` requires **Node >= 24**. Activate Node 24 before any `pnpm`
command if the VM default is older.

### Infrastructure (PostgreSQL)

Start the database (once per VM session):

```bash
docker compose -f compose.dev.yaml up postgres -d
```

PostgreSQL runs on **v18**, using the `postgres-18-data` volume. A VM session
with data in the older `postgres-data` volume (pre-v18) needs a dump/restore
first — see [docs/postgresql-18-migration.md](docs/postgresql-18-migration.md).

`docker compose -f compose.dev.yaml up --build` also starts Redis and builds and
runs the bot in a container (ports 3000 and 3001, bound to `127.0.0.1`). The
image does not apply migrations when it starts: run `pnpm migrate:deploy` from
the host.

The `pnpm` image tag in the `Dockerfile` follows `packageManager` in
`package.json`. The runtime image has no pnpm.

Override in `src/.env.local` (gitignored):

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/ring?schema=public"
```

The pre-deploy command in production is `node scripts/deploy-database.ts`, see
[docs/prisma-8-migration.md](docs/prisma-8-migration.md).

Apply migrations after Postgres is healthy:

```bash
pnpm prisma:generate
pnpm exec prisma db migrate
```

### Environment variables

Copy `src/.env` values into `src/.env.local` for local overrides. The HTTP
framework requires non-empty `DISCORD_PUBLIC_KEY` and `DISCORD_TOKEN` to boot.
`INTERNAL_API_STARYL_TOKEN` must match Staryl's `INTERNAL_RING_TOKEN`.

### Running the app

| Service                   | Port | Purpose                             |
| ------------------------- | ---- | ----------------------------------- |
| Discord HTTP interactions | 3000 | Slash commands (`HTTP_PORT`)        |
| Guild config API          | 3001 | `@wolfstar/plugin-api` (`API_PORT`) |

```bash
pnpm dev          # stars dev (build + start, watches for changes)
pnpm lint         # oxlint + oxfmt
pnpm build        # stars build (CI also runs `stars prepare` then
                  # prisma:generate first — see Troubleshooting in
                  # copilot-instructions.md if prisma:generate fails on a
                  # clean/--ignore-scripts install)
```

Quick smoke test once running:

```bash
curl http://localhost:3001/
curl -H "Authorization: $INTERNAL_API_STARYL_TOKEN" http://localhost:3001/guilds/123456789012345678
```

There is **no automated test suite**; CI runs `pnpm lint`, `pnpm build` and
`pnpm check:boot`, which starts the built bot offline and calls both HTTP ports.
