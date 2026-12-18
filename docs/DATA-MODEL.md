# Initial control-plane data model

The following is a proposed logical model, not a deployed schema.

- users: DSK-generated UUID primary key, status, timestamps.
- user_identities: internal user UUID, provider name, external provider subject, verified email metadata; unique on (provider, provider subject).
- organizations: display name, slug, owner reference, timestamps.
- organization_members: organization, user, role, invitation state.
- projects: organization, name, region, lifecycle state, plan reference.
- project_members: project, user, scoped role.
- project_resources: project, resource type, provider reference, status.
- api_keys: project, hashed token, scopes, expiry, last-used timestamp, revocation timestamp.
- provisioning_jobs: project, operation, idempotency key, state, attempts, error summary.
- audit_events: actor, organization, project, action, target, timestamp, request ID.
- usage_daily: project, metric, quantity, aggregation date.

## Data integrity

Use UUID primary keys, foreign keys, unique constraints for slugs within their parent scope, explicit lifecycle enums and indexes for authorization lookups. Define retention and erasure behavior before collecting personal data.

## Tenant data

Customer tables belong in the data plane, not in a generic JSONB record store in the control-plane database. Provisioning must create isolated credentials and enforce network and authorization boundaries.
