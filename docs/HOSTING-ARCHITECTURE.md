# DSK DATABASE PLATFORM — Hosting architecture

**Decision status:** selected architecture for development and zero-cost preview.  
**Production status:** not deployed; no provider resources or billing instruments have been created.

## 1. Responsibility split

| Layer | Provider | Responsibility |
| --- | --- | --- |
| Web console | Render Static Site (Free target) | Publish the console after static-export compatibility and API-origin configuration are completed. |
| Control Plane API | Render Web Service (Free target) | Run the NestJS API, authentication, organization/project control plane and SQL gateway. |
| Control Plane PostgreSQL | Neon PostgreSQL | Store DSK users, identities, sessions, organizations, projects, metadata and encrypted customer-database references. This is a separate database from tenant projects. |
| Customer data plane | Neon Management API | Create one isolated Neon project per DSK project, with a DSK-managed restricted runtime role. |
| File storage | Neon Object Storage (planned) | Store customer uploads and generated objects after S3-compatible storage integration is implemented. |
| CI and disposable integration DB | GitHub Actions | Run PostgreSQL 17 integration tests and migration rollback checks. |

The API remains the only trusted component that handles database credentials. The browser must never receive a customer database connection string, management token or provisioner credential.

## 2. Why Prisma Postgres is not the selected database provider

Prisma Postgres is not suitable for the current DSK customer data-plane design: its official documentation says custom PostgreSQL roles are unsupported and `CREATE ROLE` fails. DSK's provisioning model requires separate runtime roles, least privilege, credential rotation and viewer read-only enforcement.

This is a compatibility decision, not a rejection of Prisma ORM as a library. Prisma ORM is optional when connecting to PostgreSQL. DSK currently uses `pg` and SQL migrations; keep one migration authority rather than running Prisma Migrate alongside node-pg-migrate.

Official reference: https://www.prisma.io/docs/postgres/faq

## 3. Neon provider implementation status

The Neon Management API provider is implemented on `main`. It creates a dedicated Neon project per DSK project, waits for provider operations, creates a restricted DSK runtime role, encrypts the runtime connection URI in the DSK control-plane database, rotates runtime credentials, and deletes only a persisted project whose ID and DSK ownership name match.

Automated provider tests and the CI workflow pass. This is **mocked/API-contract and disposable-PostgreSQL validation only**. The provider has not yet been exercised against the user's live Neon organization. No Neon project has been created by DSK.

The Neon tenant-project adapter does not host the DSK control-plane database. A separate persistent PostgreSQL database is still required and must be configured as `DATABASE_URL` on the API runtime.

## 4. Render's role and free-tier boundaries

Render is the selected application runtime target, not the customer database fleet or durable file storage. Before selecting it for production, re-check current Free plan limits, sleeping behavior, instance-hour allowance, build limits and persistent-storage restrictions against the actual account. A free service that sleeps or has an ephemeral filesystem is suitable only for a constrained preview, not a production availability promise.

The intended arrangement is one API Web Service plus one static console. The console must first be decoupled from its current Next.js server-side API proxy; the API will expose HTTPS endpoints and allow only the configured console origin through CORS.

Official reference: https://render.com/docs/free

## 5. Remaining implementation and deployment gates

1. Provision a separate persistent Neon PostgreSQL database for the DSK control plane only after reviewing current account-specific free-tier terms and receiving explicit approval.
2. Configure `DATABASE_URL` for that control-plane database, apply migrations, and verify native auth and schema behavior before storing real user data.
3. Add the Neon API key, organization ID, region ID and credential-encryption key to the **actual API runtime**. GitHub repository secrets/variables do not automatically propagate to Render.
4. Perform a controlled live Neon test: create one test DSK project, verify database connection and tenant isolation, rotate its runtime credential, then delete it and confirm cleanup.
5. Integrate Neon Object Storage through its S3-compatible API, with private-by-default buckets, scoped authorization, size/type limits and no public object URLs by default.
6. Convert the console to a static export and use a configured public API origin. Remove its server-side proxy and configure explicit API CORS.
7. Add Render Blueprint configuration for the API and static console. Keep cloud deployment workflows manual and disabled by default.
8. Verify SMTP, platform-owner bootstrap, backup/restore, monitoring and incident-response procedures before any production use.

## 6. Deployment safety

- Do not run the existing Prisma deployment workflow.
- Do not create Render, Neon, DNS or storage resources as part of CI.
- Do not place credentials in Git, source files, PR descriptions, screenshots or chat.
- Do not deploy until CI, disposable integration tests and security checks pass.
- A successful GitHub Actions build is not evidence of a deployed service or production availability.
- If an account requires a card, paid plan, paid overage, or a trial that later converts to billing, stop and keep the service local/CI-only.

## 7. Current reality

The DSK repository has a working control-plane foundation, a Neon tenant-project provider implementation and PostgreSQL integration coverage in GitHub Actions. The Neon/Render architecture is the selected target, not an assertion that cloud resources exist. The first active UI/UX work remains the protected organization member directory; invitations and role changes are separate API features.
