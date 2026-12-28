# Production readiness and deployment status

Last verified: 2026-12-25

## Current deployment snapshot

The repository is deployed from the `main` branch to two Render Free web services:

| Component | Render service | Public URL | Latest verified deployment |
|---|---|---|---|
| DSK API | `dsk-database-platform-api` | https://dsk-database-platform-api.onrender.com | `9d7b993c7baea0a9ef550589b66f3126387a5838` — Live |
| DSK Console | `dsk-database-platform-console` | https://dsk-database-platform-console.onrender.com | `9d7b993c7baea0a9ef550589b66f3126387a5838` — Live |

The console's latest Render logs confirm that Next.js 15.5.31 started successfully and reported `Ready`; Render marked the service Live. The earlier console deployment using the same code before the Next.js runtime correction failed during update. The correction removed `output: "standalone"` so the configured `next start` command is valid.

GitHub Actions CI run #180 for commit `9d7b993c` completed successfully. It passed PostgreSQL migrations and integration checks, SDK HTTP E2E, native authentication and tenant authorization tests, data-plane lifecycle tests, rollback checks, lint, typecheck, unit tests, application builds and Docker image builds.

The API's readiness endpoint was previously verified with `status: "ok"` and `checks.database: "ok"`. On 2026-12-25, Render still reports the API and console deployments from commit `9d7b993c` as Live, and GitHub CI run #180 remains the latest verified successful workflow run. A fresh browser-based end-to-end check against the public console and API has not yet been completed. Render deployment status and a successful build are not substitutes for that check.

## Current application capabilities

Implemented in the repository:
- Native DSK authentication, email verification/recovery flows, session refresh through an HttpOnly cookie, logout and session revocation.
- Organizations, membership roles, projects and tenant authorization.
- PostgreSQL control-plane migrations and API health/readiness checks.
- Project database lifecycle API, provider abstraction, Neon management adapter, encrypted runtime credentials, credential rotation and deletion safeguards.
- Console pages for Overview, Projects, Explorer, SQL Editor, Auth, Storage, Realtime, Functions, Settings and Monitoring.
- The Projects page loads organizations/projects through the DSK API and requests each project's database status. Project creation creates metadata only; it does not create a customer database.

Not yet proven as working end-to-end in the deployed browser:
- Browser sign-in/session restoration and authenticated organization/project workflows.
- Console-to-API proxy routing under the deployed Render configuration.
- SQL Editor execution through a configured customer database gateway.
- Full customer database provisioning, query, credential rotation and deletion against a live provider.

The console must not represent a feature as operational merely because its page exists.

## Provider and zero-cost guardrails

The active requirement is **$0 spend**, with no payment method or paid resource approved. Render services currently use the Free plan. Free hosting may sleep, has resource limits and is not a production availability guarantee.

Neon is the selected PostgreSQL data-plane provider, but selection is an architecture decision, not proof that customer databases are provisioned. A fresh Render environment-variable name audit on 2026-12-25 found only `API_PORT`, `AUTH_SMTP_URL`, `DATABASE_URL`, `SL_API_KEY` and `SL_FROM` on the API service. The Neon and credential-vault settings are absent, so the deployed API cannot provision Neon customer databases or enable the SQL gateway. The required Neon configuration includes:
- `NEON_API_KEY` (secret)
- `NEON_ORG_ID`
- `NEON_REGION_ID`
- `DATA_PLANE_CREDENTIALS_KEY` (secret, 32 random bytes encoded as 64 hexadecimal characters)
- `DATA_PLANE_ADMIN_DATABASE_URL` and `DATA_PLANE_CLUSTER_ID` are needed only if the alternative direct-PostgreSQL provisioner is selected; they are not the required Neon path.

Never expose these values in chat, logs, browser code or Git. Do not initiate a real provider create/delete operation until account-specific free limits, billing behavior and cleanup safeguards have been reviewed and the account owner explicitly approves it.

A free tier, trial or promotional credit is not a guarantee of zero future charges. Storage, compute, egress, backups, quotas and plan terms can change. Do not add a payment method, upgrade a service, buy a domain or create a potentially billable resource without explicit approval.

## Console/API integration notes

The console uses same-origin requests under `/api/v1/*`; Next.js rewrites these to the configured `DSK_API_PROXY_ORIGIN`. The Dockerfile currently has a Compose-oriented fallback of `http://api:4000`; Docker Compose explicitly supplies that internal service address. Render has a `DSK_API_PROXY_ORIGIN` environment variable configured, but its value is intentionally not recorded here. Verify the deployed proxy by checking browser requests and API request logs before changing the value or the Dockerfile.

Do not assume GitHub repository secrets are automatically available to Render. Runtime secrets must be configured on the actual API service and must never be committed.

## Remaining work, in priority order

1. Verify the deployed public console loads, then verify its liveness/readiness calls through the same-origin proxy.
2. Perform browser E2E for sign-in, session refresh, organization list, project list and project metadata creation. Use a test account and avoid destructive changes to real user data.
3. Verify the control-plane database connection and schema on the deployed API.
4. Configure Neon only after reviewing the account's free-tier limits and billing behavior, then add `NEON_API_KEY`, `NEON_ORG_ID`, `NEON_REGION_ID` and `DATA_PLANE_CREDENTIALS_KEY` to the Render API service. Until then, customer database provisioning remains unavailable.
5. Implement and test the SQL Editor against a real, isolated test database before enabling it.
6. Implement Storage, Realtime and Functions as separate scoped services. Until their APIs, authorization and isolation are implemented and tested, mark them unavailable.
7. Add operational safeguards: audit events, usage limits, backups/restore verification, abuse controls, monitoring and incident procedures.

## Development and deployment rules

- Work directly on `main`; do not create secondary branches or pull requests.
- Keep changes small, inspect the current code before editing, and run CI after every commit.
- Do not claim a feature is complete based only on a successful build or a page existing.
- Do not create or delete external customer resources, enable paid services, or accept charges without explicit approval.
- GitHub Actions uses disposable PostgreSQL and automated provider tests; these validate code but are not a live Neon tenant lifecycle test.
