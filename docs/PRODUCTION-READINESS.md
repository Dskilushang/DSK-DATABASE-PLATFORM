# Production provider and cost guardrail

## Current decision

The active requirement is **no cloud charges and no payment after a free trial**. No paid production provider, cloud staging resource, or domain purchase is approved. Amazon RDS for PostgreSQL is not guaranteed to remain free; treat it as a paid service unless current account-specific terms and estimates are reviewed and the account owner approves them.

Native DSK authentication is primary; Supabase Auth remains an optional external identity adapter. Neon is selected as the development target for the control plane, isolated customer projects and object storage; the provider adapter and hosted environment are not yet implemented or validated. Render is selected for the console/API hosting target. See [hosting architecture](HOSTING-ARCHITECTURE.md). Do not create or modify cloud resources until the provider integration, zero-cost account limits and deployment plan have passed review.

## Implementation and validation snapshot

The worktree contains partial native authentication, organizations/projects, per-project PostgreSQL provisioning, encrypted runtime credentials, a cursor-based SQL gateway, an SDK, and console flows. This is evidence of local functionality—not production readiness.

Validated locally on a disposable native PostgreSQL **17.12** server (`embedded-postgres` installed under `/tmp`, not added to the repository):

- Applied all five migrations; `db:verify-schema` and native `db:verify-auth` passed.
- `db:verify-data-plane` passed against two actual PostgreSQL databases: provision/recovery, least-privilege runtime roles, project isolation, parameter binding, read-only viewer enforcement, credential rotation, and cleanup.
- `db:verify-sdk-e2e` passed through a real local HTTP listener using the TypeScript SDK: native signup/verification/login (with an in-memory test mailer), organization/project creation, two isolated databases, parameterized SQL, row/byte caps, cross-tenant denial, and database delete/recreate with data loss verified.
- Rolled all five migrations back in reverse order; `db:verify-rollback` passed.
- Started the built API entry point on a local port and received a successful PostgreSQL readiness response.

These were local one-off checks. A prior GitHub Actions run for commit [`2ef8a2a`](https://github.com/Dskilushang/DSK-DATABASE-PLATFORM/actions/runs/50407679009) passed its then-current workflow, but it did not include the SDK-over-HTTP E2E now configured here or validate this uncommitted worktree. No CI result verifies the current local changes. None of these checks establishes production load, availability, networking, or browser behavior.

The gateway now reads `pg-cursor` one row at a time and stops when its response row/serialized-byte caps are reached. It bounds rows retained for the response, **not** total PostgreSQL work or worst-case memory: PostgreSQL and `pg` must still materialize and decode an individual row before DSK can reject it. A single exceptionally large cell can therefore cause a memory spike. Query-cost controls and an absolute memory limit remain open.

Still unimplemented or unverified: browser-based console E2E, backup/restore with integrity checks, project API keys, invitations/member administration, persistent audit/metrics/logging/alerts, IP/global abuse controls, Storage, Realtime, and a safe isolated Functions runtime. The console must continue to show Storage, Realtime, and Functions as unavailable until their real APIs are tested. No public host, DNS/domain, HTTPS deployment, production secret store, or external application endpoint has been created or verified.

## No-cloud-cost development path

- Use the existing PostgreSQL 17 GitHub Actions service for disposable integration tests. GitHub usage is still subject to the repository owner's plan and included minutes.
- Use the local Docker Compose PostgreSQL service only where Docker is already installed. It avoids a cloud database invoice, but still uses local hardware, electricity, and operator time.
- These paths validate code and migrations; they are not 24/7 hosting, production backups, high availability, or customer support.

## Free-tier warning

A trial, promotional credit, or advertised free tier is not a guarantee of zero future charges. Eligibility, limits, overages, storage, backups, networking, and data transfer may change. A budget alert is not a hard spend cap.

If strict zero spend remains mandatory, keep public hosting deferred until the account owner approves an actual provider and estimate. Self-hosting on existing hardware may avoid a provider invoice, but still has hardware, power, connectivity, security, and maintenance costs.

## Reconsidering a managed provider

Before any paid deployment:

1. Review the current account-specific monthly estimate for compute, storage, backups, networking, and data transfer.
2. Select an account owner and region based on customer location, data residency, latency, availability, and cost.
3. Obtain explicit approval before creating resources.
4. Validate PostgreSQL 17 compatibility in disposable staging, including `CREATEDB`/`CREATEROLE`, database ownership/comments, ACLs, cleanup, and `pg_terminate_backend` permissions.
5. Use private networking, separate migration/provisioning/runtime identities, managed secrets, TLS verification, tested backups, and restore drills.

No AWS account, VPC, RDS instance, production endpoint, secret, or Supabase customer-database project has been created. Never send passwords, access keys, or tokens in chat. See [authentication and environment configuration](AUTHENTICATION.md), the [security model](SECURITY.md), the [database migration workflow](DATABASE-MIGRATIONS.md), and the [roadmap](ROADMAP.md).
