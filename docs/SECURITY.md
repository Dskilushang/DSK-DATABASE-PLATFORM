# Security model

Security is a release gate, not a later enhancement. DSK is not production-ready until the operational and isolation gates below have been reviewed and passed on real PostgreSQL 17.

## Mandatory controls

1. Authenticate every non-public request.
2. Authorize every resource access on the server.
3. Scope every query by DSK organization and project membership.
4. Use PostgreSQL roles with the minimum privileges required; never send an administrator or provisioner role to a client.
5. Never trust tenant or role identifiers supplied by the browser without verifying membership.
6. Keep secrets in a managed secret store or server-side environment; never commit real secrets.
7. Hash passwords with a deliberately expensive password KDF and hash random bearer/action tokens before storage.
8. Rotate credentials and support revocation.
9. Apply account, network and request-level rate limits.
10. Validate inputs and use parameterized SQL.
11. Record security-sensitive actions in a protected audit trail.
12. Encrypt traffic in transit and storage at rest.
13. Test cross-tenant access denial and privilege escalation on a real PostgreSQL service.

## Identity and session controls

DSK owns native credentials, email verification, opaque access/refresh tokens, recovery tokens and DSK session state. Native passwords are scrypt-hashed; tokens are high-entropy random values and only SHA-256 hashes are stored. Access tokens expire after 15 minutes, refresh tokens are one-time-use/rotated and expire no later than 30 days, and replay revokes the affected session. Email-verification and password-recovery tokens expire after 30 minutes and are consumed once. Password reset and identity unlinking revoke affected DSK sessions. Supabase Auth is an optional adapter: when configured, its access tokens are remotely verified before mapping to a DSK UUID; native DSK authentication never calls Supabase.

Application-level limits currently apply per normalized email: failed login attempts and email verification/recovery requests are rate-limited, recovery responses are generic, and password-reset token use is limited. There is not yet an IP/global edge rate limiter, audit trail, session-management UI, anomaly detection or alerting. Do not treat account-level counters as complete DDoS or credential-stuffing protection.

Email verification requires the recipient to confirm the password that becomes active, so an unverified registration cannot retain an attacker's chosen credential after the email owner completes verification. Do not automatically link accounts by email. Linking requires an authenticated DSK session plus proof of the second identity; if an identity belongs to a different DSK user, linking fails rather than merging or moving organization ownership. Unlinking is allowed only while another usable sign-in method remains. Native email flows use the Sendliberty transactional email API; production startup requires server-side `SL_API_KEY` and `SL_FROM`. Protect the API key and the one-time platform-owner bootstrap secret in a managed secret store.

## Database role separation and credential custody

In production, the control-plane application runtime must not connect as PostgreSQL superuser or table owner. Use separate migration, provisioning and runtime roles with least privilege. The local Compose bootstrap account is privileged for development convenience; never reuse it for shared or production data.

The optional provisioner uses a separate `DATA_PLANE_ADMIN_DATABASE_URL`. Its login needs `CREATEDB` and `CREATEROLE` but must not be a superuser; protect it as a high-impact service credential and prefer a dedicated PostgreSQL cluster. Each project gets a generated login with no superuser, database/role creation, replication, RLS-bypass or inherited-role privileges, and a connection limit of 20. The API revokes `CONNECT`/`TEMPORARY` from `PUBLIC` on each newly created project database and grants that database only to its project login. The runtime role receives `USAGE`/`CREATE` on the project's public schema.

Runtime passwords are encrypted with AES-256-GCM and associated with the project UUID before they are stored in the control plane. Set `DATA_PLANE_CREDENTIALS_KEY` to exactly 32 bytes in hex (64 hex characters) in a server-side secret manager. It is mandatory for provisioning/rotation and must never be included in a response, SDK configuration, image or client bundle. Keep a protected backup. If it is lost, stored credentials cannot be decrypted; after restoring/replacing the key, rotate project credentials to re-establish gateway access. Credential rotation returns safe metadata only. If PostgreSQL accepts a new password but metadata persistence fails, DSK marks the resource failed and blocks gateway access until another successful rotation.

The API does not return customer connection strings or PostgreSQL role names. Existing pre-gateway project databases that have no encrypted runtime password are unavailable to the SQL gateway until the credential is rotated. No client receives a provisioner credential, control-plane database credential, encryption key or privileged PostgreSQL role.

## SQL gateway controls

`POST /v1/organizations/:organizationId/projects/:projectId/database/query` requires a DSK access token. The server verifies organization and project membership and checks that both the project and its database are active before connecting to the project's generated runtime role. Organization owners/admins and project admins/developers may run statements under that role; project viewers are placed in `BEGIN READ ONLY`. Cross-organization and ungranted-project requests are hidden as not found.

The gateway sends SQL as a named PostgreSQL prepared statement and sends values separately. Only one statement is accepted per request. The API caps JSON request bodies at 2 MiB. The gateway limits SQL text to 16 KB, the parameter list to 100 scalar JSON values/256 KB, execution time to 10 seconds, result columns to 100, returned rows to 500 and serialized result data to 1 MB. It uses an atomic per-project daily request counter (`DATA_PLANE_DAILY_QUERY_LIMIT`, default 1,000) and stores counts/response bytes without SQL text. Results are read using `pg-cursor.read(1)` and checked as they arrive. This avoids retaining the complete result set, but PostgreSQL/`pg` must still materialize and decode an individual row before DSK can reject it; one exceptionally large cell can still cause a memory spike. These bounds also do not cap database work or the cost of an unindexed query; do not expose this workbench as a public endpoint. Query-cost/resource controls, project API keys, per-plan billing quotas, a full IP/global limiter, persistent audit logs and a complete abuse defense are not implemented. Schema discovery and direct database clients are not supported through the console.

The SQL editor is a privileged developer tool for the caller's own project, not a safe public query endpoint. Treat credentials to DSK accounts with project write roles accordingly. Future public client access must use scoped project keys and explicit server-side policies; it must not reuse the platform provisioner credential.

## Tenant isolation

Do not launch shared multi-tenant database access until automated tests prove that one tenant cannot read, update, delete or infer another tenant's data through every API, realtime, storage, export, backup and administrative path. Database-per-project is the intended boundary for the current adapter; it must be verified against native PostgreSQL, not inferred from generated names or a mocked client.

## Current release status and unverified requirements

Organization, project, provisioning and query services authorize against the authenticated DSK UUID, not a client-supplied identity. API unit tests cover query parameter separation, project membership rejection, viewer read-only transactions, credential encryption/decryption, quota reservation and credential-redacted responses.

A disposable native PostgreSQL 17.12 server was run locally. Migrations/schema/auth, destructive two-database provisioning/isolation/rotation/cleanup, SDK-over-HTTP signup and project SQL, row/byte caps, cross-tenant denial, database deletion/recreation, and all five migration rollbacks passed. The HTTP E2E used an in-memory test mailer and was not a public deployment. A prior GitHub Actions run for commit `2ef8a2a` passed the older workflow, but did not include the current SDK-over-HTTP E2E or verify this uncommitted worktree; no CI result covers the current local changes. Browser-based console E2E, backup/restore integrity drill, public host/domain/HTTPS deployment, and production security review also remain unverified. PGlite 17.5 WASM was used in earlier checks but does not establish independent-database isolation. Do not report the BaaS as complete or production-ready on this basis.

No paid production database provider is selected. Dedicated production networking, project API keys, object storage, realtime, isolated functions, invitations, customer schema migrations, backup/restore, managed secret-store integration, audit events, monitoring, incident response, and a complete isolation review remain outstanding. Keep the service private until production operations and security reviews pass. See [DSK authentication](AUTHENTICATION.md), [database migrations](DATABASE-MIGRATIONS.md) and [production readiness](PRODUCTION-READINESS.md).
