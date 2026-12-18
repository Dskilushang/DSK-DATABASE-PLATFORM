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
  let organizationId;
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

    console.log(
      "Identity, owner-bootstrap, organization and project authorization checks passed.",
    );
  } finally {
    if (organizationId) {
      await pool
        .query("DELETE FROM public.dsk_organizations WHERE id = $1", [
          organizationId,
        ])
        .catch(() => undefined);
    }
    await pool
      .query(
        `DELETE FROM public.dsk_platform_members
         WHERE user_id IN (
           SELECT user_id FROM public.dsk_user_identities
           WHERE provider = 'supabase' AND provider_subject = ANY($1::text[])
         )
            OR granted_by_user_id IN (
           SELECT user_id FROM public.dsk_user_identities
           WHERE provider = 'supabase' AND provider_subject = ANY($1::text[])
         )`,
        [[subject, noEmailSubject]],
      )
      .catch(() => undefined);
    await pool
      .query(
        `DELETE FROM public.dsk_users AS u
         USING public.dsk_user_identities AS i
         WHERE i.user_id = u.id
           AND i.provider = 'supabase'
           AND i.provider_subject = ANY($1::text[])`,
        [[subject, noEmailSubject]],
      )
      .catch(() => undefined);
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
