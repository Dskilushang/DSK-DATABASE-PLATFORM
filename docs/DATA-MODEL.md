# Control-plane data model v1

The initial schema is defined by [`apps/api/migrations/1797595916052_control-plane-v1.sql`](../apps/api/migrations/1797595916052_control-plane-v1.sql). Migration 2 adds platform roles; migration 3 adds project database resource metadata; migration 4 adds native DSK authentication and identity status; migration 5 adds encrypted project runtime credentials and daily SQL gateway usage. Keep applied migration names/timestamps stable because `node-pg-migrate` tracks them in history.

## Tables

- `dsk_users`: internal DSK UUID, account status and timestamps.
- `dsk_user_identities`: maps `(provider, provider_subject)` to a DSK user UUID and tracks whether the identity is active or revoked. Native subjects are normalized email addresses; Supabase subjects are verified provider UUIDs. Email remains mutable metadata and is never used to auto-link accounts.
- `dsk_organizations`: organization name and globally unique URL slug.
- `dsk_organization_members`: organization/user membership with `owner`, `admin` or `member` role. A deferred database constraint requires every committed organization to have exactly one owner.
- `dsk_projects`: project metadata scoped to an organization, with a scoped slug and lifecycle status.
- `dsk_project_members`: project-scoped `admin`, `developer` or `viewer` membership. Composite foreign keys ensure a project member is also a member of that project's organization; removing an organization membership revokes the user's project memberships.
- `dsk_platform_members`: DSK-wide `owner` and `admin` roles, separate from identity providers and organization/project memberships. A partial unique index allows at most one platform owner. The table starts empty; the first owner is claimed through the temporary-secret bootstrap flow in [AUTHENTICATION.md](AUTHENTICATION.md).
- `dsk_project_databases`: one project resource record with cluster ID, deterministic database/runtime-role names and lifecycle status. Migration 5 adds `credential_ciphertext`, `credential_nonce`, `credential_auth_tag`, `credential_key_version` and `credential_encrypted_at`. The ciphertext uses AES-256-GCM and project-ID associated data; no plaintext password or DSN is stored.
- `dsk_project_query_usage`: one current UTC-day row per project with request count, rows returned, response bytes and failed request count. It deliberately contains no SQL statement or customer result data.
- `dsk_user_password_credentials`, `dsk_sessions`, `dsk_session_refresh_tokens`, `dsk_auth_action_tokens` and `dsk_auth_rate_limits`: native identity, password-hash, hashed-session/action-token and request-limit state.


## Application identity and access control (migration 9)

Migration `1797653000000_application-identity-access-control.sql` adds a reusable, application-scoped authorization model to the DSK control plane:

- `dsk_applications`: registered application, unique slug, lifecycle status and explicit DSK owner.
- `dsk_application_members`: active/suspended membership and application-level administration; separate from organization and project membership.
- `dsk_application_roles`: roles scoped to one application, allowing MUZIK PULSE roles to remain independent from roles in other applications.
- `dsk_application_permissions`: global permission vocabulary, reusable by applications.
- `dsk_application_role_permissions`: permissions granted to a role within its application.
- `dsk_application_user_roles`: application-scoped role assignments, optional expiry and assigning DSK user.
- `dsk_application_audit_logs`: application-scoped security events with actor, subject, resource and bounded JSON metadata.

The migration seeds permission definitions only; it does not create applications, users, memberships, roles, or assign privileges. Application owner creation, role bootstrap, membership changes and permission checks must be implemented in the API and performed transactionally. No customer database or Supabase project is modified by this control-plane migration. Platform, organization and project roles do not imply application roles.


IDs are DSK-owned UUIDs. No platform owner, user, organization or project is seeded. Organization creation and its initial owner membership are inserted in the same transaction. Native DSK authentication is primary; Supabase Auth is an optional adapter. No existing identity receives a password credential from a migration.

## Runtime credentials and the data-plane boundary

Project runtime passwords are generated server-side and encrypted before they are stored. `DATA_PLANE_CREDENTIALS_KEY` is exactly 32 bytes, hex-encoded, and only present in the API process's secret environment. It is never returned to a client. Existing project databases without encrypted credentials are not SQL-gateway-ready; rotate the runtime credential after configuring the key.

The provisioning API returns safe project/database status metadata only. It does not return a connection string, password, PostgreSQL role name or provisioner credential. The runtime PostgreSQL role is non-superuser, cannot create databases/roles, cannot replicate or bypass row-level security, inherits no other roles and has a connection limit of 20. Each newly created project database revokes `CONNECT`/`TEMPORARY` from `PUBLIC`; its runtime role receives database access and `USAGE`/`CREATE` on its own public schema. Access to pre-existing databases still depends on their ACLs; operators must isolate the data-plane cluster and maintenance database.

The API routes report project database state, provision/rotate for authorized administrators, delete a project database for an organization owner/admin or project admin, and execute one prepared SQL statement through the project runtime role. Deletion marks the resource `deleting` before irreversibly dropping the managed customer database and runtime role; gateway access and reprovisioning are blocked during cleanup. A cleanup failure leaves the resource/project in `failed` and inaccessible until an administrator retries cleanup; successful cleanup removes the database resource metadata and returns the project to `pending`, so it can be provisioned again. Membership is checked on each query. Viewers run in a read-only transaction; developers/admins use the project's normal runtime permissions. Results are fetched through `pg-cursor` one row at a time, with row and serialized-byte limits checked during retrieval; a single exceptionally large row can still cause a memory spike before it is rejected. Daily quota, query, parameter, timeout and response limits are documented in [ARCHITECTURE.md](ARCHITECTURE.md). This does not yet provide project API keys, per-plan quotas, billing, schema discovery, backups, storage or realtime.

## Integrity and authorization

- Provider subjects are unique per provider; user email is deliberately not unique.
- Organization slugs are globally unique; project slugs are unique within their organization.
- Database checks constrain statuses, resource names, encrypted credential shape and usage counts. `updated_at` triggers maintain modification timestamps.
- Foreign keys/role constraints protect integrity but do not replace server-side authorization. Every API operation verifies the authenticated DSK user and required organization/project permissions.
- Organization owners/admins create projects; project lists are scoped to organization membership plus explicit project grants. New projects remain `pending` until an authorized administrator provisions a database.
- Invitations, membership management, customer project API keys, audit events, schema migration workflows, storage, realtime, functions and billing are not implemented. Platform roles do not grant organization or customer-data access by themselves.

Native passwords are scrypt-hashed; DSK stores only token hashes. The migration rollback removes authentication credentials/sessions, encrypted runtime credentials and usage records; rollback is destructive and intended only for a disposable database.

## Validation status

A disposable native PostgreSQL 17.12 server passed the five migrations, schema/auth checks, two-database provisioning and isolation, least-privilege roles, rotation/recovery/cleanup, SDK-over-HTTP signup/query/limits/cross-tenant denial, deletion/recreation, and reverse-order rollback. A prior GitHub Actions run for commit `2ef8a2a` passed the older workflow, but did not run the current SDK-over-HTTP E2E or verify this uncommitted worktree; no CI result covers the current local changes. No production migration or provider deployment has been verified. See [production readiness](PRODUCTION-READINESS.md) for the release gates.
