# Production provider and cost guardrail

## Current decision

The active requirement is **no cloud charges and no payment after a free trial**. No paid production provider, cloud staging resource, or domain purchase is approved. Do not create or modify cloud resources until the account-specific limits, zero-cost behavior and deployment plan have been reviewed and explicitly approved.

Native DSK authentication is primary; Supabase Auth remains an optional external identity adapter. Neon is selected for the control plane and isolated customer databases; Render remains the selected application-hosting target. Selection is an architecture decision, not proof that services are deployed or live.

## Implementation and validation snapshot

The repository now contains:
- Native DSK identity, sessions, organizations/projects and tenant authorization.
- PostgreSQL control-plane migrations and a scoped SQL gateway.
- A PostgreSQL project-database provider and a Neon Management API provider adapter.
- Neon project creation with operation polling, early persistence of provider identifiers, a DSK-managed least-privilege runtime role, encrypted runtime connection URIs, credential rotation, deletion safeguards and compensation cleanup.
- Automated tests for the Neon API client and provider lifecycle, plus PostgreSQL integration tests for the existing control-plane/data-plane behavior.
- GitHub Actions CI for migrations, schema checks, PostgreSQL integration, SDK HTTP E2E, rollback, lint, typecheck, tests, builds and Docker image builds.

The latest verified CI run for commit [`1b1b821`](https://github.com/Dskilushang/DSK-DATABASE-PLATFORM/commit/1b1b821ba5c3c61cef5d4e37094aed63bb040576) completed successfully: [workflow run #151](https://github.com/Dskilushang/DSK-DATABASE-PLATFORM/actions/runs/50704867198).

**Not yet live-validated:** the Neon API key has not been used by a deployed DSK API; no real Neon tenant project has been provisioned by DSK; no control-plane database has been created in Neon; no public API or console has been deployed. The GitHub Actions CI uses mocked Neon API tests and disposable PostgreSQL, not a live Neon account.

## Required runtime configuration

The API always requires `DATABASE_URL` for the DSK control-plane PostgreSQL database. Neon project provisioning additionally requires all of:
- `NEON_API_KEY` (secret)
- `NEON_ORG_ID`
- `NEON_REGION_ID`
- `DATA_PLANE_CREDENTIALS_KEY` (secret, 32 random bytes encoded as 64 hexadecimal characters)

The Neon adapter provisions isolated customer databases; it does **not** replace the mandatory control-plane `DATABASE_URL`. The control-plane database must be separately provisioned and its connection URL configured on the API runtime. Production also requires `SL_API_KEY` and `SL_FROM` for native email verification and recovery through Sendliberty, plus an explicit `CORS_ORIGIN`. Sendliberty uses HTTPS API requests; no SMTP server or DNS setup is required.

Repository Actions secrets and variables are not automatically made available to a deployed Render service. They must be added to the runtime's environment/secret configuration or passed through a deliberately configured deployment workflow. Never expose them to the browser or commit them.

## Still unimplemented or unverified

- Live Neon API authentication and a real project lifecycle test.
- A separately provisioned, persistent Neon control-plane PostgreSQL database and its migrations.
- Render service/console deployment, runtime secret wiring, HTTPS endpoint and CORS verification.
- Static console export and removal of its server-side proxy before using a static hosting target.
- Neon Object Storage integration, scoped upload/download authorization and storage lifecycle.
- Browser-based console E2E, backup/restore with integrity checks, project API keys, invitations/member administration, persistent audit/metrics/logging/alerts, IP/global abuse controls, Realtime and a safe isolated Functions runtime.
- Production load, availability, incident response, retention and operational monitoring.

Storage, Realtime and Functions must remain marked unavailable in the console until their real APIs are implemented and tested.

## No-cloud-cost development path

- Use the existing PostgreSQL 17 GitHub Actions service for disposable integration tests. GitHub usage remains subject to the repository owner's plan and included minutes.
- Use local Docker Compose PostgreSQL only on a machine where Docker is already installed.
- These paths validate code and migrations; they are not 24/7 hosting, production backups, high availability or customer support.

A trial, promotional credit or advertised free tier is not a guarantee of zero future charges. Eligibility, quotas, overages, storage, backups, networking and data transfer can change. A budget alert is not a hard spend cap. If strict zero spend remains mandatory, keep public hosting deferred until current account-specific terms are checked and the account owner approves the exact resources.

## Deployment safety gates

1. Verify current account-specific Neon Free limits, project quotas, region availability, storage/egress and suspension behavior.
2. Provision a dedicated control-plane database only after the account owner explicitly approves the resource and confirms zero-cost terms.
3. Configure runtime secrets in the actual API host; do not assume GitHub repository secrets are automatically available there.
4. Apply migrations to the new disposable/purpose-created control-plane database and verify schema/auth checks before storing real user data.
5. Run a controlled Neon project create/query/rotate/delete test, verify tenant isolation and confirm cleanup.
6. Configure Render API and console only after static-console compatibility, CORS, SMTP and secret handling are validated.
7. Obtain explicit approval before any paid upgrade, payment method, custom domain or resource that may incur charges.

No public host, DNS/domain, HTTPS deployment, production secret store, or external application endpoint has been created or verified. Never send passwords, access keys, tokens or connection URLs in chat.
