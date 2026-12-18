# Control-plane data model v1

The initial schema is defined by [`apps/api/migrations/1797595916052_control-plane-v1.sql`](../apps/api/migrations/1797595916052_control-plane-v1.sql). Migration 2 adds platform roles; migration 3 adds project database resource metadata. Together these are a small control-plane foundation and the first provisioning slice, not a production database service or a customer SQL gateway.

## Tables in v1

- `dsk_users`: internal DSK UUID, account status and timestamps.
- `dsk_user_identities`: maps `(provider, provider_subject)` to a DSK user UUID. Provider subjects are opaque external identifiers; email is mutable metadata and is not a key.
- `dsk_organizations`: organization name and globally unique URL slug.
- `dsk_organization_members`: organization/user membership with `owner`, `admin` or `member` role. A deferred database constraint requires every committed organization to have exactly one owner.
- `dsk_projects`: project metadata scoped to an organization, with a scoped slug and lifecycle status.
- `dsk_project_members`: project-scoped `admin`, `developer` or `viewer` membership. Composite foreign keys ensure a project member is also a member of that project's organization; removing an organization membership revokes the user's project memberships.

IDs are generated as DSK-owned UUIDs. No platform owner, user, organization or project is seeded. Organization creation and its initial owner membership must be inserted in the same transaction. Supabase Auth is the initial sign-in choice, but its integration is not included in the v1 schema migration.

## Platform-role extension (migration 2)

`dsk_platform_members` stores DSK-wide `owner` and `admin` roles, separate from Supabase Auth and separate from organization/project memberships. A partial unique index allows at most one platform owner. The table starts empty; the first owner is claimed by a verified Supabase identity through the temporary-secret bootstrap flow documented in [AUTHENTICATION.md](AUTHENTICATION.md). The bootstrap creates no account and does not hard-code an email or provider subject.

These are application roles, not PostgreSQL database roles. This migration does not seed an owner or grant platform privileges to any existing user.

## Project database resources (migration 3)

`dsk_project_databases` records one database resource per project: the configured cluster ID, deterministic database and runtime-role names, lifecycle status and timestamps. A restrictive foreign key prevents deleting project metadata before its database resource is removed. Check constraints limit the accepted cluster IDs, generated names and lifecycle states.

The table deliberately has no connection string, password or customer schema/data columns. Provisioning generates a random runtime-role password, returns the DSN once with `Cache-Control: no-store`, and does not persist that secret; project administrators must retain it securely or rotate it. The runtime PostgreSQL role is non-superuser, cannot create databases or roles, and has a connection limit of 20. Each project database revokes `CONNECT`/`TEMPORARY` from `PUBLIC`; its runtime role receives database access and `USAGE`/`CREATE` on that database's public schema. Cluster-wide access to any pre-existing database still depends on that database's ACLs.

This migration stores resource metadata only. It does not create a PostgreSQL database, select a cloud provider, create customer tables or configure a SQL/API gateway.

## Integrity and authorization

- Provider subjects are unique per provider; user email is deliberately not unique.
- Organization slugs are globally unique; project slugs are unique within their organization.
- Database checks constrain statuses and role names. `updated_at` triggers maintain modification timestamps.
- Foreign keys and role constraints protect data integrity but do not replace server-side authorization. Every API operation must still verify the authenticated DSK user and their organization/project permissions.
- The API creates organizations with the authenticated creator as `owner`, lists only organizations the caller belongs to, lets organization owners/admins create projects, and scopes project listings to organization membership plus explicit project grants. New projects remain `pending` until an authorized administrator provisions a database.
- `POST /v1/organizations/{organizationId}/projects/{projectId}/database` permits an organization owner/admin or project admin to provision an isolated database; a project admin can also rotate that database's runtime credential. Other project roles are denied.
- Member invitations and membership management, row-level security, audit events, API keys, customer-schema migrations, usage metering and billing are not implemented yet. Platform `owner`/`admin` records in migration 2 do not grant organization or customer-data access by themselves.

Customer tables belong in the data plane, not in this control-plane database or in a generic JSONB record store. The initial provisioning code is guarded by an opt-in PostgreSQL connection, and its ephemeral PostgreSQL 17 CI integration test passes for the currently covered flows. Amazon RDS for PostgreSQL is the selected initial production target; staging compatibility, network setup and the operational plan remain outstanding.
