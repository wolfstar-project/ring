# Prisma 8 migration

Ring uses Prisma 8. The data contract is `src/contract.prisma` and the
migrations are in `migrations/`. The `_prisma_migrations` table that Prisma 7
wrote stays in the database, unused.

## Deployments

The image applies the schema with one command. Run it as the pre-deploy command
of the platform, before the new version starts:

```bash
node scripts/deploy-database.ts
```

Outside the image, use `pnpm migrate:deploy`. It reads `DATABASE_URL` from the
environment or from the env files in `src/`. Set `DATABASE_MIGRATION_URL` when
`DATABASE_URL` goes through a transaction pooler.

The command is safe to run on every deployment:

| Database                     | What the command does            |
| ---------------------------- | -------------------------------- |
| Empty                        | `db migrate`                     |
| Made by Prisma 7, not signed | `db sign` baseline, `db migrate` |
| Signed                       | `db migrate`                     |

If the tables do not match the baseline, `db sign` fails and the command exits
with an error. The deployment then stops and the previous version keeps running.

If `db sign` reports missing tables or columns, the database lacks a Prisma 7
migration. Check out the last commit that used Prisma 7, run
`pnpm exec prisma migrate deploy`, then deploy again.

An unsigned database still serves the bot, which logs
`CONTRACT.SIGNATURE_MISSING` on its first query.

## Schema change

`migrations/app/refs/db.json` is the contract the next plan starts from. Move it
to the new end with `pnpm exec prisma migration ref set db <hash>`. CI checks
that the migrations are one chain that ends there
(`scripts/check-migrations.ts`).

```bash
pnpm prisma:generate
pnpm exec prisma migration plan --name <slug>
pnpm exec prisma db migrate
```
