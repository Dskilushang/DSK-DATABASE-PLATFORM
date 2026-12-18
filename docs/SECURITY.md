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

In production, the application runtime must not connect as PostgreSQL superuser or table owner. Use separate migration, provisioning and runtime roles with least privilege. The local Compose setup currently uses one bootstrap account for development convenience; treat it as privileged, keep it local, and never reuse it for shared or production data.

## Tenant isolation

Do not launch shared multi-tenant database access until automated tests prove that one tenant cannot read, update, delete or infer another tenant's data through every API, realtime, storage, export, backup and administrative path.

## Current limitation

The API currently validates its configuration, opens a PostgreSQL connection pool and exposes process-liveness (`/v1/health`) and database-readiness (`/v1/health/ready`) checks. A separate migration runner is configured, but there is no approved application schema or migration yet. The API still has no authenticated data operations, authorization, RLS, production secret management or tenant provisioning. Keep it private and do not store customer data until those controls are implemented and tested.
