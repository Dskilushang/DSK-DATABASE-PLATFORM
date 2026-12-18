# Production provider decision and readiness

## Decision status

**Initial data-plane provider target: Amazon RDS for PostgreSQL.** This is an architecture choice for the first production preparation step, not evidence that an AWS environment has been provisioned or validated. Supabase remains the initial authentication provider only; do not create or modify a Supabase project for customer databases as part of this decision.

The current data-plane adapter connects to an operator-configured PostgreSQL maintenance database and uses PostgreSQL commands to create a database and restricted login role per DSK project. A managed PostgreSQL instance is a closer fit to that model than managing one Supabase project per DSK project, which would require a separate Supabase Management API adapter and a different project lifecycle.

RDS must pass a staging privilege and behavior check before it is treated as a supported provider. In particular, verify the non-superuser provisioning role's `CREATEDB`/`CREATEROLE` behavior, role membership administration, database comments and ownership, and the `pg_terminate_backend` privilege required by cleanup.

## What is not decided or provisioned

- No AWS account, VPC, RDS instance, secret, or production endpoint has been created.
- The AWS region is not selected. Choose it after reviewing customer locations, data-residency requirements, latency, service availability, and cost; no region is pre-approved.
- The API hosting target, production budget, backup-retention period, and availability target remain open.
- A shared RDS instance provides database/role separation, not per-project CPU or memory isolation. Quotas, connection limits, capacity planning, and a future cluster-sharding strategy are still required.

## Preparation checklist

1. **Confirm account and region:** select an AWS account, region, expected pilot size, availability target, and monthly cost limit. Do not send credentials or secrets in chat.
2. **Build a staging environment first:** provision PostgreSQL 17 in private subnets with no public database ingress. Permit access only from the API network and explicitly approved operator paths.
3. **Separate identities and secrets:** keep control-plane runtime, migration, and data-plane provisioning credentials distinct. The provisioner must not be a PostgreSQL superuser; validate its exact RDS grants. Store credentials in a managed secret store and use TLS certificate verification (`sslmode=verify-full`).
4. **Test provider compatibility:** add a separately gated staging smoke test rather than weakening the current loopback-only destructive CI test. Verify provisioning, cross-project denial, rotation, activation-failure recovery, cleanup, and the required session-termination permissions against RDS.
5. **Set operational safeguards:** define per-project connection/resource quotas, alarms, log retention, backup retention, restore/PITR drills, maintenance windows, and incident ownership before a customer pilot.
6. **Gate production launch:** complete security/isolation review, load testing, failure recovery, backup restoration, and an explicit review of the shared-cluster isolation limits.

## Deployment boundaries

Keep `DATABASE_URL` for control-plane metadata separate from `DATA_PLANE_ADMIN_DATABASE_URL`; use a stable `DATA_PLANE_CLUSTER_ID`. Apply control-plane migrations as an explicit deployment step, not from API startup. The API remains disabled for data-plane provisioning until both data-plane settings are configured. See [authentication and environment configuration](AUTHENTICATION.md), the [security model](SECURITY.md), and the [database migration workflow](DATABASE-MIGRATIONS.md).
