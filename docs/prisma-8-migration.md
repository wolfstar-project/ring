# Prisma 8 migration

Ring uses Prisma 8. The data contract is `src/contract.prisma` and the
migrations are in `migrations/`. The `_prisma_migrations` table that Prisma 7
wrote stays in the database, unused.

## Existing database

Sign each database that Prisma 7 migrated, once. This step changes no table of
Ring: it checks them against the contract and records its hash.

```bash
DATABASE_URL="postgresql://..." pnpm exec prisma db sign --no-advance-ref
```

If `db sign` reports missing tables or columns, the database lacks a Prisma 7
migration. Check out the last commit that used Prisma 7, run
`pnpm exec prisma migrate deploy`, then sign again.

Until the database is signed, the bot runs and logs `CONTRACT.SIGNATURE_MISSING`
on its first query.

## New database

```bash
pnpm exec prisma db migrate
```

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
