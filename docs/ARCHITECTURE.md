# Architecture

## Architectural boundary

DSK is a self-hostable BaaS with a control plane and a project data plane.

### Control plane

Owns DSK users and sessions, organizations, memberships, projects, project lifecycle metadata, database resource references, encrypted runtime credentials and daily SQL usage counters. It does not store customer table contents or SQL text. A project UUID is not an authorization mechanism; every project operation validates the authenticated principal, organization membership, project membership and required permission.

### Data plane

Runs customer workloads in operator-managed PostgreSQL. The current adapter creates a separate PostgreSQL database and restricted runtime role per project. Provisioning is performed by a server-side role on an explicitly configured cluster. DSK's HTTP SQL gateway connects with the project runtime role; it never connects to a tenant database using the provisioner credential.

The API does not return PostgreSQL connection strings or PostgreSQL role names to browser/mobile clients. Project runtime passwords are generated server-side and encrypted with AES-256-GCM before the control plane stores them. The encryption key is a server-only 32-byte hex value in `DATA_PLANE_CREDENTIALS_KEY`; the key must be backed up separately. Existing project database metadata without an encrypted password is not gateway-ready until the runtime password is rotated under a configured key.

## Identity boundary

Native DSK authentication owns passwords, email verification, sessions and DSK account state in the control-plane PostgreSQL database. The API issues opaque DSK bearer tokens and maps every identity to a stable DSK-owned user UUID. Supabase Auth is an optional external adapter: when configured, the API verifies its access tokens remotely and maps the verified provider subject to that same DSK identity model. Email is mutable metadata, never an automatic identity key; provider tokens and user-supplied provider IDs are not trusted without verification. Accounts are not auto-merged by matching email. Organization, project and resource references use DSK IDs, never provider IDs. This authentication design does not commit customer databases or data-plane workloads to Supabase.

Native registration/login, verification, recovery and session routes work without Supabase. `GET /v1/auth/me` returns the authenticated DSK principal. `GET /v1/platform/me` reports the caller's DSK-wide platform role, and `POST /v1/platform/bootstrap/owner` allows an identity with a verified email to claim the single initial owner role with a temporary deployment secret. Authenticated organization/project routes enforce membership checks, including cross-organization denial. See [DSK authentication](AUTHENTICATION.md).

## Implemented data-plane API slice

- `GET /v1/organizations/:organizationId/projects/:projectId/database` returns safe project/database/gateway status to an authorized project member.
- `POST /v1/organizations/:organizationId/projects/:projectId/database` provisions one project database for an organization owner/admin or project admin. It returns metadata only, never a DSN or password.
- `POST /v1/organizations/:organizationId/projects/:projectId/database/credentials/rotate` rotates the project runtime password and atomically stores its new encrypted form. If metadata persistence fails after PostgreSQL changes, the database resource is marked failed so the stale credential cannot be used by the gateway.
- `DELETE /v1/organizations/:organizationId/projects/:projectId/database` is restricted to an organization owner/admin or project admin. It marks the project/database as `deleting`, irreversibly drops the managed customer database and runtime role under the PostgreSQL advisory lock, removes resource metadata, and returns the project to `pending`. Gateway access and reprovisioning remain blocked while deletion is running or has failed; a cleanup error marks the project/resource `failed`, and an administrator can retry cleanup.
- `POST /v1/organizations/:organizationId/projects/:projectId/database/query` executes one prepared SQL statement for an authenticated project member. DSK checks current organization and project membership on each request. `viewer` members execute inside `BEGIN READ ONLY`; `developer`/`admin` project roles and organization owners/admins use the project's own runtime role.

The query API binds values as PostgreSQL parameters; it does not interpolate the `parameters` array into SQL. It caps JSON request bodies at 2 MiB and limits SQL text to 16 KB, parameters to 100 JSON scalars/256 KB, statement time to 10 seconds, result columns to 100, returned rows to 500 and serialized result data to 1 MB; a configurable daily project cap defaults to 1,000 requests. Usage records contain counts and response sizes, not query text. Results are fetched with `pg-cursor.read(1)` and checked during retrieval, rather than collecting the complete result set first. This bounds retained response rows, not PostgreSQL work or memory for one individual oversized row, which `pg` must decode before DSK can reject it. These are early safety controls, not complete billing, API-key or abuse-prevention systems. Project API keys, scoped machine identities and per-plan quotas are not implemented.

## Initial services

- Console: Next.js application; uses same-origin `/api/v1` proxy paths in browser code.
- API: NestJS control-plane and gateway service.
- SDK: TypeScript client for DSK auth, organizations, projects, database status/provisioning/deletion, and SQL. Tokens remain in memory unless the application persists them.
- Contracts: shared API response types.
- PostgreSQL: local development control-plane dependency plus an optional separate data-plane cluster.

The initial adapter targets an operator-configured PostgreSQL server; it is not a managed-cloud provider integration. No managed production target is selected and no public free/unlimited hosting is promised. Project-level PostgreSQL advisory locks serialize provisioning and credential rotation across API instances. Each project database revokes `CONNECT`/`TEMPORARY` from `PUBLIC` and grants access only to its generated runtime role; that role receives access only to the project's public schema. The provisioning login needs `CREATEDB` and `CREATEROLE`, must not be a PostgreSQL superuser, and should be dedicated to a data-plane cluster. PostgreSQL's default `PUBLIC CONNECT` grants on pre-existing databases remain an operator responsibility, so the maintenance/data-plane cluster must be isolated and appropriately network-restricted.

Native PostgreSQL 17.12 validation passed locally for migrations/schema/auth, two-project provisioning and isolation, least-privilege roles, rotation/recovery/cleanup, SDK-over-HTTP signup and SQL, response caps, cross-tenant denial, database deletion/recreation, and five-step rollback. A prior GitHub Actions run for commit `2ef8a2a` passed the older workflow, but did not include the current SDK-over-HTTP E2E or verify this uncommitted worktree; no CI result covers the current local changes. The console browser E2E, backup/restore integrity drill, production routing/network policy, API keys, storage, realtime, functions, and public deployment remain open. The cursor checks the total serialized response during retrieval, but one huge PostgreSQL row can still cause a memory spike before DSK rejects it. See [production readiness](PRODUCTION-READINESS.md) for the current evidence and release gates.

## Future service boundaries

Identity, project provisioning, SQL/REST gateway, realtime, object storage, functions, audit, billing and observability should be separated when their scaling or security requirements justify it. Begin with a modular monolith and explicit module boundaries rather than premature microservices.

## Reliability requirements

- Idempotent provisioning jobs.
- Explicit project lifecycle states.
- Transactional metadata updates.
- Retry with bounded exponential backoff.
- Durable job state and dead-letter handling.
- Health, readiness and liveness endpoints.
- Tested backup restoration, not merely successful backup creation.
