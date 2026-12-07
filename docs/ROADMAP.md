# Product roadmap

Roadmap items are planned until implementation and verification are recorded.

## Phase 0 — Foundation
- [x] Create repository and initial monorepo structure.
- [x] Define control-plane/data-plane boundary.
- [x] Add local PostgreSQL development service.
- [x] Add API health endpoint and console landing page.
- [ ] Install dependencies and generate lockfile.
- [ ] Run build, lint, typecheck and tests in CI.

## Phase 1 — Control plane
- [ ] Database migrations and schema.
- [ ] Identity provider integration.
- [ ] Organizations, memberships and project authorization.
- [ ] Audit events and request correlation.
- [ ] API rate limiting and standardized errors.

## Phase 2 — Secure PostgreSQL projects
- [ ] Provisioning adapter interface.
- [ ] Isolated database/cluster provisioning.
- [ ] Credential issuance, rotation and revocation.
- [ ] Connection pooling and network policy.
- [ ] Cross-tenant isolation test suite.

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
No phase is complete because its UI exists. Completion requires implementation, automated tests, operational documentation and review of failure and security cases.
