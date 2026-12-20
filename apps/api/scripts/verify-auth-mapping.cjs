const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const path = require("node:path");
const { Pool } = require("pg");

require("dotenv").config({
  path: path.resolve(__dirname, "../../../.env.migrations"),
});

const connectionString =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "Set MIGRATION_DATABASE_URL or DATABASE_URL to a disposable PostgreSQL database",
  );
}

const { AuthService } = require("../dist/auth/auth.service.js");
const { NativeAuthService } = require("../dist/auth/native-auth.service.js");
const { PasswordHasher } = require("../dist/auth/password-hasher.js");
const {
  hashDskToken,
  hashRateLimitSubject,
} = require("../dist/auth/auth-token.js");
const { DatabaseService } = require("../dist/database/database.service.js");
const {
  PlatformAdminService,
} = require("../dist/platform-admin/platform-admin.service.js");
const {
  OrganizationService,
} = require("../dist/organizations/organization.service.js");

async function main() {
  const pool = new Pool({ connectionString });
  const database = new DatabaseService(pool);
  const subject = randomUUID();
  const noEmailSubject = randomUUID();
  const firstEmail = `auth-smoke-${subject}@example.test`;
  const updatedEmail = `updated-${subject}@example.test`;
  const verifiedAt = new Date().toISOString();
  const updatedVerifiedAt = new Date(Date.now() + 1_000).toISOString();
  const ownerBootstrapSecret = randomBytes(32).toString("base64url");
  const nativeEmail = `native-${randomUUID()}@example.test`;
  const linkedNativeSupabaseSubject = randomUUID();
  const nativeLinkedToken = "native-linked-token";
  const rateLimitSubjects = new Set([nativeEmail, firstEmail]);
  let nativeRecoveryToken;
  let organizationId;
  let foreignOrganizationId;
  const profiles = new Map([
    [
      "first-token",
      {
        id: subject,
        email: firstEmail,
        email_confirmed_at: verifiedAt,
      },
    ],
    [
      "concurrent-token",
      {
        id: subject,
        email: firstEmail,
        email_confirmed_at: verifiedAt,
      },
    ],
    [
      "updated-token",
      {
        id: subject,
        email: updatedEmail,
        email_confirmed_at: updatedVerifiedAt,
      },
    ],
    [
      "no-email-token",
      {
        id: noEmailSubject,
        email: null,
        email_confirmed_at: null,
      },
    ],
    [
      nativeLinkedToken,
      {
        id: linkedNativeSupabaseSubject,
        email: nativeEmail,
        email_confirmed_at: verifiedAt,
      },
    ],
  ]);
  const supabaseAuth = {
    isConfigured: true,
    getAuthenticatedUser: async (accessToken) => {
      const profile = profiles.get(accessToken);
      if (!profile) throw new Error("Unexpected test access token");
      return profile;
    },
  };
  const auth = new AuthService(supabaseAuth, database);
  const sentEmailActions = { verification: [], recovery: [] };
  const accountMailer = {
    isConfigured: true,
    sendEmailVerification: async (email, token) =>
      sentEmailActions.verification.push({ email, token }),
    sendPasswordRecovery: async (email, token) =>
      sentEmailActions.recovery.push({ email, token }),
  };
  const passwords = new PasswordHasher();
  const nativeAuth = new NativeAuthService(database, passwords, accountMailer);
  const authWithNative = new AuthService(supabaseAuth, database, nativeAuth);
  const nativeOnlyAuth = new AuthService(
    {
      isConfigured: false,
      getAuthenticatedUser: async () => null,
    },
    database,
    nativeAuth,
  );

  try {
    const [first, concurrent] = await Promise.all([
      auth.authenticateAccessToken("first-token"),
      auth.authenticateAccessToken("concurrent-token"),
    ]);
    assert.equal(first.id, concurrent.id);
    assert.notEqual(first.id, subject);
    assert.match(first.id, /^[0-9a-f-]{36}$/i);

    const linkedRows = await pool.query(
      `SELECT u.id::text AS id, u.status, i.email, i.email_verified_at
       FROM public.dsk_user_identities AS i
       JOIN public.dsk_users AS u ON u.id = i.user_id
       WHERE i.provider = 'supabase' AND i.provider_subject = $1`,
      [subject],
    );
    assert.equal(linkedRows.rowCount, 1, "one stable DSK identity must exist");
    assert.equal(linkedRows.rows[0].id, first.id);
    assert.equal(linkedRows.rows[0].status, "active");
    assert.equal(linkedRows.rows[0].email, firstEmail);

    const updated = await auth.authenticateAccessToken("updated-token");
    assert.equal(
      updated.id,
      first.id,
      "a provider email change must not change the DSK id",
    );
    const updatedRow = await pool.query(
      `SELECT email, email_verified_at
       FROM public.dsk_user_identities
       WHERE provider = 'supabase' AND provider_subject = $1`,
      [subject],
    );
    assert.equal(updatedRow.rows[0].email, updatedEmail);
    assert.equal(
      updatedRow.rows[0].email_verified_at.toISOString(),
      updatedVerifiedAt,
    );

    const noEmail = await auth.authenticateAccessToken("no-email-token");
    assert.notEqual(noEmail.id, noEmailSubject);
    assert.equal(noEmail.email, null);
    assert.equal(noEmail.emailVerifiedAt, null);

    const platformAdmins = new PlatformAdminService(
      {
        get: (key) =>
          key === "PLATFORM_OWNER_BOOTSTRAP_SECRET"
            ? ownerBootstrapSecret
            : undefined,
      },
      database,
    );
    const bootstrapResults = await Promise.allSettled([
      platformAdmins.claimInitialOwner(first, ownerBootstrapSecret),
      platformAdmins.claimInitialOwner(concurrent, ownerBootstrapSecret),
    ]);
    const ownerClaims = bootstrapResults.filter(
      (result) => result.status === "fulfilled",
    );
    const rejectedClaims = bootstrapResults.filter(
      (result) => result.status === "rejected",
    );
    assert.equal(
      ownerClaims.length,
      1,
      "only one concurrent owner claim may win",
    );
    assert.equal(rejectedClaims.length, 1);
    assert.equal(rejectedClaims[0].reason.getStatus(), 409);
    assert.equal(await platformAdmins.getRole(first.id), "owner");
    assert.equal(await platformAdmins.getRole(noEmail.id), null);
    await assert.rejects(
      platformAdmins.claimInitialOwner(noEmail, ownerBootstrapSecret),
      (error) => error.getStatus() === 403,
    );

    const organizations = new OrganizationService(database);
    const organization = await organizations.createOrganization(first.id, {
      name: "Smoke test organization",
      slug: `smoke-${randomUUID().replaceAll("-", "").slice(0, 16)}`,
    });
    organizationId = organization.id;
    assert.equal(organization.role, "owner");
    assert.equal(
      (await organizations.listOrganizations(first.id)).some(
        ({ id }) => id === organizationId,
      ),
      true,
    );

    const project = await organizations.createProject(
      first.id,
      organizationId,
      {
        name: "Smoke test project",
        slug: `project-${randomUUID().replaceAll("-", "").slice(0, 12)}`,
      },
    );
    assert.equal(project.status, "pending");
    assert.equal(
      (await organizations.listProjects(first.id, organizationId)).some(
        ({ id }) => id === project.id,
      ),
      true,
    );

    await pool.query(
      `INSERT INTO public.dsk_organization_members
         (organization_id, user_id, role)
       VALUES ($1, $2, 'member')`,
      [organizationId, noEmail.id],
    );
    assert.deepEqual(
      await organizations.listProjects(noEmail.id, organizationId),
      [],
      "organization members without a project grant must not see project metadata",
    );
    await assert.rejects(
      organizations.createProject(noEmail.id, organizationId, {
        name: "Unauthorized project",
        slug: "unauthorized-project",
      }),
      (error) => error.getStatus() === 403,
    );
    await assert.rejects(
      organizations.listProjects(randomUUID(), organizationId),
      (error) => error.getStatus() === 404,
    );

    const registrationPassword = "initial registration password 42!";
    const nativePassword = "native test password 42!";
    const changedPassword = "new native test password 84!";
    const unregisteredEmail = `unknown-${randomUUID()}@example.test`;
    rateLimitSubjects.add(updatedEmail);
    rateLimitSubjects.add(unregisteredEmail);

    await nativeAuth.register(nativeEmail, registrationPassword);
    const verification = sentEmailActions.verification.find(
      ({ email }) => email === nativeEmail,
    );
    assert.ok(
      verification,
      "registration must deliver an email-verification token",
    );
    assert.match(verification.token, /^dsk_vf_[A-Za-z0-9_-]{43}$/);
    rateLimitSubjects.add(verification.token);
    const nativeCredential = await pool.query(
      `SELECT c.password_hash, i.status, i.email_verified_at
       FROM public.dsk_user_identities AS i
       JOIN public.dsk_user_password_credentials AS c ON c.user_id = i.user_id
       WHERE i.provider = 'native' AND i.provider_subject = $1`,
      [nativeEmail],
    );
    assert.equal(nativeCredential.rowCount, 1);
    assert.equal(nativeCredential.rows[0].status, "active");
    assert.equal(nativeCredential.rows[0].email_verified_at, null);
    assert.notEqual(
      nativeCredential.rows[0].password_hash,
      registrationPassword,
    );
    assert.match(
      nativeCredential.rows[0].password_hash,
      /^scrypt\$32768\$8\$1\$/,
    );
    assert.equal(
      await passwords.verify(
        registrationPassword,
        nativeCredential.rows[0].password_hash,
      ),
      true,
    );
    await assert.rejects(
      nativeAuth.login(nativeEmail, registrationPassword),
      (error) => error.getStatus() === 401,
    );
    await nativeAuth.verifyEmail(verification.token, nativePassword);
    const verifiedCredential = await pool.query(
      `SELECT c.password_hash, i.email_verified_at
       FROM public.dsk_user_identities AS i
       JOIN public.dsk_user_password_credentials AS c ON c.user_id = i.user_id
       WHERE i.provider = 'native' AND i.provider_subject = $1`,
      [nativeEmail],
    );
    assert.ok(verifiedCredential.rows[0].email_verified_at);
    assert.equal(
      await passwords.verify(
        nativePassword,
        verifiedCredential.rows[0].password_hash,
      ),
      true,
      "the email owner must confirm the final native password",
    );
    await assert.rejects(
      nativeAuth.login(nativeEmail, registrationPassword),
      (error) => error.getStatus() === 401,
      "the unverified registration password must not remain active",
    );
    await assert.rejects(
      nativeAuth.verifyEmail(verification.token, nativePassword),
      (error) => error.getStatus() === 400,
    );

    const initialSession = await nativeAuth.login(nativeEmail, nativePassword);
    assert.match(initialSession.accessToken, /^dsk_at_[A-Za-z0-9_-]{43}$/);
    assert.match(initialSession.refreshToken, /^dsk_rt_[A-Za-z0-9_-]{43}$/);
    const firstNativePrincipal = await nativeOnlyAuth.authenticateAccessToken(
      initialSession.accessToken,
    );
    assert.equal(firstNativePrincipal.authProvider, "native");
    assert.equal(firstNativePrincipal.email, nativeEmail);
    const foreignOrganization = await organizations.createOrganization(
      firstNativePrincipal.id,
      {
        name: "Native account organization",
        slug: `native-${randomUUID().replaceAll("-", "").slice(0, 16)}`,
      },
    );
    foreignOrganizationId = foreignOrganization.id;
    await assert.rejects(
      organizations.listProjects(firstNativePrincipal.id, organizationId),
      (error) => error.getStatus() === 404,
      "a user cannot inspect projects in an organization they do not belong to",
    );
    await assert.rejects(
      organizations.listProjects(first.id, foreignOrganizationId),
      (error) => error.getStatus() === 404,
      "organization access must be denied in both directions",
    );
    await assert.rejects(
      organizations.createProject(first.id, foreignOrganizationId, {
        name: "Cross-organization project",
        slug: "cross-organization-project",
      }),
      (error) => error.getStatus() === 404,
      "a user cannot create a project in an organization they do not belong to",
    );
    assert.equal(
      await pool
        .query(
          `SELECT access_token_hash = $2 AS token_is_hashed
           FROM public.dsk_sessions WHERE id = $1`,
          [
            firstNativePrincipal.sessionId,
            hashDskToken(initialSession.accessToken),
          ],
        )
        .then(({ rows }) => rows[0]?.token_is_hashed),
      true,
      "only the token hash must be stored",
    );
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken("a-supabase-token-while-disabled"),
      (error) => error.getStatus() === 503,
    );

    const rotatedSession = await nativeAuth.refresh(
      initialSession.refreshToken,
    );
    assert.notEqual(rotatedSession.accessToken, initialSession.accessToken);
    assert.notEqual(rotatedSession.refreshToken, initialSession.refreshToken);
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken(initialSession.accessToken),
      (error) => error.getStatus() === 401,
    );
    assert.equal(
      (await nativeOnlyAuth.authenticateAccessToken(rotatedSession.accessToken))
        .id,
      firstNativePrincipal.id,
    );
    await assert.rejects(
      nativeAuth.refresh(initialSession.refreshToken),
      (error) => error.getStatus() === 401,
    );
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken(rotatedSession.accessToken),
      (error) => error.getStatus() === 401,
      "refresh-token replay must revoke the session",
    );

    const expiredAccessSession = await nativeAuth.login(
      nativeEmail,
      nativePassword,
    );
    const expiredAccessPrincipal = await nativeOnlyAuth.authenticateAccessToken(
      expiredAccessSession.accessToken,
    );
    await pool.query(
      `UPDATE public.dsk_sessions
       SET created_at = now() - interval '1 hour',
           access_expires_at = now() - interval '1 second'
       WHERE id = $1`,
      [expiredAccessPrincipal.sessionId],
    );
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken(expiredAccessSession.accessToken),
      (error) => error.getStatus() === 401,
      "expired access tokens must not authenticate",
    );
    const refreshedAfterAccessExpiry = await nativeAuth.refresh(
      expiredAccessSession.refreshToken,
    );
    assert.equal(
      (
        await nativeOnlyAuth.authenticateAccessToken(
          refreshedAfterAccessExpiry.accessToken,
        )
      ).id,
      firstNativePrincipal.id,
      "an unexpired refresh token may renew an expired access token",
    );
    await nativeAuth.logout(expiredAccessPrincipal.sessionId);

    const expiredRefreshSession = await nativeAuth.login(
      nativeEmail,
      nativePassword,
    );
    const expiredRefreshPrincipal =
      await nativeOnlyAuth.authenticateAccessToken(
        expiredRefreshSession.accessToken,
      );
    await pool.query(
      `UPDATE public.dsk_sessions
       SET created_at = now() - interval '31 days',
           access_expires_at = now() - interval '30 days',
           refresh_expires_at = now() - interval '1 day'
       WHERE id = $1`,
      [expiredRefreshPrincipal.sessionId],
    );
    await pool.query(
      `UPDATE public.dsk_session_refresh_tokens
       SET expires_at = now() - interval '1 day'
       WHERE token_hash = $1`,
      [hashDskToken(expiredRefreshSession.refreshToken)],
    );
    await assert.rejects(
      nativeAuth.refresh(expiredRefreshSession.refreshToken),
      (error) => error.getStatus() === 401,
      "expired refresh tokens must be rejected",
    );
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken(expiredRefreshSession.accessToken),
      (error) => error.getStatus() === 401,
    );

    const logoutSession = await nativeAuth.login(nativeEmail, nativePassword);
    const logoutPrincipal = await nativeOnlyAuth.authenticateAccessToken(
      logoutSession.accessToken,
    );
    await nativeAuth.logout(logoutPrincipal.sessionId);
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken(logoutSession.accessToken),
      (error) => error.getStatus() === 401,
    );

    const [allSessionOne, allSessionTwo] = await Promise.all([
      nativeAuth.login(nativeEmail, nativePassword),
      nativeAuth.login(nativeEmail, nativePassword),
    ]);
    await nativeAuth.logoutAll(firstNativePrincipal.id);
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken(allSessionOne.accessToken),
      (error) => error.getStatus() === 401,
    );
    await assert.rejects(
      nativeOnlyAuth.authenticateAccessToken(allSessionTwo.accessToken),
      (error) => error.getStatus() === 401,
    );

    await nativeAuth.requestPasswordRecovery(nativeEmail);
    const recovery = sentEmailActions.recovery.find(
      ({ email }) => email === nativeEmail,
    );
    assert.ok(recovery, "eligible recovery must deliver an action token");
    nativeRecoveryToken = recovery.token;
    rateLimitSubjects.add(nativeRecoveryToken);
    assert.match(nativeRecoveryToken, /^dsk_pw_[A-Za-z0-9_-]{43}$/);
    await nativeAuth.resetPassword(nativeRecoveryToken, changedPassword);
    await assert.rejects(
      nativeAuth.resetPassword(nativeRecoveryToken, nativePassword),
      (error) => error.getStatus() === 400,
      "password-recovery tokens must be one-time use",
    );
    await assert.rejects(
      nativeAuth.login(nativeEmail, nativePassword),
      (error) => error.getStatus() === 401,
    );
    const recoveredSession = await nativeAuth.login(
      nativeEmail,
      changedPassword,
    );
    assert.equal(
      (
        await nativeOnlyAuth.authenticateAccessToken(
          recoveredSession.accessToken,
        )
      ).id,
      firstNativePrincipal.id,
    );
    const recoveryResponse =
      await nativeAuth.requestPasswordRecovery(unregisteredEmail);
    assert.equal(
      recoveryResponse.message,
      "If the account is eligible, instructions will be sent to that address.",
    );
    assert.equal(
      sentEmailActions.recovery.some(
        ({ email }) => email === unregisteredEmail,
      ),
      false,
      "account recovery must not reveal whether an address exists",
    );

    const linkedSupabase = await authWithNative.linkSupabaseIdentity(
      firstNativePrincipal.id,
      nativeLinkedToken,
    );
    assert.equal(linkedSupabase.provider, "supabase");
    await assert.rejects(
      authWithNative.linkSupabaseIdentity(
        firstNativePrincipal.id,
        "first-token",
      ),
      (error) => error.getStatus() === 409,
      "an external identity already owned by another account cannot be linked",
    );
    const linkedIdentities = await nativeAuth.listIdentities(
      firstNativePrincipal.id,
    );
    assert.deepEqual(linkedIdentities.map(({ provider }) => provider).sort(), [
      "native",
      "supabase",
    ]);
    const nativeIdentity = linkedIdentities.find(
      ({ provider }) => provider === "native",
    );
    assert.ok(nativeIdentity);
    await nativeAuth.unlinkIdentity(firstNativePrincipal.id, nativeIdentity.id);
    await assert.rejects(
      nativeAuth.login(nativeEmail, changedPassword),
      (error) => error.getStatus() === 401,
      "unlinking the native identity must remove its password credential",
    );
    for (let attempt = 0; attempt < 9; attempt += 1) {
      await assert.rejects(
        nativeAuth.login(nativeEmail, changedPassword),
        (error) => error.getStatus() === 401,
      );
    }
    await assert.rejects(
      nativeAuth.login(nativeEmail, changedPassword),
      (error) => error.getStatus() === 429,
      "failed logins must be rate-limited per normalized email",
    );
    assert.equal(
      (await authWithNative.authenticateAccessToken(nativeLinkedToken)).id,
      firstNativePrincipal.id,
      "the remaining linked provider identity must continue to authenticate",
    );
    const remainingIdentity = (
      await nativeAuth.listIdentities(firstNativePrincipal.id)
    )[0];
    assert.ok(remainingIdentity);
    await assert.rejects(
      nativeAuth.unlinkIdentity(firstNativePrincipal.id, remainingIdentity.id),
      (error) => error.getStatus() === 409,
      "an account cannot unlink its final usable identity",
    );

    const linkedNativePassword = "legacy account native password 84!";
    const competingNativePassword = "competing native password 84!";
    const concurrentLinks = await Promise.allSettled(
      [linkedNativePassword, competingNativePassword].map((password) =>
        nativeAuth.linkNativeIdentity(
          first.id,
          updatedEmail,
          password,
          updated.email,
          updated.emailVerifiedAt,
        ),
      ),
    );
    assert.equal(
      concurrentLinks.filter((result) => result.status === "fulfilled").length,
      1,
      "concurrent native links must create only one credential",
    );
    const linkConflict = concurrentLinks.find(
      (result) => result.status === "rejected",
    );
    assert.equal(linkConflict?.status, "rejected");
    assert.equal(linkConflict.reason.getStatus(), 409);
    const legacyNativeIdentity = concurrentLinks.find(
      (result) => result.status === "fulfilled",
    ).value;
    const winningNativePassword =
      concurrentLinks[0].status === "fulfilled"
        ? linkedNativePassword
        : competingNativePassword;
    const losingNativePassword =
      concurrentLinks[0].status === "rejected"
        ? linkedNativePassword
        : competingNativePassword;
    await assert.rejects(
      nativeAuth.login(updatedEmail, losingNativePassword),
      (error) => error.getStatus() === 401,
      "the losing concurrent link must not replace the winning credential",
    );
    const legacyNativeSession = await nativeAuth.login(
      updatedEmail,
      winningNativePassword,
    );
    assert.equal(
      legacyNativeSession.user.id,
      first.id,
      "linking a native password must preserve the existing DSK UUID",
    );
    const legacyIdentities = await nativeAuth.listIdentities(first.id);
    const legacySupabaseIdentity = legacyIdentities.find(
      ({ provider }) => provider === "supabase",
    );
    assert.ok(legacySupabaseIdentity);
    const concurrentUnlinks = await Promise.allSettled([
      nativeAuth.unlinkIdentity(first.id, legacyNativeIdentity.id),
      nativeAuth.unlinkIdentity(first.id, legacySupabaseIdentity.id),
    ]);
    assert.equal(
      concurrentUnlinks.filter((result) => result.status === "fulfilled")
        .length,
      1,
      "concurrent identity unlinks must leave exactly one winner",
    );
    const unlinkConflict = concurrentUnlinks.find(
      (result) => result.status === "rejected",
    );
    assert.equal(unlinkConflict?.status, "rejected");
    assert.equal(unlinkConflict.reason.getStatus(), 409);

    let remainingLegacyIdentities = await nativeAuth.listIdentities(first.id);
    assert.equal(
      remainingLegacyIdentities.length,
      1,
      "concurrent unlinking must not remove the account's final identity",
    );
    if (remainingLegacyIdentities[0].provider !== "supabase") {
      await authWithNative.linkSupabaseIdentity(first.id, "updated-token");
      remainingLegacyIdentities = await nativeAuth.listIdentities(first.id);
    }
    const remainingNativeIdentity = remainingLegacyIdentities.find(
      ({ provider }) => provider === "native",
    );
    if (remainingNativeIdentity) {
      await nativeAuth.unlinkIdentity(first.id, remainingNativeIdentity.id);
    }
    for (const password of [linkedNativePassword, competingNativePassword]) {
      await assert.rejects(
        nativeAuth.login(updatedEmail, password),
        (error) => error.getStatus() === 401,
        "unlinked or losing native passwords must not authenticate",
      );
    }
    assert.equal(
      (await authWithNative.authenticateAccessToken("updated-token")).id,
      first.id,
      "unlinking the native credential must preserve the existing Supabase identity",
    );

    console.log(
      "Native registration, password hashing, verification, login, refresh rotation/replay, logout, recovery, identity linking, and cross-organization authorization checks passed.",
    );
  } finally {
    for (const disposableOrganizationId of [
      organizationId,
      foreignOrganizationId,
    ]) {
      if (disposableOrganizationId) {
        await pool
          .query("DELETE FROM public.dsk_organizations WHERE id = $1", [
            disposableOrganizationId,
          ])
          .catch(() => undefined);
      }
    }
    const testSupabaseSubjects = [
      subject,
      noEmailSubject,
      linkedNativeSupabaseSubject,
    ];
    const testNativeSubjects = [nativeEmail, updatedEmail];
    await pool
      .query(
        `DELETE FROM public.dsk_platform_members
         WHERE user_id IN (
           SELECT user_id FROM public.dsk_user_identities
           WHERE (provider = 'supabase' AND provider_subject = ANY($1::text[]))
              OR (provider = 'native' AND provider_subject = ANY($2::text[]))
         )
            OR granted_by_user_id IN (
           SELECT user_id FROM public.dsk_user_identities
           WHERE (provider = 'supabase' AND provider_subject = ANY($1::text[]))
              OR (provider = 'native' AND provider_subject = ANY($2::text[]))
         )`,
        [testSupabaseSubjects, testNativeSubjects],
      )
      .catch(() => undefined);
    await pool
      .query(
        `DELETE FROM public.dsk_users AS u
         WHERE EXISTS (
           SELECT 1 FROM public.dsk_user_identities AS i
           WHERE i.user_id = u.id
             AND ((i.provider = 'supabase' AND i.provider_subject = ANY($1::text[]))
               OR (i.provider = 'native' AND i.provider_subject = ANY($2::text[])))
         )`,
        [testSupabaseSubjects, testNativeSubjects],
      )
      .catch(() => undefined);
    for (const subjectHash of rateLimitSubjects) {
      await pool
        .query(
          "DELETE FROM public.dsk_auth_rate_limits WHERE subject_hash = $1",
          [hashRateLimitSubject(subjectHash)],
        )
        .catch(() => undefined);
    }
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
