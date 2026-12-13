# PostgreSQL 18 development migration

`compose.dev.yaml` uses the `postgres-18-data` volume for PostgreSQL 18. It
keeps the earlier `postgres-data` volume unchanged.

For a new development database, run:

```bash
docker compose -f compose.dev.yaml up postgres -d
pnpm exec prisma migrate deploy
```

PostgreSQL 18 cannot start directly from a PostgreSQL 15 volume. To retain local
development data, export it from a temporary PostgreSQL 15 container, then
restore it into PostgreSQL 18:

```bash
docker run --detach --name ring-postgres-15-export \
  --env POSTGRES_USER=postgres \
  --env POSTGRES_PASSWORD=postgres \
  --env POSTGRES_DB=ring \
  --volume postgres-data:/var/lib/postgresql/data \
  postgres:15-alpine

docker exec ring-postgres-15-export pg_isready -U postgres -d ring
docker exec ring-postgres-15-export pg_dumpall -U postgres > ring-postgres-15.sql
docker stop ring-postgres-15-export
docker rm ring-postgres-15-export

docker compose -f compose.dev.yaml up postgres -d
docker exec -i ring-postgres psql -U postgres -d postgres < ring-postgres-15.sql
pnpm exec prisma migrate deploy
```

Keep `postgres-data` until the restored database is verified. The PostgreSQL 18
data stays in `postgres-18-data`.
