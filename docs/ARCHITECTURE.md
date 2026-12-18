# Architecture

## Architectural boundary

The platform is split into a control plane and a data plane.

### Control plane

Owns accounts, organizations, memberships, projects, lifecycle state, provisioning jobs, infrastructure references, plans, quotas and audit events.

### Data plane

Runs customer workloads: PostgreSQL clusters or isolated database instances, per-project credentials and network policies, connection pooling, backups, restore workflows and replication.

A control-plane database must not store customer table contents. A project identifier is not an authorization mechanism. Every operation must validate the authenticated principal, organization membership, project membership and required permission.

## Identity boundary

Supabase Auth is selected as the initial sign-in provider. DSK owns stable internal user UUIDs and maps verified provider subjects to those UUIDs; organization, project and resource references use DSK IDs, never provider IDs. The provider can be replaced without rewriting ownership relationships. This authentication choice does not commit customer databases or data-plane workloads to Supabase. The integration itself is not implemented yet.

## Initial services

- Console: Next.js application.
- API: NestJS control-plane service.
- Contracts: shared API response types.
- PostgreSQL: local development dependency for control-plane metadata.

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
