# DSK DATABASE PLATFORM

A modular cloud database platform project inspired by Supabase, Firebase, Neon and managed PostgreSQL services.

> **Status: foundation / early development.** This repository is not yet a production database service. A feature is only considered implemented after code, automated tests, security review and deployment evidence exist.

## Product direction

DSK DATABASE PLATFORM aims to provide:

- Managed PostgreSQL projects and lifecycle operations.
- Authentication, organizations, membership and role-based access control.
- Row-level security and tenant isolation.
- REST APIs, SDKs and OpenAPI documentation.
- Realtime change delivery.
- Object storage and signed access.
- Serverless functions, background jobs and webhooks.
- Backups, point-in-time recovery, observability and usage controls.
- SQL editor, schema browser, migrations and developer tooling.

## Initial architecture

The active pnpm workspace contains:

- `apps/console`: Next.js console foundation (currently a product-status landing page).
- `apps/api`: NestJS control-plane API with a PostgreSQL connection pool.
- `packages/contracts`: shared API response types.
- PostgreSQL: local control-plane dependency. The API verifies connectivity, and the v1 control-plane schema covers identities, organizations and projects. Tenant database provisioning is not implemented.

`apps/database-core` and `apps/database-src` are legacy prototypes intentionally excluded from the pnpm workspace. They are not part of the DSK platform runtime and must not be deployed or used with real data.

The control plane must never be confused with tenant data storage. Tenant isolation, credentials, network boundaries, backups and restore procedures must be designed and tested before customer databases are offered.

## Engineering principles

1. Secure by default; deny access unless explicitly authorized.
2. Enforce authorization server-side on every protected operation.
3. Never expose database credentials or service secrets to browser code.
4. Use migrations and reviewed schema changes.
5. Use transactions for multi-step state changes.
6. Treat tenant isolation as a hard security boundary.
7. Add tests and observability with each feature.
8. Do not claim production readiness without load, failure-recovery and security testing.

## Requirements

- Node.js 22+
- pnpm 9+
- Docker Compose

## Development

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
cp .env.migrations.example .env.migrations
docker compose up -d
pnpm db:migrate
pnpm dev
```

The root `.env` is read by the API. `pnpm dev` starts the API and console. The API serves `GET /v1/health` as a process-liveness check and `GET /v1/health/ready` as a PostgreSQL readiness check. `pnpm test` runs unit tests and does not require a running database.

The v1 control-plane schema is applied through an explicit migration step; migrations are not run when the API starts. Supabase Auth integration, application authorization and tenant database provisioning are not implemented yet. Keep this foundation private and do not store customer data. See [database migration workflow](docs/DATABASE-MIGRATIONS.md) for apply, verification and rollback commands.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security model](docs/SECURITY.md)
- [Data model](docs/DATA-MODEL.md)
- [Database migrations](docs/DATABASE-MIGRATIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md)

## License

No license has been selected yet. Until a LICENSE file is added, all rights are reserved.

## Identity and ownership

- The product's official name is **DSK DATABASE PLATFORM**.
- The platform owner must be identified through a verified authentication identity; never invent or hardcode a personal owner ID.
- Supabase Auth is the selected initial sign-in provider. Its subject ID is external identity, not the platform's internal primary key: store a stable DSK UUID and map it to the verified provider identity.
- Choosing Supabase Auth for sign-in does not choose Supabase as the host for DSK customer databases or data-plane workloads.
- Organization, project, database, table, row and user IDs must be generated and scoped by the platform. They must not be copied from unrelated projects or assumed to belong to the owner.
- Never commit passwords, access tokens, private keys or database connection secrets.
