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
The application runtime must not connect as PostgreSQL superuser or table owner. Use separate migration, provisioning and runtime roles with least privilege.

## Tenant isolation
Do not launch shared multi-tenant database access until automated tests prove that one tenant cannot read, update, delete or infer another tenant's data through every API, realtime, storage, export, backup and administrative path.

## Current limitation
This repository currently contains only an initial health endpoint and scaffolding. Authentication, authorization, RLS, secret management and tenant provisioning are not implemented yet.
