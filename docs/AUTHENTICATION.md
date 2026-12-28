# DSK authentication and identity

DSK owns the primary account, password, session and authorization records in PostgreSQL. Native DSK authentication works without a Supabase project or network access to Supabase. Supabase Auth remains an optional external identity adapter for users who already rely on it; it is not the source of DSK organization, project or platform permissions.

## Configuration

The API always requires `DATABASE_URL`. Native registration, email verification and account recovery deliver one-time tokens through Sendliberty's transactional email API. Connect the sender Gmail account and create an API key in the Sendliberty dashboard, then configure these server-side values:

```dotenv
SL_API_KEY=sl_replace_with_server_side_secret
SL_FROM=DSK Platform <sender@gmail.com>
```

The API sends `POST https://sendliberty.com/api/send` with a Bearer API key and both HTML and plain-text message bodies. No SMTP host, SMTP password or DNS setup is required. Both settings are optional in local development, but native registration/resend/recovery returns HTTP 503 when delivery is not configured. Both are required when `NODE_ENV=production`. Never commit or expose `SL_API_KEY` in browser code. Health checks and existing native login do not depend on email delivery.

To keep Supabase Auth as an optional sign-in adapter, set both of these values server-side:

```dotenv
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-public-anon-or-publishable-key
```

The API calls Supabase Auth's `getUser(accessToken)` using the public anon/publishable key; it never accepts an unverified JWT payload or a caller-supplied provider ID. Never use a service-role/secret key in `SUPABASE_ANON_KEY`. If Supabase configuration is absent, native DSK bearer tokens continue to work; attempts to authenticate a non-DSK token return HTTP 503. Invalid/expired tokens return HTTP 401, and an unavailable configured Supabase provider returns HTTP 503.

For the first DSK platform-owner claim only, configure a separate 32–256 character random `PLATFORM_OWNER_BOOTSTRAP_SECRET`. Never use an account password for this value. Remove the variable and restart the API after the one-time claim succeeds.

## Native authentication endpoints

All paths are under `/v1`; JSON request bodies are validated and unknown fields are rejected.

| Method and path                        | Purpose                                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `POST /auth/register`                  | Create a native identity and send email verification; returns a generic HTTP 202 response.   |
| `POST /auth/email/verify`              | Consume a one-time `dsk_vf_…` token, verify the address and confirm the password.            |
| `POST /auth/email/verification/resend` | Send a new verification token when eligible; generic HTTP 202 response.                      |
| `POST /auth/login`                     | Verify a password and issue a DSK session. Only active, email-verified accounts can sign in. |
| `POST /auth/refresh`                   | Rotate a refresh token and replace the session's access token.                               |
| `POST /auth/logout`                    | Revoke the current native DSK session.                                                       |
| `POST /auth/logout-all`                | Revoke all native DSK sessions for the account.                                              |
| `POST /auth/password-recovery`         | Request a one-time recovery token; response does not disclose whether an account exists.     |
| `POST /auth/password-recovery/confirm` | Consume a recovery token, change the password and revoke native DSK sessions.                |
| `GET /auth/me`                         | Return the authenticated DSK principal.                                                      |
| `GET /auth/identities`                 | List the account's active linked identities.                                                 |
| `POST /auth/identities/native`         | Link a native password to the authenticated account, requiring a matching verified email.    |
| `POST /auth/identities/supabase`       | Link an externally verified Supabase identity to the authenticated account.                  |
| `DELETE /auth/identities/{identityId}` | Revoke an identity if at least one usable sign-in identity remains.                          |

Passwords must be 12–128 characters and no more than 1,024 UTF-8 bytes. They are hashed with Node.js `scrypt` (`N=32768`, `r=8`, `p=1`, random 16-byte salt, 32-byte derived key) and verified with a timing-safe comparison. Passwords are never stored or logged in plaintext. The registration password is not trusted as final until the email owner consumes the verification token and explicitly confirms a password in the verification request; this prevents an unverified pre-registration from permanently reserving a victim's password. The verification confirmation hash replaces the pending hash atomically with marking the email verified.

DSK issues opaque, 256-bit random bearer tokens: `dsk_at_…` access tokens (15 minutes), `dsk_rt_…` rotating refresh tokens (up to 30 days), and one-time email-verification/recovery tokens (30 minutes). PostgreSQL stores SHA-256 token hashes, never the raw bearer or action tokens. Refresh-token reuse revokes the affected session. Password reset and identity unlinking revoke affected DSK sessions. Responses containing session material are marked `Cache-Control: no-store`.

Login failures are rate-limited per normalized email (10 failed attempts per 15-minute window). Verification/recovery requests are rate-limited per normalized email (3 per hour); password-reset token use is also rate-limited. Responses for unknown and known email addresses are deliberately generic. These application-level limits are not a substitute for network/IP-level abuse protection, edge throttling or operational monitoring.

## Identity mapping and account linking

`dsk_users.id` is the stable DSK-owned UUID. `dsk_user_identities` maps a user to a provider-specific subject. A native identity uses the normalized email as its subject; a Supabase identity uses the verified provider UUID. Email is mutable metadata, never an automatic identity key. A matching email by itself does not merge or link accounts.

A verified Supabase account can link a native password only by making an authenticated request for the same verified email. A native account can link a Supabase identity only by presenting a separately verified Supabase access token while authenticated to the DSK account. An identity already owned by another DSK account returns HTTP 409; DSK does not automatically merge the two users or transfer organization ownership. Link and unlink operations lock the DSK account before its identities, serializing concurrent changes; an unlink that would leave no usable sign-in method is rejected with HTTP 409. Unlinking invalidates outstanding action tokens for that identity and revokes the account's DSK sessions. It does not revoke the user's remote Supabase session; sign out from that provider separately.

Native registration does not claim an existing Supabase-only account based on email. If users have signed in with Supabase before adding a password, they should authenticate to that DSK account and use `POST /auth/identities/native`, rather than create a separate native account first. There is no account-merge or organization-transfer workflow in this phase.

## Optional Supabase adapter

A Supabase access token can be sent to any DSK-protected route when the adapter is configured:

```http
GET /v1/auth/me
Authorization: Bearer <supabase-access-token>
```

After Supabase verifies it, DSK lazily maps the provider subject to a DSK UUID. Concurrent first use is serialized with a PostgreSQL advisory transaction lock. Suspended DSK accounts and unlinked provider identities are denied. Existing DSK roles and organization/project membership remain keyed to the DSK UUID; using the adapter does not import Supabase roles or authorization claims.

## Authorization and platform owner

The same DSK authentication guard protects organization, project, platform-admin and database-provisioning routes. The services scope reads and writes by the authenticated DSK user and organization/project membership. A user outside an organization receives no project metadata and cannot create or provision a project there.

A platform owner is not seeded and is not selected by hard-coded email. After creating a native DSK account and verifying its email (or using a verified Supabase adapter identity), make the one-time claim:

```http
POST /v1/platform/bootstrap/owner
Authorization: Bearer <dsk-access-token>
X-DSK-Owner-Bootstrap-Token: <temporary-random-secret>
```

The database enforces at most one platform owner. A repeated claim returns HTTP 409. Remove `PLATFORM_OWNER_BOOTSTRAP_SECRET` and restart the API after a successful claim.

## Migration and verification

Migration `1797639934978_native-dsk-authentication.sql` adds identity revocation status, password credentials, DSK sessions, rotating refresh-token records, single-use action tokens and hashed rate-limit state. Its original filename is retained because applied migrations are identified by name; it follows the independent project-resource migration without depending on it. Existing identities default to active; no existing accounts are assigned a native password. Apply migrations only through the explicit migration runner after reviewing the environment. Do not run migration, rollback or integration scripts against a persistent/shared database; the rollback drops the new authentication tables and their contents.

`pnpm test` runs the API unit tests without a database. `pnpm db:verify-auth` is an integration/security smoke script that exercises native registration, password hashing, email verification, login, access-token expiration, refresh-token rotation/replay revocation, logout, recovery, concurrent native linking and identity unlinking, stable DSK UUID preservation, Supabase-disabled native authentication, organization/project authorization and cross-organization denial. It requires the built API and a **disposable** PostgreSQL database with all migrations applied; the script creates unique test users and removes its test records. CI runs it against an ephemeral PostgreSQL 17 service. Migration schema and rollback checks also run in CI.

Do not treat a local unit-test pass or CI smoke test as a production security certification. Before deployment, review SMTP provider configuration, password/session lifecycle, account recovery, rate limiting, secrets management, audit logging, data retention, monitoring and incident response. No production authentication data has been migrated as part of this implementation.
