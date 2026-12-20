# Control-plane database migrations

## Current state

Migrations are ordered and tracked by PostgreSQL:

1. `apps/api/migrations/1797595916052_control-plane-v1.sql` creates DSK identities, organizations, memberships and projects.
2. `apps/api/migrations/1797602954898_platform-admin-bootstrap.sql` adds DSK-wide platform roles.
3. `apps/api/migrations/1797627946117_project-database-resources.sql` adds one control-plane resource record per provisioned project database; it does not itself create a customer database.
4. `apps/api/migrations/1797639934978_native-dsk-authentication.sql` adds identity revocation status, password credentials, DSK sessions, refresh-token and action-token records, and hashed rate-limit state.
5. `apps/api/migrations/1797640370000_dsk-project-query-gateway.sql` adds authenticated project-query usage quotas and encrypted runtime-credential fields; existing project databases start without a stored credential and must be rotated before gateway use.

Keep these original migration filenames and timestamps stable: `node-pg-migrate` stores each migration name and checks the applied-history order. Reordering or renaming a migration that may already have run can make the runner reject the history or treat schema changes as pending again. Migrations 3 and 4 are independent children of the control-plane schema; project resources use `dsk_projects`, while native authentication uses `dsk_users`, `dsk_user_identities` and `dsk_touch_updated_at`. Migration 5 extends the project database resource table and adds daily gateway usage. The existing timestamp order is therefore safe and preserves applied-history compatibility.

No migration seeds a user, organization or owner, or assigns native passwords to existing identities. The API never runs migrations automatically on startup. See [`DATA-MODEL.md`](DATA-MODEL.md) for the schema and role boundary.

The CI workflow is configured to use a disposable PostgreSQL 17 service, apply all migrations, check schema constraints and relationships, and build the API and SDK. It then runs PostgreSQL-backed native authentication, identity-linking, tenant-authorization, isolated data-plane tests, and an SDK HTTP E2E for signup, project isolation, query caps, and database deletion/recreation. The workflow rolls all five migrations back in reverse order and checks that application tables are gone. These integration results must come from the current CI run; earlier CI runs validate only the commit they tested. CI does not access a developer or production database. Passing CI does not replace production hosting, security or operations review.

## Local setup

Only run migration and destructive integration checks against a database created specifically for testing and safe to drop. The repository may contain existing local changes or data; do not point these scripts at a shared or persistent database.

Copy both examples once, then start the local PostgreSQL service if Docker Compose is available:

```bash
cp .env.example .env
cp .env.migrations.example .env.migrations
docker compose up -d
```

The API reads `DATABASE_URL` from `.env`. Migration commands read `MIGRATION_DATABASE_URL` from the separately ignored `.env.migrations` file. The local example reuses the Compose bootstrap account for convenience only; it is privileged and must not be reused for shared or production data.

Apply all pending migrations explicitly:

```bash
pnpm db:migrate
pnpm db:verify-schema
```

The runner uses PostgreSQL advisory locking, wraps pending migrations in one transaction, and records applied migrations in `public.dsk_platform_migrations`. `db:verify-schema` checks the schema and integrity constraints, confirms that no platform role or project database resource is pre-seeded, and rolls back its test rows. Run it only against a disposable database with migrations applied.

After building the API, `pnpm db:verify-auth` exercises actual native registration, password hashing, email verification, login, access/refresh-token expiry and rotation, refresh-token replay revocation, logout, account recovery, identity linking/unlinking, stable DSK UUID preservation, operation without Supabase, and organization/project authorization including cross-organization denial. The script creates uniquely named test users and removes test records. It requires a disposable PostgreSQL database with every migration applied.

The data-plane smoke test is intentionally destructive and restricted to loopback PostgreSQL hosts. It creates temporary PostgreSQL roles and project databases, exercises the authenticated SQL gateway, and checks cross-project isolation; run it only on a local disposable PostgreSQL 17 server after applying the schema and building the API. It also requires a 64-character local `DATA_PLANE_CREDENTIALS_KEY`; never use a production key for the destructive test. For example:

```bash
DATA_PLANE_TEST_ALLOW_DESTRUCTIVE=1 \
DATA_PLANE_ADMIN_DATABASE_URL=postgresql://dsk_platform:dsk_local_dev_only@127.0.0.1:5432/postgres \
DATA_PLANE_CREDENTIALS_KEY=<64-character-local-test-hex-key> \
pnpm db:verify-data-plane
```

The command reads `MIGRATION_DATABASE_URL` from `.env.migrations`, requires it to point at a different database on the same loopback server, and uses that role to create temporary test roles. Add the same local test encryption key to the command environment or `.env.migrations`. Do not set this destructive-test flag for a shared or production database.

The SDK HTTP E2E is also destructive and loopback-only. It requires the API and SDK builds plus an applied schema, starts an in-process API listener on a random loopback port, and uses a test-only in-memory mailer to complete verification without sending email. It creates and removes temporary DSK users, organizations, projects, PostgreSQL databases and roles. Use a dedicated, non-superuser provisioner with only `CREATEDB`/`CREATEROLE`; do not use the local Compose superuser as the API's provisioning identity. On a disposable local Compose server, create this role once:

```bash
docker compose exec -T postgres psql -U dsk_platform -d postgres \
  -c "CREATE ROLE dsk_sdk_e2e LOGIN PASSWORD 'local-test-only' CREATEDB CREATEROLE NOSUPERUSER;"
```

Then run the E2E only against an explicitly disposable server:

```bash
NODE_ENV=test \
DATA_PLANE_TEST_ALLOW_DESTRUCTIVE=1 \
DATABASE_URL=postgresql://dsk_platform:dsk_local_dev_only@127.0.0.1:5432/dsk_platform_test \
DATA_PLANE_ADMIN_DATABASE_URL=postgresql://dsk_sdk_e2e:local-test-only@127.0.0.1:5432/postgres \
DATA_PLANE_CLUSTER_ID=local-sdk-e2e \
DATA_PLANE_CREDENTIALS_KEY=<64-character-local-test-hex-key> \
pnpm db:verify-sdk-e2e
```

A local disposable PostgreSQL 17.12 run passed the five migrations, schema/auth/data-plane checks, SDK HTTP E2E, and all five rollback steps. A prior GitHub Actions run for commit [`2ef8a2a`](https://github.com/Dskilushang/DSK-DATABASE-PLATFORM/actions/runs/50407679009) passed its then-current workflow, but did not include the SDK HTTP E2E now configured here or verify this uncommitted worktree; no CI result covers the current local changes.

## Rollback

Rollback destroys the native credential/session/action-token data. Use it only with a disposable test database; never use rollback as production recovery. A complete CI rollback runs five times in this order:

```bash
pnpm db:migrate:down # remove project query usage and encrypted credentials
pnpm db:migrate:down # remove native authentication data and identity status
pnpm db:migrate:down # remove project database resource metadata
pnpm db:migrate:down # remove platform roles
pnpm db:migrate:down # remove v1 control-plane schema
pnpm db:verify-rollback
```

Prefer a reviewed forward-fix and a tested backup/restore plan for any persistent environment.

## Deployment and credentials

The release job must provide `MIGRATION_DATABASE_URL` from a secret manager and run migrations as an explicit deployment step before deploying code that depends on the new schema. Give that credential only to the migration job and use a dedicated least-privilege migration role. The API process should receive only its control-plane runtime `DATABASE_URL`, native-auth SMTP settings, and the separately managed `DATA_PLANE_ADMIN_DATABASE_URL` when PostgreSQL provisioning is enabled. Configure `DATA_PLANE_CREDENTIALS_KEY` as a distinct 32-byte hex secret in the API secret manager, and set `DATA_PLANE_DAILY_QUERY_LIMIT` to the deployment quota; do not expose either value to clients. The SQL gateway checks DSK organization/project membership on every request, uses only the project runtime role, applies a per-project daily quota, and stores counters without query text. Give the latter only the `CREATEDB`/`CREATEROLE` privileges required for its dedicated data-plane cluster; it must not be a PostgreSQL superuser. Never commit real `.env` files or database credentials. No production migration or user-data conversion was run for this change.
