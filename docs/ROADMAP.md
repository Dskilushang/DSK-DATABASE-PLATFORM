# Product roadmap

Roadmap items are planned until implementation and verification are recorded. The PostgreSQL data-plane CI smoke test has passed on this branch; current coverage includes provisioning, authorization, credential rotation, recovery after a metadata-activation failure, and cleanup. The current requirement is zero cloud spend, so no paid production provider is approved; AWS RDS is not guaranteed to remain free, and no AWS environment has been provisioned. This does not constitute production hosting, security or operations approval.

## Phase 0 — Foundation

- [x] Create repository and initial monorepo structure.
- [x] Define control-plane/data-plane boundary.
- [x] Add local PostgreSQL development service.
- [x] Add API health endpoint and console landing page.
- [x] Install dependencies and generate a reproducible lockfile.
- [x] Configure CI to run build, lint, typecheck and tests.
- [x] Add a PostgreSQL connection pool plus separate liveness/readiness probes (database integration verification remains environment-dependent).

## Phase 1 — Control plane

- [x] Configure and document an explicit migration runner; migrations remain a separate deployment step from API startup.
- [x] Add the DSK identity, organization and project schema; verify migration up/down and integrity constraints against PostgreSQL 17 in CI.
- [x] Implement Supabase Auth token verification and transactional mapping to stable DSK UUIDs; add PostgreSQL 17 identity/concurrency smoke coverage to CI.
- [x] Add a secret-gated, one-time initial platform-owner claim for verified identities without seeding users or hard-coding an email.
- [x] Add authenticated organization creation/listing and organization-scoped project metadata routes with membership-based authorization.
- [ ] Add member invitations and organization/project membership management for additional users.
- [x] Enforce organization/project administrator permissions on the implemented database-provisioning and credential-rotation operations.
- [ ] Extend membership and project-role enforcement to all future data-plane and management operations.
- [ ] Audit events and request correlation.
- [ ] API rate limiting and standardized errors.

## Phase 2 — Secure PostgreSQL projects

- [x] Add optional PostgreSQL cluster configuration and deterministic per-project database/runtime-role provisioning code.
- [x] Issue project-specific credentials once, rotate them, and keep their passwords out of control-plane metadata.
- [x] Add and execute the PostgreSQL 17 CI smoke test for database isolation, least-privilege roles, authorization, credential rotation, activation-failure recovery and resource cleanup.
- [ ] Expand failure-injection and recovery coverage across the remaining provisioning and destructive lifecycle steps; review operational recovery procedures.
- [ ] Select a production provider only after confirming that its ongoing cost meets the platform's budget; do not rely on a trial or time-limited free tier as a zero-cost guarantee.
- [ ] If a suitable no-cost provider is verified and approved, provision and validate a private staging environment; otherwise keep using local PostgreSQL and ephemeral CI.
- [ ] Implement customer-schema migration workflows and a SQL/API gateway.
- [ ] Add durable provisioning jobs, retries, reconciliation, deletion and credential revocation workflows.
- [ ] Add cross-tenant isolation coverage for all customer-data access paths.

## Phase 3 — Developer experience

- [ ] SQL editor and schema browser.
- [ ] Migration workflow.
- [ ] REST gateway and OpenAPI.
- [ ] TypeScript SDK and CLI.
- [ ] Import and export.

## Phase 4 — Platform services

- [ ] Realtime subscriptions.
- [ ] Object storage and signed URLs.
- [ ] Serverless functions and jobs.
- [ ] Webhooks and event delivery.

## Phase 5 — Production operations

- [ ] Automated backups and restore tests.
- [ ] Point-in-time recovery.
- [ ] Metrics, logs, tracing and alerts.
- [ ] Quotas, usage metering and billing.
- [ ] High availability and disaster recovery.
- [ ] Security assessment and load testing.

## Release policy

No phase is complete because its UI or code exists. Completion requires implementation, automated tests, operational documentation, execution evidence and review of failure and security cases.
