# DSK DATABASE PLATFORM

DSK is being built as an independent, self-hostable Backend-as-a-Service (BaaS) platform. Applications use DSK's API and SDK; they are not trusted with a PostgreSQL administrator account or platform secret.

> **Status: early development, not production-ready.** A UI, build or unit test does not establish production readiness. Review [`docs/PRODUCTION-READINESS.md`](docs/PRODUCTION-READINESS.md) for the validations that have and have not been run.

## Current implementation

The active pnpm workspace contains:

- `apps/api`: NestJS control plane with native DSK identity, verified-email registration, sessions, organizations, project roles, platform-owner bootstrap, PostgreSQL provisioning and a scoped SQL gateway.
- `apps/console`: Next.js console with sign-in, project selection, health views and an SQL workbench that sends statements through the authenticated API.
- `packages/sdk`: TypeScript client for DSK authentication, organizations, projects, database provisioning/status/deletion and SQL execution.
- `packages/contracts`: shared API response types.
- PostgreSQL 17: local Compose service and optional, separately configured project-database cluster. One managed PostgreSQL database is created per project by a server-side provisioner.

The SQL gateway checks the authenticated DSK principal's organization/project membership on every request, connects with that project's restricted runtime role, binds query parameters, executes one prepared SQL statement, puts viewer-role requests in a read-only transaction, applies an atomic per-project daily request cap, and reads results through `pg-cursor` one row at a time. Runtime passwords are encrypted with AES-256-GCM before being stored in control-plane metadata. The API does not return database URLs, PostgreSQL role names, the provisioner credential or the encryption key to clients. Row and serialized-byte caps apply during retrieval, but one very large row can still cause a memory spike before it is rejected.

The SDK currently uses DSK user sessions. **Project API keys and scoped machine credentials are not implemented yet.** Storage, Realtime, Functions, webhooks, invitations, schema discovery, a production backup/restore workflow and a complete global-administration console are also outstanding. These surfaces are identified as unavailable in the console rather than populated with simulated production data.

`apps/database-core` and `apps/database-src` are legacy prototypes excluded from the pnpm workspace. They are not part of the DSK runtime and must not be deployed or used with real data.

## Security and operational boundaries

- The API control-plane `DATABASE_URL`, data-plane `DATA_PLANE_ADMIN_DATABASE_URL`, and encryption key are server-only. Do not place them in browser configuration.
- Use a dedicated non-superuser provisioner role with only the PostgreSQL privileges required to create project databases and runtime roles. Use a separate least-privilege control-plane runtime role outside local development.
- Set a strong, unique 32-byte key in `DATA_PLANE_CREDENTIALS_KEY` (hex-encoded); generate one with `openssl rand -hex 32`. Back it up in a secret manager. Losing it prevents decryption; rotate project credentials after restoring/replacing the key.
- `DATA_PLANE_DAILY_QUERY_LIMIT` configures the per-project daily SQL request cap (default 1,000; maximum 1,000,000). It is a safety cap, not a billing or multi-tier quota system.
- Do not promise free, unlimited public hosting. DSK still needs a reviewed hosting, capacity, monitoring, backup and incident-response plan.

## Development

Requirements: Node.js 22+, pnpm 9+, Docker Compose, and a disposable PostgreSQL 17 service for database integration checks.

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
cp .env.migrations.example .env.migrations
docker compose up -d postgres
pnpm db:migrate
pnpm dev
```

The Docker Compose file now defines the PostgreSQL, migration, API, and console containers. For the complete container-based local stack, use the instructions in [`docs/DOCKER.md`](docs/DOCKER.md). The commands above remain available for running the API and console directly from the workspace while using the Compose PostgreSQL service.

Configure the API's server-side database URLs and encryption key in `.env` before trying project provisioning. Provisioner-role setup is documented in [`docs/DATABASE-MIGRATIONS.md`](docs/DATABASE-MIGRATIONS.md). The API does not run migrations automatically when started outside the Compose stack.

The native DSK identity works independently of Supabase. Email verification and recovery require SMTP configuration; production validation requires it. Supabase Auth is an optional external-identity adapter, not a database host. Organization and project access is checked by the API, including cross-organization denial.

Useful commands:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm db:verify-schema
pnpm db:verify-auth
pnpm db:verify-data-plane
pnpm db:verify-sdk-e2e
pnpm db:verify-rollback # only against a fully rolled-back disposable database
```

`pnpm db:verify-data-plane` and `pnpm db:verify-sdk-e2e` are destructive tests restricted to loopback PostgreSQL and create disposable roles/databases. Run them only against a dedicated test server with `DATA_PLANE_TEST_ALLOW_DESTRUCTIVE=1`; see the migration guide. A local PostgreSQL 17.12 run passed schema/auth/data-plane checks, SDK-over-HTTP signup and isolation, database deletion/recreation, and migration rollback. The current CI workflow also runs PostgreSQL migrations, SDK HTTP E2E, rollbacks, lint, typecheck, tests and build. Browser E2E, backup/restore and public deployment remain unverified.

## SDK example

```ts
import { DskClient } from "@dsk-platform/sdk";

const dsk = new DskClient({ baseUrl: "https://api.example.test/v1" });
await dsk.login("developer@example.test", "your-user-password");
const organizations = await dsk.listOrganizations();
const projects = await dsk.listProjects(organizations[0].id);
const result = await dsk.executeSql(
  organizations[0].id,
  projects[0].id,
  "SELECT id FROM public.items WHERE owner_id = $1",
  ["user-id"],
);
```

For a browser app, use a same-origin API proxy base such as `/api/v1`; do not call `localhost` from browser code. The SDK keeps its session in memory only. Applications decide whether and how to persist credentials using their own threat model.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Authentication](docs/AUTHENTICATION.md)
- [Security model](docs/SECURITY.md)
- [Data model](docs/DATA-MODEL.md)
- [Database migrations and local tests](docs/DATABASE-MIGRATIONS.md)
- [Docker runtime and local stack](docs/DOCKER.md)
- [Roadmap](docs/ROADMAP.md)
- [Production readiness and unverified requirements](docs/PRODUCTION-READINESS.md)

## License and ownership

The repository does not yet contain a root `LICENSE` file; it is **not yet licensed as an open-source product**. Choose and add a project license before describing the platform itself as open source. The official product name is **DSK DATABASE PLATFORM**. The platform owner must be established through the verified DSK identity/bootstrap process; never invent or hardcode a personal owner ID. Never commit passwords, access tokens, encryption keys or database connection secrets.
