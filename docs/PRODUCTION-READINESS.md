# Production provider and cost guardrail

## Current decision

The current requirement is **no cloud charges and no payment after a free trial**. Therefore, no paid production provider or cloud staging resource is approved. Amazon RDS for PostgreSQL is not guaranteed to remain free: eligibility, credits, included usage, and charges depend on the AWS account, region, and usage. Treat RDS as a paid service unless a current, account-specific estimate and terms prove otherwise and the account owner approves it.

Supabase remains the initial authentication provider only. Do not create or modify a Supabase project for customer databases under this plan. The provider for production customer databases remains unselected.

## No-cloud-cost development path

- Continue using the existing PostgreSQL 17 GitHub Actions service for disposable integration tests. It does not create an AWS database; GitHub usage is still subject to the repository owner's plan and included minutes.
- Use the repository's local Docker Compose PostgreSQL for local development, if Docker is already available. This avoids a cloud database bill, though it still uses local hardware and electricity.
- These options validate code and migrations; they are not a 24/7 production database service and do not provide production backups, availability, or customer hosting.

## Free-tier warning

Do not treat a trial, promotional credit, or advertised free tier as a guarantee of zero future charges. Limits and eligibility can change; overages, storage, backups, data transfer, or automatic upgrades may cost money. AWS Budgets can alert an account owner, but an alert by itself is not a hard spending cap.

A production database that is permanently free, always available, backed up, and operationally supported cannot be assumed. If strict zero spend remains mandatory, keep production hosting deferred and use only local/CI testing until a provider's current terms are verified and approved. Self-hosting on existing hardware may avoid a provider invoice, but still has hardware, power, connectivity, security, and maintenance costs.

## Reconsidering a managed provider

If the platform later accepts a paid service, Amazon RDS for PostgreSQL is a candidate because the current adapter manages PostgreSQL databases and roles directly. Before any deployment:

1. Compare the current account-specific monthly cost for instance, storage, backups, networking, and data transfer.
2. Select an AWS account owner/payer and region based on customer location, data residency, latency, availability, and cost.
3. Present the estimate and terms to the account owner and obtain explicit approval before creating resources.
4. Validate PostgreSQL 17 compatibility in a disposable staging environment, including `CREATEDB`/`CREATEROLE`, role membership administration, database ownership/comments, cleanup, and `pg_terminate_backend` permissions.
5. Use private networking, separate migration/provisioning/runtime identities, managed secrets, and TLS verification.

No AWS account, VPC, RDS instance, secret, production endpoint, or Supabase customer-database project has been created. Never send passwords, access keys, or tokens in chat. See [authentication and environment configuration](AUTHENTICATION.md), the [security model](SECURITY.md), and the [database migration workflow](DATABASE-MIGRATIONS.md).
