# Architecture

## Architectural boundary

The platform is split into a control plane and a data plane.

### Control plane

Owns accounts, organizations, memberships, projects, lifecycle state, provisioning jobs, infrastructure references, plans, quotas and audit events.

### Data plane

Runs customer workloads: PostgreSQL clusters or isolated database instances, per-project credentials and network policies, connection pooling, backups, restore workflows and replication.

A control-plane database must not store customer table contents. A project identifier is not an authorization mechanism. Every operation must validate the authenticated principal, organization membership, project membership and required permission.

## Identity boundary

Supabase Auth is the initial sign-in provider. The API verifies access tokens with Supabase Auth and transactionally maps the verified provider subject to a stable DSK-owned user UUID on first authenticated use. Email is mutable metadata, not an identity key; the API does not trust a JWT payload or provider ID supplied by the caller. Organization, project and resource references use DSK IDs, never provider IDs. The provider can be replaced without rewriting ownership relationships. This authentication choice does not commit customer databases or data-plane workloads to Supabase.

`GET /v1/auth/me` returns the authenticated DSK principal. `GET /v1/platform/me` reports the caller's DSK-wide platform role, and `POST /v1/platform/bootstrap/owner` allows a verified identity to claim the single initial owner role with a temporary deployment secret. Authenticated organization/project routes enforce membership checks. The first PostgreSQL data-plane slice provisions one database and restricted login role per project, with administrator-only provisioning and one-time credential issuance/rotation. It runs only against an explicitly configured PostgreSQL cluster. No paid production provider is approved under the current zero-cloud-spend requirement; AWS RDS is not guaranteed to remain free. Provider selection, customer SQL/API gateways and production operations remain open. See [Supabase Auth integration](AUTHENTICATION.md) and [production readiness](PRODUCTION-READINESS.md).

## Initial services

- Console: Next.js application.
- API: NestJS control-plane service.
- Contracts: shared API response types.
- PostgreSQL: local development dependency for control-plane metadata.
- Data-plane module: optional PostgreSQL admin connection; creates a DSK-named database and least-privilege application role for an authorized project administrator. The API returns the generated DSN once and does not persist its password.

The initial adapter targets an operator-configured PostgreSQL server; it is not yet a managed-cloud provider integration. No managed production target is selected under the zero-cloud-spend requirement; AWS RDS is not guaranteed to remain free, and no AWS resources have been provisioned. Project-level advisory locks serialize provisioning and credential rotation across API instances. Customer database contents stay out of control-plane storage. The provisioning login needs `CREATEDB` and `CREATEROLE`, must not be a PostgreSQL superuser, and should be dedicated to a data-plane cluster. Each project database revokes `CONNECT`/`TEMPORARY` from `PUBLIC` and grants access only to its generated runtime role; that role receives access only to the project's public schema. PostgreSQL's default `PUBLIC CONNECT` grants on pre-existing databases remain an operator responsibility, which is another reason to use a dedicated data-plane cluster and restrict its maintenance database. Production routing, network policies, connection pooling, tenant migrations and safe asynchronous deletion are not implemented. See [production readiness](PRODUCTION-READINESS.md) for the staging gates.

## Future service boundaries

Identity, project provisioning, SQL gateway, REST gateway, realtime, object storage, functions, audit, billing and observability should be separated when their scaling or security requirements justify it. Begin with a modular monolith and explicit module boundaries rather than premature microservices.

## Reliability requirements

- Idempotent provisioning jobs.
- Explicit project lifecycle states.
- Transactional metadata updates.
- Retry with bounded exponential backoff.
- Durable job state and dead-letter handling.
- Health, readiness and liveness endpoints.
- Tested backup restoration, not merely successful backup creation.
