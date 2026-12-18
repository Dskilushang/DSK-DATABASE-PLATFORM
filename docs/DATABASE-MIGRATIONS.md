# Control-plane database migrations

## Current state

Migrations are ordered and tracked by PostgreSQL:

1. `apps/api/migrations/1797595916052_control-plane-v1.sql` creates DSK identities, organizations, memberships and projects.
2. `apps/api/migrations/1797602954898_platform-admin-bootstrap.sql` adds DSK-wide platform roles.
3. `apps/api/migrations/1797627946117_project-database-resources.sql` adds one control-plane resource record per provisioned project database; it does not itself create a customer database.

No migration seeds a user, organization or owner. The API never runs migrations automatically on startup. See [`DATA-MODEL.md`](DATA-MODEL.md) for the assumptions and role boundary.

CI starts a disposable PostgreSQL 17 service, applies all three migrations, checks schema constraints and relationships, and builds the API. It then runs real PostgreSQL identity/authorization checks and an isolated data-plane integration smoke test using a temporary non-superuser provisioner with `CREATEDB`/`CREATEROLE`. The smoke test verifies project isolation, project/member authorization, cross-project connection denial, credential rotation, recovery after a metadata-activation failure, and resource cleanup. The latest branch CI run passes these checks. CI also rolls back the three migrations in reverse order and verifies the complete rollback; it does not access a developer or production database. These results do not replace production hosting, security or operations review.

## Local setup

Copy both examples once, then start the local PostgreSQL service:

```bash
cp .env.example .env
cp .env.migrations.example .env.migrations
docker compose up -d
```

The API reads `DATABASE_URL` from `.env`. Migration commands read `MIGRATION_DATABASE_URL` from the separately ignored `.env.migrations` file. The local example reuses the Compose bootstrap account for convenience only; it is privileged and must not be reused for shared or production data.

Apply all pending control-plane migrations explicitly:

```bash
pnpm db:migrate
pnpm db:verify-schema
```

The runner uses PostgreSQL advisory locking, wraps pending migrations in one transaction, and records applied migrations in `public.dsk_platform_migrations`. Even when there are no application migrations, `db:migrate` creates that tracking table before reporting that there is nothing to run.

`db:verify-schema` checks that all three migrations are applied, no platform role or project database resource is pre-seeded, and the owner/admin, project-resource, identity, organization and timestamp constraints work. It rolls back its test rows. Run it only against a disposable database with the migrations applied.

After building the API, `pnpm db:verify-auth` exercises the actual identity-mapping, owner-bootstrap and organization/project-authorization services against PostgreSQL. It removes its temporary records.

The data-plane smoke test is intentionally destructive and restricted to loopback PostgreSQL hosts. It creates temporary PostgreSQL roles and project databases, so run it only on a local disposable server with the schema already applied and the API built. For example, using local development credentials:

```bash
DATA_PLANE_TEST_ALLOW_DESTRUCTIVE=1 \
DATA_PLANE_ADMIN_DATABASE_URL=postgresql://dsk_platform:dsk_local_dev_only@127.0.0.1:5432/postgres \
pnpm db:verify-data-plane
```

The command reads `MIGRATION_DATABASE_URL` from `.env.migrations`, requires it to point at a different database on the same loopback server, and uses that role to create temporary test roles. Do not set this destructive-test flag for a shared or production database.

## Rollback

For a local disposable database only, roll back the latest migration first, then the platform-role and initial-schema migrations:

```bash
pnpm db:migrate:down # remove project database resource metadata
pnpm db:migrate:down # remove platform roles
pnpm db:migrate:down # remove v1 control-plane schema
pnpm db:verify-rollback
```

The down migrations remove the resource registry, platform role table, v1 application tables and functions. A production rollback can destroy or invalidate data. Prefer a reviewed forward-fix and a tested backup/restore plan; do not run `db:migrate:down` in production as routine recovery.

## Deployment and credentials

The release job must provide `MIGRATION_DATABASE_URL` from a secret manager and run migrations as an explicit deployment step before deploying code that depends on the new schema. Give that credential only to the migration job and use a dedicated least-privilege migration role. The API process should receive only its control-plane runtime `DATABASE_URL` plus the separately managed `DATA_PLANE_ADMIN_DATABASE_URL` when PostgreSQL provisioning is enabled. Give the latter only `CREATEDB`/`CREATEROLE` privileges required for its dedicated data-plane cluster; it must not be a PostgreSQL superuser. Never commit real `.env` files or database credentials.
