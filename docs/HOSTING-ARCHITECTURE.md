# DSK DATABASE PLATFORM — Hosting architecture

**Decision status:** selected architecture for development and zero-cost preview.  
**Production status:** not deployed; no provider resources or billing instruments have been created.

## 1. Responsibility split

| Layer | Provider | Responsibility |
| --- | --- | --- |
| Web console | Render Static Site (Free) | Publish the Next.js console as static assets after removing the server-side API proxy. |
| Control Plane API | Render Web Service (Free) | Run the NestJS API, authentication, organization/project control plane and SQL gateway. |
| Control Plane PostgreSQL | Neon Free | Store DSK users, identities, sessions, organizations, projects, metadata and encrypted customer-database references. |
| Customer data plane | Neon Free, one Neon project per DSK project | Give each DSK project its own PostgreSQL project, credentials, compute quota and storage boundary. |
| File storage | Neon Object Storage | Store customer uploads and generated objects; never use the Render filesystem for durable files. |
| CI and disposable integration DB | GitHub Actions | Continue running PostgreSQL 17 integration tests and migration rollback checks. |

The API remains the only trusted component that handles database credentials. The browser must never receive a customer database connection string, management token, or provisioner credential.

## 2. Why Prisma Postgres is not the selected database provider

Prisma Postgres is not suitable for the current DSK customer data-plane design: its official documentation says custom PostgreSQL roles are unsupported and `CREATE ROLE` fails. DSK's current provisioning tests explicitly verify separate runtime roles, least privilege, credential rotation and viewer read-only enforcement.

This is a compatibility decision, not a rejection of Prisma ORM as a library. Prisma ORM is optional when connecting to PostgreSQL. DSK currently uses `pg` and SQL migrations; keep one migration authority rather than running Prisma Migrate alongside node-pg-migrate.

Official reference: https://www.prisma.io/docs/postgres/faq

## 3. Why Neon is selected for database and file storage

Neon documents an embedded-Postgres model for platforms: create one Neon project per customer through its API, retain that customer's connection string server-side, and manage the database behind the DSK interface. Neon also supports custom Postgres roles and an S3-compatible Object Storage product.

The published Free limits (checked 20 December 2026) include:
- 100 projects per workspace;
- 100 CU-hours per project per month;
- 1 GB PostgreSQL storage per project, with a 20 GB account-wide total;
- 5 GB public egress per project per month;
- 5 GB Object Storage per project;
- 10 branches per project;
- 6 hours of instant-restore history and one manual snapshot;
- no credit card and no automatic usage billing on the Free plan.

These are hard development limits, not unlimited hosting. Reaching a quota can suspend compute or prevent writes until the allowance resets. The Free plan has no uptime SLA and no managed daily backup retention. Keep independent exports and test restoration before storing irreplaceable customer data.

Official references:
- https://neon.com/pricing
- https://neon.com/docs/introduction/plans
- https://neon.com/platforms
- https://neon.com/docs/ai/neon-mcp-server

## 4. Render's role and free-tier boundaries

Render is responsible for the application runtime and console delivery, not the customer database fleet or durable file storage.

For the Free plan:
- Static Sites and Web Services are supported.
- A Free Web Service spins down after 15 minutes without inbound traffic; waking it can take about one minute.
- Free Web Services have an ephemeral filesystem; uploads and local database files are lost on restart, deploy or spin-down.
- The workspace receives 750 Free instance hours per calendar month, shared by its Free Web Services.
- Free Postgres expires after 30 days, so it is not selected for persistent DSK data.
- If bandwidth or build-pipeline limits are exhausted without a payment method, Render suspends services or disables new builds rather than charging a card that is not on file.

The intended Render arrangement is one API Web Service plus one static console. The console must be decoupled from its current Next.js server-side API proxy before static export. The API will expose HTTPS endpoints and allow only the configured console origin through CORS.

Official reference: https://render.com/docs/free

## 5. Required implementation before deployment

The architecture is selected, but the following engineering gates must pass before any hosted deployment:

1. Replace the current single-cluster PostgreSQL provisioner with a Neon Management API provider that creates one isolated Neon project per DSK project.
2. Provision a restricted runtime role in each tenant project; verify login, grants, connection limits, role membership, and that the role is neither superuser nor able to create roles/databases or bypass RLS.
3. Store Neon project IDs and direct/pooled connection details only in the encrypted credential vault. Use pooled connections for normal API traffic and direct connections for migrations/admin operations.
4. Make provision, retry, credential rotation and deletion idempotent. Use the Neon project API for lifecycle operations rather than assuming a shared-cluster superuser is available.
5. Add automated provider tests for successful creation, partial failure cleanup, duplicate requests, rotation, deletion, tenant denial and quota exhaustion.
6. Integrate Neon Object Storage through its S3-compatible API, with private-by-default buckets, scoped upload/download authorization, size/type limits, and no public object URLs by default.
7. Convert the console to a static export and use a configured public API origin. Remove the Prisma Composer-dependent proxy from the console and configure explicit API CORS.
8. Add Render Blueprint configuration for the API and static console. Keep all cloud deployment workflows manual and disabled by default.
9. Verify account/workspace limits and region selection in the provider dashboards. No paid upgrade, payment card, custom domain purchase, or paid resource is authorized.

## 6. Deployment safety

- Do not run the existing Prisma deployment workflow.
- Do not create Render, Neon, DNS, or storage resources as part of CI.
- Do not place credentials in Git, source files, PR descriptions, screenshots, or chat.
- Do not merge provider or deployment changes until CI, disposable integration tests and security checks pass.
- A successful GitHub Actions build is not evidence of a deployed service or production availability.
- If an account requires a card, paid plan, paid overage, or a trial that later converts to billing, stop and keep the service local/CI-only.

## 7. Current reality

The DSK repository already has a working control-plane foundation and PostgreSQL integration coverage in GitHub Actions. The Render/Neon architecture above is the chosen target, not an assertion that cloud resources exist. The first active UI/UX work is the protected organization member directory; invitations and role changes remain separate API features.
