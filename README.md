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
- PostgreSQL: local control-plane dependency plus an optional, separately configured data-plane target. The first data-plane slice provisions one PostgreSQL database and restricted login role per project, but it does not select or manage a cloud hosting provider.

`apps/database-core` and `apps/database-src` are legacy prototypes intentionally excluded from the pnpm workspace. They are not part of the DSK platform runtime and must not be deployed or used with real data.

The control plane must never be confused with tenant data storage. A first database-per-project provisioning path and least-privilege project role now exist behind administrator-only API routes; this is not yet a production-ready database service. The PostgreSQL 17 CI integration workflow validates provisioning, authorization, credential rotation, activation-failure recovery and cleanup. No production provider is approved while the requirement is zero cloud spend: AWS RDS is not guaranteed to remain free, and no AWS resources have been provisioned. Supabase remains the authentication provider only. Private networking, customer SQL/API access, backups, restore procedures and full isolation review remain before customer databases can be offered.

## Engineering principles

1. Secure by default; deny access unless explicitly authorized.
2. Enforce authorization server-side on every protected operation.
3. Never embed platform/admin secrets in browser code; disclose customer DSNs only through an explicitly authorized, one-time `no-store` flow.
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

The root `.env` is read by the API. `pnpm dev` starts the API and console. The API serves public liveness/readiness checks, `GET /v1/auth/me` for the verified DSK identity, `GET /v1/platform/me` for the signed-in user's DSK platform role, and authenticated organization/project routes. Organization creation makes the caller its owner; project creation is limited to organization owners/admins. An authorized organization owner/admin or project admin can provision a project database through `POST /v1/organizations/{organizationId}/projects/{projectId}/database` and rotate its credentials through the corresponding `/database/credentials/rotate` endpoint. These routes require the optional `DATA_PLANE_ADMIN_DATABASE_URL` and `DATA_PLANE_CLUSTER_ID` settings; without them they fail closed with HTTP 503. The generated connection string is returned once and is not stored. The first platform owner can be claimed once through a verified Supabase session and a temporary bootstrap secret; see [authentication](docs/AUTHENTICATION.md). Authenticated routes require `SUPABASE_URL` and `SUPABASE_ANON_KEY` in the API's server-side environment. `pnpm test` runs unit tests and does not require a running database.

The three control-plane migrations are applied through an explicit deployment step; migrations are not run when the API starts. Supabase Auth tokens are verified remotely and their provider subjects are mapped transactionally to DSK-owned UUIDs on first authenticated use. Provisioning and credential rotation enforce organization/project administrator access, but invitations, customer-schema migrations, SQL/API gateways, production network boundaries, pooling, backups, deletion and full tenant isolation review are still outstanding. The PostgreSQL CI integration check passes, but do not offer customer databases until production hosting, security and operations reviews also pass. See [authentication](docs/AUTHENTICATION.md), the [security model](docs/SECURITY.md) and the [database migration workflow](docs/DATABASE-MIGRATIONS.md) for configuration and scope.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security model](docs/SECURITY.md)
- [Data model](docs/DATA-MODEL.md)
- [Database migrations](docs/DATABASE-MIGRATIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Production readiness](docs/PRODUCTION-READINESS.md)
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
