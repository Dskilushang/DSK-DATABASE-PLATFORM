const assert = require("node:assert/strict");
const path = require("node:path");
const { Client } = require("pg");

require("dotenv").config({
  path: path.resolve(__dirname, "../../../.env.migrations"),
});

const connectionString =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
const applicationTables = [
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
    "Set MIGRATION_DATABASE_URL or DATABASE_URL to the disposable PostgreSQL database",
  );
}

async function main() {
  const client = new Client({ connectionString });
  await client.connect();

  try {
    for (const table of applicationTables) {
      const result = await client.query(
        "SELECT to_regclass($1) AS table_name",
        [`public.${table}`],
      );
      assert.equal(
        result.rows[0].table_name,
        null,
        `${table} should be removed by down migration`,
      );
    }

    const updatedAtFunction = await client.query(
      "SELECT to_regprocedure('public.dsk_touch_updated_at()') AS function_name",
    );
    assert.equal(updatedAtFunction.rows[0].function_name, null);

    const migrationHistory = await client.query(
      "SELECT count(*)::integer AS count FROM public.dsk_platform_migrations",
    );
    assert.equal(
      migrationHistory.rows[0].count,
      0,
      "Rolled-back migration must leave no applied history row",
    );
    console.log("Control-plane migration rollback checks passed.");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
