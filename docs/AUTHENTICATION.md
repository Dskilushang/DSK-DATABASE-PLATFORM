# Supabase Auth integration

Supabase Auth is DSK's initial identity provider. It verifies credentials and issues access tokens; DSK owns its control-plane users, stable internal UUIDs, organizations and projects. This choice does not place customer databases or data-plane workloads in Supabase.

## Configuration

Set both values in the API's server-side environment to enable authenticated routes:

```dotenv
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-public-anon-or-publishable-key
```

The API uses the project's public anon/publishable key only to call Supabase Auth's user-verification endpoint. Do not put a service-role/secret key in `SUPABASE_ANON_KEY`. Keep the access token in the caller's `Authorization` header; do not log it. Local HTTP is accepted only for localhost development. Configuration is optional for process health checks, but protected requests return HTTP 503 until both values are present.

For the initial DSK platform-owner claim only, generate a separate random bootstrap secret (for example, `openssl rand -hex 32`) and set `PLATFORM_OWNER_BOOTSTRAP_SECRET` in the API environment. It must be 32–256 characters. Never use an account password as this secret, and do not send it through chat or commit it. Remove it from the environment and restart the API immediately after the owner claim succeeds.

The console or another client handles sign-in with Supabase and sends the resulting access token to DSK:

```http
GET /v1/auth/me
Authorization: Bearer <supabase-access-token>
```

The API calls `auth.getUser(accessToken)` against the configured Supabase Auth service. It does not trust an unverified JWT payload or accept a provider user ID supplied separately by the caller. Invalid/expired tokens return HTTP 401; Supabase Auth outages return HTTP 503.

## DSK identity mapping

After Supabase verifies the token, the API validates the provider subject and enters a PostgreSQL transaction:

1. Finds the `dsk_user_identities` row for `(provider = 'supabase', provider_subject)`. Existing users are checked under a shared lock on their DSK status row; mutable email metadata is updated only when it changes.
2. If no mapping exists, acquires a transaction-scoped advisory lock keyed by that provider subject and rechecks. This serializes concurrent first use without requiring the API database role to delete user rows.
3. Creates one DSK-owned UUID in `dsk_users` and links it to the verified subject in `dsk_user_identities`.

The external subject is never used as the DSK primary key. Email is optional, mutable metadata and not an identity key. No user, owner, organization or project is pre-created. A DSK account is created lazily only after a valid Supabase identity reaches a protected DSK endpoint. Suspended DSK accounts are rejected even if their Supabase token is valid.

## Initial platform owner

The first DSK owner is not created by a seed or by a hard-coded email address. After creating/inviting a Supabase Auth user and completing email verification, sign in and make the claim once:

```http
POST /v1/platform/bootstrap/owner
Authorization: Bearer <supabase-access-token>
X-DSK-Owner-Bootstrap-Token: <temporary-random-secret>
```

The API maps the verified identity to its DSK UUID, then atomically assigns the `owner` role only if no owner exists. The database also enforces at most one owner. A repeated claim returns HTTP 409. `GET /v1/platform/me` shows the caller's DSK platform role; this role is stored by DSK, not in Supabase Auth.

Remove `PLATFORM_OWNER_BOOTSTRAP_SECRET` from the API environment and restart after a successful claim. The bootstrap endpoint then fails closed; the owner can still authenticate normally. Do not put the bootstrap secret or an account password in source code, request logs or chat. This bootstrap grants the first platform owner only.

## Organization and project metadata

These routes also require a valid Supabase bearer token:

- `POST /v1/organizations` creates an organization and makes the caller its initial `owner`; send a validated `name` and globally unique `slug`.
- `GET /v1/organizations` lists only organizations where the caller is a member, including their organization role.
- `POST /v1/organizations/{organizationId}/projects` creates a project for an organization owner or admin. The creator receives project `admin` membership.
- `GET /v1/organizations/{organizationId}/projects` lets owners/admins list all organization projects; other members only see projects to which they have an explicit project-membership grant.

Project creation records metadata with status `pending`. When the optional PostgreSQL data-plane configuration is enabled, an organization owner/admin or project admin can provision its database. `POST /v1/organizations/{organizationId}/projects/{projectId}/database` returns a project-specific connection string once; `POST /v1/organizations/{organizationId}/projects/{projectId}/database/credentials/rotate` rotates the password and returns a replacement. Both responses use `Cache-Control: no-store`. The password is not stored in the control plane; securely retain the initial response, or rotate credentials if it is lost. Rotation invalidates the old password for new connections, but this non-superuser provisioner does not terminate already-open PostgreSQL sessions. Provisioning and rotation are unavailable (HTTP 503) until both data-plane environment variables are set. There are no HTTP endpoints yet for inviting or managing additional organization/project members.

### Optional PostgreSQL project provisioning

The API can be configured to connect to a PostgreSQL maintenance database for project provisioning:

```dotenv
DATA_PLANE_ADMIN_DATABASE_URL=postgresql://dsk_provisioner:...@db-host:5432/postgres?sslmode=verify-full
DATA_PLANE_CLUSTER_ID=production-eu
```

Configure both values together. The maintenance database must be distinct from `DATABASE_URL`; a remote production endpoint requires `sslmode=verify-full`. `DATA_PLANE_CLUSTER_ID` is a stable operator-assigned identifier, not a cloud provider selection. The provisioning login needs `CREATEDB` and `CREATEROLE`, but must not be a superuser. Use a dedicated, secret-managed account and preferably a dedicated data-plane PostgreSQL cluster; do not reuse the control-plane runtime account. New project databases revoke `CONNECT`/`TEMPORARY` from `PUBLIC`, but PostgreSQL's default `PUBLIC CONNECT` on pre-existing databases is not changed automatically.

For the local Compose server only, create the example provisioning role manually before uncommenting the local `.env` settings:

```bash
docker compose exec postgres psql -U dsk_platform -d postgres \\
  -c "CREATE ROLE dsk_provisioner LOGIN PASSWORD 'local-only' CREATEDB CREATEROLE;"
```

The server deterministically names each project database and login role from its DSK project UUID, serializes concurrent operations with a PostgreSQL advisory lock, and configures a restricted runtime role. Provisioning failure moves the project to `failed` so an administrator can retry. The provider-neutral host URL is only an operator-configured PostgreSQL target: the application does not provision cloud infrastructure, configure networking, create customer schemas, or expose SQL over HTTP. No paid production provider is approved under the current zero-cloud-spend requirement; AWS RDS is not guaranteed to remain free. The PostgreSQL 17 CI integration test for the current provisioning path passes, including one activation-failure recovery case; further failure scenarios and production security/operations review remain before deployment. See [production readiness](PRODUCTION-READINESS.md).

The schema must be deployed before using these routes; application startup never runs migrations:

```bash
pnpm db:migrate
pnpm --filter @dsk-platform/api build
pnpm db:verify-auth
```

The verification script uses a disposable/migrated PostgreSQL database and removes its test records. CI runs identity, bootstrap and project-authorization checks against PostgreSQL 17.

## Scope and limitations

This milestone provides token validation, stable identity mapping, `GET /v1/auth/me`, initial platform-owner bootstrap, authenticated organization/project metadata routes, and administrator-authorized database provisioning/credential rotation when an operator-configured PostgreSQL target is available. It does not add sign-up/sign-in UI, issue DSK tokens, link accounts across providers, invite or manage additional members, provision hosting infrastructure, or offer a customer SQL/API gateway. Authentication is not authorization: every future data-plane operation must enforce organization and project permissions. Health checks remain public. The PostgreSQL integration workflow passes for the covered scenarios, but keep the service private until production hosting, security and operations reviews are complete.
