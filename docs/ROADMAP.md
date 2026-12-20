# Product roadmap

Roadmap items are complete only when implementation and verification are both recorded. The current worktree has local evidence from native PostgreSQL 17.12. A prior GitHub Actions run for commit `2ef8a2a` passed its then-current workflow, but it did not include the SDK-over-HTTP E2E now configured here or verify this uncommitted worktree; no CI result covers the current local changes. Browser E2E, backup/restore drill, and public deployment also remain unverified. The current cost requirement is no cloud charges; no paid provider, domain purchase, or public hosting is approved.

## Phase 0 — Foundation

- [x] Define the control-plane/data-plane boundary and self-hostable direction.
- [x] Add a local PostgreSQL 17 Compose service.
- [x] Add API liveness/readiness endpoints and a Next.js console.
- [x] Configure the pnpm workspace, frozen lockfile, and CI tasks.
- [x] Add a PostgreSQL pool plus separate liveness/readiness probes.

## Phase 1 — Control plane

- [x] Add an explicit migration runner; migrations remain a deployment step separate from API startup.
- [x] Add DSK identities, organizations, memberships, project roles, and platform-owner bootstrap.
- [x] Implement native DSK registration, email verification, login, sessions, refresh rotation/replay revocation, recovery, and identity linking.
- [x] Keep Supabase Auth optional and map verified identities to DSK-owned UUIDs.
- [x] Implement authenticated organization/project routes and cross-organization denial in code/tests.
- [x] Run migrations, schema/auth checks, and rollback checks on a disposable native PostgreSQL 17.12 server.
- [ ] Add invitations and organization/project membership management.
- [ ] Add protected audit events, request correlation, and IP/global rate limiting.
- [ ] Observe a successful GitHub Actions run for the current worktree changes (the previous successful run was for commit `2ef8a2a`).

## Phase 2 — Secure PostgreSQL projects

- [x] Add operator-configured PostgreSQL provisioning with deterministic per-project database/runtime-role names.
- [x] Enforce non-superuser project runtime-role privileges in provisioning code.
- [x] Encrypt runtime passwords in control-plane metadata; do not return DSNs or runtime passwords to clients.
- [x] Add an authenticated single-prepared-statement SQL gateway with project membership checks, viewer read-only mode, time/column/row/serialized-byte bounds, and a per-project daily quota.
- [x] Read gateway results with `pg-cursor` one row at a time; reject oversized responses while fetching rather than buffering the complete result set.
- [x] Add a destructive native PostgreSQL 17 integration script for two-project provisioning, gateway access, isolation, least privilege, rotation, activation-failure recovery, and cleanup.
- [x] Add authenticated database deletion and recreation; native SDK E2E verified the recreated database starts empty.
- [x] Exercise signup, project creation, SQL, caps, and cross-tenant denial through the external TypeScript SDK over HTTP on native PostgreSQL.
- [ ] Add durable provisioning jobs, reconciliation, and recovery after process/host crashes.
- [ ] Add backup/restore with integrity verification and a successful restore drill.
- [ ] Bound the memory cost of a single oversized PostgreSQL row and add query-cost/resource controls.
- [ ] Add customer-schema migrations, REST/OpenAPI gateway, project API keys, and machine scopes.
- [ ] Select a production provider only after current cost terms are reviewed and explicitly approved.
- [ ] Test backups, network boundaries, and every customer-data path across tenants.

## Phase 3 — Developer experience

- [x] Add an initial session-based TypeScript SDK for auth, organizations, projects, database lifecycle, and SQL gateway requests.
- [x] Run an SDK-backed HTTP integration flow against native PostgreSQL, including database delete/recreate.
- [x] Connect the console SQL editor and database lifecycle controls to authenticated API routes; keep runtime credentials out of browser responses.
- [ ] Add a live schema/catalog explorer, browser-based console E2E, CLI, and generated OpenAPI documentation.
- [ ] Add secure project API-key management before enabling public-key SDK flows.

## Phase 4 — Platform services

- [ ] Object storage and scoped signed access; the current console explicitly marks Storage unavailable.
- [ ] Realtime subscriptions with private-channel authorization; the current console explicitly marks Realtime unavailable.
- [ ] Sandboxed functions/jobs with OS-level isolation and resource limits; the current console explicitly marks Functions unavailable.
- [ ] Webhook configuration, signatures, and delivery/retry state.
- [ ] Invitations and broader organization administration.

## Phase 5 — Production operations

- [ ] Automated backups, retention policies, and actual restore tests.
- [ ] Metrics, structured logs, tracing, protected audit events, and alerts.
- [ ] Plan-aware quotas, usage metering, and billing; the current daily SQL cap is only a safety limit.
- [ ] High availability, disaster recovery, operational runbooks, and incident response.
- [ ] Security assessment and independent tenant-isolation review.
- [ ] Docker/Compose API + console + reverse proxy deployment, TLS, secret provisioning, and monitoring validated on an operator-controlled host.
- [ ] Obtain explicit approval for hosting/domain costs and verify public DNS/HTTPS accessibility.

## Release policy

No phase is complete because its UI or code exists. Completion requires implementation, automated tests, execution evidence, operational documentation, and review of failure/security cases. Do not describe DSK as a finished or production-ready BaaS until native PostgreSQL integration, external-client and browser testing, backup/restore, public deployment, and security/operations gates pass.
