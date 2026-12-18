# Security model

Security is a release gate, not a later enhancement.

## Mandatory controls

1. Authenticate every non-public request.
2. Authorize every resource access on the server.
3. Scope every query by organization and project.
4. Use PostgreSQL row-level security where appropriate, with non-owner runtime roles.
5. Never trust tenant or role identifiers supplied by the browser without verifying membership.
6. Keep secrets in a managed secret store or server-side environment; never commit real secrets.
7. Hash API tokens before storage and show secret material only once.
8. Rotate credentials and support revocation.
9. Apply rate limits and request-size limits.
10. Validate inputs and use parameterized SQL.
11. Record security-sensitive actions in an append-only audit trail.
12. Encrypt traffic in transit and storage at rest.
13. Test cross-tenant access denial and privilege escalation.

## Database role separation

In production, the control-plane application runtime must not connect as PostgreSQL superuser or table owner. Use separate migration, provisioning and runtime roles with least privilege. The local Compose setup currently uses one bootstrap account for development convenience; treat it as privileged, keep it local, and never reuse it for shared or production data.

The optional project provisioner uses a separate `DATA_PLANE_ADMIN_DATABASE_URL`. Its login needs `CREATEDB` and `CREATEROLE` but must not be a superuser; protect it as a high-impact service credential and prefer a dedicated PostgreSQL cluster. Each project gets a generated login with no superuser, database/role creation, replication, RLS-bypass or inherited-role privileges, and a connection limit of 20. The API revokes `CONNECT`/`TEMPORARY` from `PUBLIC` on each new project database and grants that database to its project login. The runtime role receives `USAGE`/`CREATE` on the project database's public schema.

This first slice does not modify ACLs on pre-existing databases. A runtime role may still connect to another database if that database grants `CONNECT` to `PUBLIC`; operators must use a dedicated data-plane server and restrict its maintenance/control databases. No customer SQL gateway, network policy, private endpoint, connection pool, backup or deletion workflow is implemented. The API password is returned once with `Cache-Control: no-store`, is not stored, and can be replaced with the rotation endpoint if lost. Password rotation rejects the old credential for new logins but does not terminate already-open database sessions; full session revocation requires an explicitly designed, tested privileged workflow.

## Tenant isolation

Do not launch shared multi-tenant database access until automated tests prove that one tenant cannot read, update, delete or infer another tenant's data through every API, realtime, storage, export, backup and administrative path.

## Current limitation

The API verifies Supabase access tokens remotely and exposes protected `GET /v1/auth/me` and `GET /v1/platform/me` endpoints. A verified Supabase identity maps to a stable DSK UUID. The first DSK platform owner can be claimed once using a separate high-entropy bootstrap secret; no account, email allowlist or owner is seeded. Remove the secret immediately after the claim. The health endpoints (`/v1/health` and `/v1/health/ready`) remain public. Supabase configuration is optional at startup for local health checks; authenticated requests fail closed with HTTP 503 if it is missing. All control-plane migrations are applied separately through the migration runner.

Authenticated organization and project-metadata routes apply organization membership checks. Project database provisioning and credential rotation additionally require an organization owner/admin or project admin. The PostgreSQL 17 CI integration test exercises actual project database creation, cross-project connection denial, a non-privileged probe, membership denial, recovery after a metadata-activation failure, credential rotation and resource cleanup. This is not a production-ready managed database: no paid provider is approved under the current zero-cloud-spend requirement, and AWS RDS is not guaranteed to remain free. Dedicated networking, a customer SQL/API gateway, customer-schema migrations, full destructive lifecycle operations, RLS for any future shared data paths, managed secret storage, rate limiting, audit events, backups and full isolation review remain outstanding. Keep the service private and do not offer customer databases until production operations and security reviews pass. See [Supabase Auth integration](AUTHENTICATION.md) for configuration and scope.
