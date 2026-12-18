# Control-plane data model v1

The initial schema is defined by [`apps/api/migrations/1797595916052_control-plane-v1.sql`](../apps/api/migrations/1797595916052_control-plane-v1.sql). It is a small control-plane foundation, not a production database service or the customer data plane.

## Tables in v1

- `dsk_users`: internal DSK UUID, account status and timestamps.
- `dsk_user_identities`: maps `(provider, provider_subject)` to a DSK user UUID. Provider subjects are opaque external identifiers; email is mutable metadata and is not a key.
- `dsk_organizations`: organization name and globally unique URL slug.
- `dsk_organization_members`: organization/user membership with `owner`, `admin` or `member` role. A deferred database constraint requires every committed organization to have exactly one owner.
- `dsk_projects`: project metadata scoped to an organization, with a scoped slug and lifecycle status.
- `dsk_project_members`: project-scoped `admin`, `developer` or `viewer` membership. Composite foreign keys ensure a project member is also a member of that project's organization; removing an organization membership revokes the user's project memberships.

IDs are generated as DSK-owned UUIDs. No platform owner, user, organization or project is seeded. Organization creation and its initial owner membership must be inserted in the same transaction. Supabase Auth is the initial sign-in choice, but its integration is not included in this schema migration.

## Integrity and authorization

- Provider subjects are unique per provider; user email is deliberately not unique.
- Organization slugs are globally unique; project slugs are unique within their organization.
- Database checks constrain statuses and role names. `updated_at` triggers maintain modification timestamps.
- Foreign keys and role constraints protect data integrity but do not replace server-side authorization. Every API operation must still verify the authenticated DSK user and their organization/project permissions.
- Runtime roles, row-level security, invitations, audit events, API keys, provisioning resources, usage metering, billing and customer database schemas are not part of v1.

Customer tables belong in the data plane, not in this control-plane database or in a generic JSONB record store. Provisioning must create isolated credentials and enforce network and authorization boundaries.
