# Control-plane database migrations

## Current state

The first control-plane migration is in `apps/api/migrations/1797595916052_control-plane-v1.sql`; its data model is described in [`DATA-MODEL.md`](DATA-MODEL.md). The migration creates DSK users and external identity mappings, organizations and memberships, and projects and project memberships. It does not seed an owner or any user data. The API never runs migrations automatically on startup.

CI starts a temporary PostgreSQL 17 service, applies the migration, checks schema constraints and relationships, rolls it back, and verifies the rollback. The latest run for this change passed; the workflow never touches a developer or production database.

## Local setup

Copy both examples once, then start the local PostgreSQL service:

```bash
cp .env.example .env
cp .env.migrations.example .env.migrations
docker compose up -d
```

The API reads `DATABASE_URL` from `.env`. Migration commands read `MIGRATION_DATABASE_URL` from the separately ignored `.env.migrations` file. The local example reuses the Compose bootstrap account for convenience only; it is privileged and must not be reused for shared or production data.

Apply the v1 schema explicitly:

```bash
pnpm db:migrate
pnpm db:verify-schema
```

The runner uses PostgreSQL advisory locking, wraps pending migrations in one transaction, and records applied migrations in `public.dsk_platform_migrations`. Even when there are no application migrations, `db:migrate` creates that tracking table before reporting that there is nothing to run.

`db:verify-schema` performs transactional smoke checks for UUID defaults, identity uniqueness, organization ownership, project/org membership integrity, cascading revocation and timestamp triggers. It rolls back its test rows. Run it only against a database with the v1 migration applied.

## Rollback

For a local disposable database only, the previous migration can be rolled back with:

```bash
pnpm db:migrate:down
pnpm db:verify-rollback
```

The down migration removes the v1 application tables and functions. A production rollback can destroy or invalidate data. Prefer a reviewed forward-fix and a tested backup/restore plan; do not run `db:migrate:down` in production as routine recovery.

## Deployment and credentials

The release job must provide `MIGRATION_DATABASE_URL` from a secret manager and run migrations as an explicit deployment step before deploying code that depends on the new schema. Give that credential only to the migration job and use a dedicated least-privilege migration role. The API process should receive only its runtime `DATABASE_URL`; it must not run migrations or connect as the PostgreSQL superuser/table owner. Never commit real `.env` files or database credentials.
