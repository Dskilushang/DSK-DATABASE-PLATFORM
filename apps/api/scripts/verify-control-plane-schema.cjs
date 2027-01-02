const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { Client } = require("pg");

require("dotenv").config({
  path: path.resolve(__dirname, "../../../.env.migrations"),
});

const connectionString =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
const requiredTables = [
  "dsk_users",
  "dsk_user_identities",
  "dsk_organizations",
  "dsk_organization_members",
  "dsk_projects",
  "dsk_project_members",
  "dsk_platform_members",
  "dsk_project_databases",
  "dsk_user_password_credentials",
  "dsk_sessions",
  "dsk_session_refresh_tokens",
  "dsk_auth_action_tokens",
  "dsk_auth_rate_limits",
  "dsk_project_query_usage",
  "dsk_platform_logs",
  "dsk_applications",
  "dsk_application_members",
  "dsk_application_roles",
  "dsk_application_permissions",
  "dsk_application_role_permissions",
  "dsk_application_user_roles",
  "dsk_application_audit_logs",
];

if (!connectionString) {
  throw new Error(
    "Set MIGRATION_DATABASE_URL or DATABASE_URL to a disposable PostgreSQL database",
  );
}

async function expectPostgresError(client, savepoint, code, operation) {
  await client.query(`SAVEPOINT ${savepoint}`);
  let caughtError;

  try {
    await operation();
  } catch (error) {
    caughtError = error;
  }

  try {
    assert.ok(caughtError, `Expected PostgreSQL error ${code}`);
    assert.equal(caughtError.code, code, caughtError.message);
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    await client.query("SET CONSTRAINTS ALL DEFERRED");
  }
}

async function main() {
  const client = new Client({ connectionString });
  let transactionOpen = false;

  await client.connect();
  try {
    const tableResult = await client.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [requiredTables],
    );
    assert.deepEqual(
      tableResult.rows.map(({ table_name }) => table_name).sort(),
      [...requiredTables].sort(),
      "The control-plane tables must all exist",
    );

    const migrationResult = await client.query(
      "SELECT count(*)::integer AS count FROM public.dsk_platform_migrations",
    );
    assert.equal(
      migrationResult.rows[0].count,
      10,
      "Expected control-plane, authentication, SQL gateway, database-provider, monitoring, and application access-control migrations to be applied",
    );
    const monitoringColumns = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'dsk_platform_logs'`,
    );
    const monitoringColumnNames = monitoringColumns.rows.map(({ column_name }) => column_name);
    for (const column of ["organization_id", "project_id", "error_code"]) {
      assert.ok(monitoringColumnNames.includes(column), `Expected monitoring column ${column}`);
    }
    const seededPlatformMembers = await client.query(
      "SELECT count(*)::integer AS count FROM public.dsk_platform_members",
    );
    assert.equal(
      seededPlatformMembers.rows[0].count,
      0,
      "No platform owner or administrator is pre-created",
    );
    const seededProjectDatabases = await client.query(
      "SELECT count(*)::integer AS count FROM public.dsk_project_databases",
    );
    assert.equal(
      seededProjectDatabases.rows[0].count,
      0,
      "No customer database resource is pre-created",
    );
    const seededQueryUsage = await client.query(
      "SELECT count(*)::integer AS count FROM public.dsk_project_query_usage",
    );
    assert.equal(
      seededQueryUsage.rows[0].count,
      0,
      "No project query usage is pre-created",
    );

    const seededLogs = await client.query("SELECT count(*)::integer AS count FROM public.dsk_platform_logs");
    assert.equal(seededLogs.rows[0].count, 0, "No platform logs are pre-created");

    await client.query("BEGIN");
    transactionOpen = true;

    const userResult = await client.query(
      "INSERT INTO public.dsk_users DEFAULT VALUES RETURNING id, status, created_at, updated_at",
    );
    const owner = userResult.rows[0];
    assert.match(owner.id, /^[0-9a-f-]{36}$/i, "DSK user IDs must be UUIDs");
    assert.equal(owner.status, "active");
    assert.ok(owner.created_at instanceof Date);

    const initialLog = await client.query(
      "INSERT INTO public.dsk_platform_logs (actor_id, level, category, event, method, route, status_code, duration_ms) VALUES ($1, 'info', 'audit', 'schema.verify', 'POST', '/v1/test', 201, 3) RETURNING actor_id, status_code",
      [owner.id],
    );
    assert.equal(initialLog.rows[0].actor_id, owner.id);
    assert.equal(initialLog.rows[0].status_code, 201);

    const memberResult = await client.query(
      "INSERT INTO public.dsk_users DEFAULT VALUES RETURNING id",
    );
    const memberId = memberResult.rows[0].id;
    const otherOrgMemberResult = await client.query(
      "INSERT INTO public.dsk_users DEFAULT VALUES RETURNING id",
    );
    const otherOrgMemberId = otherOrgMemberResult.rows[0].id;

    const applicationResult = await client.query(
      `INSERT INTO public.dsk_applications (slug, name, owner_user_id)
       VALUES ($1, 'Audit immutability smoke test', $2) RETURNING id`,
      [`audit-${randomUUID().replaceAll("-", "").slice(0, 12)}`, owner.id],
    );
    const applicationId = applicationResult.rows[0].id;
    const auditResult = await client.query(
      `INSERT INTO public.dsk_application_audit_logs
         (application_id, actor_user_id, event_type, resource_type, resource_id)
       VALUES ($1, $2, 'schema.verify', 'application', $3)
       RETURNING id`,
      [applicationId, owner.id, applicationId],
    );
    const auditId = auditResult.rows[0].id;
    await expectPostgresError(
      client,
      "immutable_application_audit_update_probe",
      "55000",
      () => client.query(
        "UPDATE public.dsk_application_audit_logs SET event_type = 'tampered' WHERE id = $1",
        [auditId],
      ),
    );
    await expectPostgresError(
      client,
      "immutable_application_audit_delete_probe",
      "55000",
      () => client.query(
        "DELETE FROM public.dsk_application_audit_logs WHERE id = $1",
        [auditId],
      ),
    );
    await expectPostgresError(
      client,
      "application_audit_parent_delete_probe",
      "23503",
      () => client.query(
        "DELETE FROM public.dsk_applications WHERE id = $1",
        [applicationId],
      ),
    );

    await client.query(
      `INSERT INTO public.dsk_platform_members
         (user_id, role, granted_by_user_id)
       VALUES ($1, 'owner', NULL)`,
      [owner.id],
    );
    await client.query(
      `INSERT INTO public.dsk_platform_members
         (user_id, role, granted_by_user_id)
       VALUES ($1, 'admin', $2)`,
      [memberId, owner.id],
    );
    await expectPostgresError(
      client,
      "second_platform_owner_probe",
      "23505",
      () =>
        client.query(
          `INSERT INTO public.dsk_platform_members
           (user_id, role, granted_by_user_id)
         VALUES ($1, 'owner', NULL)`,
          [otherOrgMemberId],
        ),
    );
    await expectPostgresError(
      client,
      "invalid_platform_grantor_probe",
      "23514",
      () =>
        client.query(
          `INSERT INTO public.dsk_platform_members
           (user_id, role, granted_by_user_id)
         VALUES ($1, 'admin', NULL)`,
          [otherOrgMemberId],
        ),
    );

    const providerSubject = randomUUID();
    const identityResult = await client.query(
      `INSERT INTO public.dsk_user_identities
         (user_id, provider, provider_subject, email, email_verified_at)
       VALUES ($1, 'supabase', $2, $3, now())
       RETURNING id, status`,
      [owner.id, providerSubject, `owner-${providerSubject}@example.test`],
    );
    const ownerIdentity = identityResult.rows[0];
    assert.equal(ownerIdentity.status, "active");
    await expectPostgresError(
      client,
      "invalid_identity_status_probe",
      "23514",
      () =>
        client.query(
          "UPDATE public.dsk_user_identities SET status = 'deleted' WHERE id = $1",
          [ownerIdentity.id],
        ),
    );
    await expectPostgresError(
      client,
      "invalid_password_hash_probe",
      "23514",
      () =>
        client.query(
          `INSERT INTO public.dsk_user_password_credentials (user_id, password_hash)
           VALUES ($1, 'short')`,
          [memberId],
        ),
    );
    await expectPostgresError(
      client,
      "invalid_session_hash_probe",
      "23514",
      () =>
        client.query(
          `INSERT INTO public.dsk_sessions (
             user_id, access_token_hash, access_expires_at, refresh_expires_at
           ) VALUES ($1, $2, now() + interval '1 hour', now() + interval '2 hours')`,
          [memberId, Buffer.alloc(31)],
        ),
    );
    await expectPostgresError(
      client,
      "invalid_auth_action_purpose_probe",
      "23514",
      () =>
        client.query(
          `INSERT INTO public.dsk_auth_action_tokens
             (identity_id, purpose, token_hash, expires_at)
           VALUES ($1, 'unsupported', $2, now() + interval '1 hour')`,
          [ownerIdentity.id, Buffer.alloc(32)],
        ),
    );
    await expectPostgresError(client, "duplicate_identity_probe", "23505", () =>
      client.query(
        `INSERT INTO public.dsk_user_identities (user_id, provider, provider_subject)
         VALUES ($1, 'supabase', $2)`,
        [memberId, providerSubject],
      ),
    );

    const orgOneSlug = `org-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const orgTwoSlug = `org-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const orgOneResult = await client.query(
      `INSERT INTO public.dsk_organizations (name, slug)
       VALUES ('Smoke test organization one', $1) RETURNING id`,
      [orgOneSlug],
    );
    const orgOneId = orgOneResult.rows[0].id;
    const orgTwoResult = await client.query(
      `INSERT INTO public.dsk_organizations (name, slug)
       VALUES ('Smoke test organization two', $1) RETURNING id`,
      [orgTwoSlug],
    );
    const orgTwoId = orgTwoResult.rows[0].id;

    await client.query(
      `INSERT INTO public.dsk_organization_members (organization_id, user_id, role)
       VALUES ($1, $2, 'owner'), ($3, $5, 'owner'), ($1, $4, 'member'), ($3, $4, 'member')`,
      [orgOneId, owner.id, orgTwoId, memberId, otherOrgMemberId],
    );

    const projectSlug = `project-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const projectResult = await client.query(
      `INSERT INTO public.dsk_projects (organization_id, name, slug)
       VALUES ($1, 'Smoke test project', $2) RETURNING id, status`,
      [orgOneId, projectSlug],
    );
    const projectId = projectResult.rows[0].id;
    assert.equal(projectResult.rows[0].status, "pending");
    const projectToken = projectId.replaceAll("-", "").toLowerCase();
    const projectDatabase = await client.query(
      `INSERT INTO public.dsk_project_databases (
         project_id, cluster_id, database_name, runtime_role_name
       ) VALUES ($1, 'ci-smoke', $2, $3)
       RETURNING status`,
      [projectId, `dsk_${projectToken}`, `dsk_app_${projectToken}`],
    );
    assert.equal(projectDatabase.rows[0].status, "provisioning");

    const invalidDatabaseProject = await client.query(
      `INSERT INTO public.dsk_projects (organization_id, name, slug)
       VALUES ($1, 'Invalid database resource project', $2)
       RETURNING id`,
      [orgOneId, `invalid-db-${randomUUID().replaceAll("-", "").slice(0, 12)}`],
    );
    const invalidDatabaseProjectId = invalidDatabaseProject.rows[0].id;
    const invalidDatabaseToken = invalidDatabaseProjectId
      .replaceAll("-", "")
      .toLowerCase();
    await expectPostgresError(
      client,
      "invalid_project_database_cluster_probe",
      "23514",
      () =>
        client.query(
          `INSERT INTO public.dsk_project_databases (
             project_id, cluster_id, database_name, runtime_role_name
           ) VALUES ($1, 'Invalid Cluster', $2, $3)`,
          [
            invalidDatabaseProjectId,
            `dsk_${invalidDatabaseToken}`,
            `dsk_app_${invalidDatabaseToken}`,
          ],
        ),
    );

    await client.query(
      `INSERT INTO public.dsk_project_members
         (organization_id, project_id, user_id, role)
       VALUES ($1, $2, $3, 'admin'), ($1, $2, $4, 'viewer')`,
      [orgOneId, projectId, owner.id, memberId],
    );
    const projectMemberCount = await client.query(
      "SELECT count(*)::integer AS count FROM public.dsk_project_members WHERE project_id = $1",
      [projectId],
    );
    assert.equal(projectMemberCount.rows[0].count, 2);

    await expectPostgresError(client, "cross_org_project_probe", "23503", () =>
      client.query(
        `INSERT INTO public.dsk_project_members
           (organization_id, project_id, user_id, role)
         VALUES ($1, $2, $3, 'viewer')`,
        [orgTwoId, projectId, otherOrgMemberId],
      ),
    );
    await expectPostgresError(client, "second_owner_probe", "23505", () =>
      client.query(
        `INSERT INTO public.dsk_organization_members (organization_id, user_id, role)
         VALUES ($1, $2, 'owner')`,
        [orgOneId, memberId],
      ),
    );
    await expectPostgresError(
      client,
      "ownerless_org_probe",
      "23514",
      async () => {
        await client.query(
          `INSERT INTO public.dsk_organizations (name, slug)
         VALUES ('Organization without an owner', $1)`,
          [`org-${randomUUID().replaceAll("-", "").slice(0, 12)}`],
        );
        await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      },
    );
    await expectPostgresError(
      client,
      "remove_last_owner_probe",
      "23514",
      async () => {
        await client.query(
          `DELETE FROM public.dsk_organization_members
         WHERE organization_id = $1 AND user_id = $2`,
          [orgOneId, owner.id],
        );
        await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      },
    );

    await client.query(
      `DELETE FROM public.dsk_organization_members
       WHERE organization_id = $1 AND user_id = $2`,
      [orgOneId, memberId],
    );
    const cascadedProjectMember = await client.query(
      `SELECT count(*)::integer AS count FROM public.dsk_project_members
       WHERE project_id = $1 AND user_id = $2`,
      [projectId, memberId],
    );
    assert.equal(
      cascadedProjectMember.rows[0].count,
      0,
      "Removing an org member must revoke project membership",
    );

    await new Promise((resolve) => setTimeout(resolve, 5));
    const updatedUser = await client.query(
      `UPDATE public.dsk_users SET status = 'suspended'
       WHERE id = $1 RETURNING updated_at`,
      [owner.id],
    );
    assert.ok(
      updatedUser.rows[0].updated_at.getTime() > owner.updated_at.getTime(),
      "updated_at must advance on updates",
    );

    await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    await client.query("ROLLBACK");
    transactionOpen = false;
    console.log("Control-plane schema and integrity checks passed.");
  } finally {
    if (transactionOpen) await client.query("ROLLBACK").catch(() => undefined);
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
