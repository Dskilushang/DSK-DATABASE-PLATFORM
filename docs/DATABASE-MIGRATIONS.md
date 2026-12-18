# Control-plane database migrations

## Status

The migration runner is configured, but there is **no application schema or migration yet**. `docs/DATA-MODEL.md` remains a proposal and is not authorization to create those tables. In particular, do not infer a platform owner, user, organization, or project from this scaffold.

Migrations are a deployment/release step and are never run automatically when the NestJS API starts. Customer database provisioning and customer data-plane schemas are separate work.

## Local setup

Copy both examples once, then start the local PostgreSQL service:

```bash
cp .env.example .env
cp .env.migrations.example .env.migrations
docker compose up -d
```

The API reads `DATABASE_URL` from `.env`. Migration commands read `MIGRATION_DATABASE_URL` from the separately ignored `.env.migrations` file, so the migration credential is not part of the API's normal runtime configuration. The local example reuses the Compose bootstrap account for convenience only; it is not a production role.

## Workflow

After the control-plane schema has been reviewed and approved, create a timestamped SQL migration:

```bash
pnpm db:migrate:create -- add_descriptive_migration_name
```

Replace the placeholder with a name; inspect and edit the generated file in `apps/api/migrations/`. SQL migrations use `-- Up Migration` and `-- Down Migration` sections. Review both directions, and never rewrite a migration that has already been applied to a shared environment; create a follow-up migration instead.

Apply pending migrations explicitly:

```bash
pnpm db:migrate
```

The runner uses PostgreSQL advisory locking and wraps all pending migrations in one transaction. It records applied migrations in `public.dsk_platform_migrations`. Even with no application migration files, invoking `db:migrate` creates that tracking table before reporting that there is nothing to run, so do not run it against an environment casually.

For a local disposable database only, the previous migration can be rolled back with:

```bash
pnpm db:migrate:down
```

A production rollback can destroy or invalidate data. Prefer a reviewed forward-fix and a tested backup/restore plan; do not run `db:migrate:down` in production as routine recovery.

## Deployment and credentials

The release job must provide `MIGRATION_DATABASE_URL` from a secret manager and run migrations as an explicit deployment step before deploying code that depends on the new schema. Give that credential only to the migration job and use a dedicated least-privilege migration role. The API process should receive only its runtime `DATABASE_URL`; it must not run migrations or connect as the PostgreSQL superuser/table owner. Never commit real `.env` files or database credentials.
