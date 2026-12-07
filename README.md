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

This TypeScript monorepo contains:
- `apps/console`: Next.js management console.
- `apps/api`: NestJS control-plane API.
- `packages/contracts`: shared API contracts and validation.
- PostgreSQL: control-plane metadata in development. Tenant data-plane provisioning is a separate security-sensitive milestone.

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
pnpm install
cp .env.example .env
docker compose up -d
pnpm dev
```

Database migration commands will be added with the control-plane schema milestone. Do not assume tenant database provisioning is available yet.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security model](docs/SECURITY.md)
- [Data model](docs/DATA-MODEL.md)
- [Roadmap](docs/ROADMAP.md)
- [Contributing](CONTRIBUTING.md)

## License

No license has been selected yet. Until a LICENSE file is added, all rights are reserved.

## Identity and ownership

- The product's official name is **DSK DATABASE PLATFORM**.
- The platform owner must be identified through a verified authentication identity; never invent or hardcode a personal owner ID.
- The authentication provider's subject ID is an external identity, not the platform's internal primary key. Store a stable internal UUID and map it to the verified provider identity.
- Organization, project, database, table, row and user IDs must be generated and scoped by the platform. They must not be copied from unrelated projects or assumed to belong to the owner.
- Never commit passwords, access tokens, private keys or database connection secrets.

