require("reflect-metadata");

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { Client, Pool } = require("pg");
const { DatabaseService } = require("../dist/database/database.service");
const {
  PostgresProjectProvisioner,
} = require("../dist/data-plane/postgres-project-provisioner");
const {
  ProjectDatabaseService,
} = require("../dist/data-plane/project-database.service");
const {
  ProjectDatabaseCredentialVault,
} = require("../dist/data-plane/project-database-credential-vault");
const {
  ProjectDatabaseGatewayService,
} = require("../dist/data-plane/project-database-gateway.service");

require("dotenv").config({
  path: path.resolve(__dirname, "../../../.env.migrations"),
});

const setupDatabaseUrl =
  process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
const adminDatabaseUrl = process.env.DATA_PLANE_ADMIN_DATABASE_URL;
const credentialsKey = process.env.DATA_PLANE_CREDENTIALS_KEY;
const destructiveTestEnabled =
  process.env.DATA_PLANE_TEST_ALLOW_DESTRUCTIVE === "1";

function isLoopback(url) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function databaseName(url) {
  try {
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return "";
  }
}

function hasConnectionOverride(url) {
  const unsupported = new Set([
    "database",
    "dbname",
    "host",
    "hostaddr",
    "options",
    "passfile",
    "password",
    "port",
    "service",
    "servicefile",
    "sslcert",
    "sslkey",
    "sslpassword",
    "user",
    "username",
  ]);
  return [...url.searchParams.keys()].some((option) =>
    unsupported.has(option.toLowerCase()),
  );
}

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function replaceUrlRole(urlString, role, password) {
  const url = new URL(urlString);
  url.username = role;
  url.password = password;
  return url;
}

function setDatabase(urlString, databaseName) {
  const url = new URL(urlString);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function getRuntimeConnectionString(client, vault, provisioner, reference) {
  const result = await client.query(
    `SELECT credential_ciphertext, credential_nonce, credential_auth_tag,
            credential_key_version
     FROM public.dsk_project_databases
     WHERE project_id = $1`,
    [reference.projectId],
  );
  const row = result.rows[0];
  assert.ok(row, "project database metadata must exist");
  assert.ok(row.credential_ciphertext, "runtime password must be encrypted in control-plane metadata");
  const password = vault.decrypt(reference.projectId, {
    version: row.credential_key_version,
    ciphertext: row.credential_ciphertext,
    nonce: row.credential_nonce,
    authenticationTag: row.credential_auth_tag,
  });
  return provisioner.createRuntimeConnectionString(reference, password);
}

function sanitizeErrorForAnnotation(error) {
  const message =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return message
    .replace(/(postgres(?:ql)?:\/\/[^:/\s]+:)[^@\s/]+@/gi, "$1[redacted]@")
    .replace(/%/g, "%25")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A");
}

async function expectConnectionFailure(connectionString, expectedCode) {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 3_000,
  });
  let caughtError;
  try {
    await client.connect();
  } catch (error) {
    caughtError = error;
  } finally {
    await client.end().catch(() => undefined);
  }
  assert.ok(
    caughtError,
    `Expected PostgreSQL connection error ${expectedCode}`,
  );
  assert.equal(caughtError.code, expectedCode, caughtError.message);
}

async function main() {
  if (!destructiveTestEnabled) {
    throw new Error(
      "Set DATA_PLANE_TEST_ALLOW_DESTRUCTIVE=1 only for an explicitly disposable local PostgreSQL server",
    );
  }
  if (!setupDatabaseUrl || !adminDatabaseUrl || !credentialsKey) {
    throw new Error(
      "Set MIGRATION_DATABASE_URL, DATA_PLANE_ADMIN_DATABASE_URL and DATA_PLANE_CREDENTIALS_KEY for a disposable PostgreSQL server",
    );
  }
  if (!/^[a-fA-F0-9]{64}$/.test(credentialsKey)) {
    throw new Error("DATA_PLANE_CREDENTIALS_KEY must be a 64-character hex key");
  }

  const setupUrl = new URL(setupDatabaseUrl);
  const adminUrl = new URL(adminDatabaseUrl);
  if (!isLoopback(setupUrl) || !isLoopback(adminUrl)) {
    throw new Error(
      "The data-plane provisioning smoke test is restricted to loopback PostgreSQL hosts",
    );
  }
  if (hasConnectionOverride(setupUrl) || hasConnectionOverride(adminUrl)) {
    throw new Error(
      "The data-plane smoke test does not support query parameters that override connection routing or credentials",
    );
  }
  if (
    !databaseName(setupUrl) ||
    !databaseName(adminUrl) ||
    setupUrl.hostname !== adminUrl.hostname ||
    (setupUrl.port || "5432") !== (adminUrl.port || "5432") ||
    databaseName(setupUrl) === databaseName(adminUrl)
  ) {
    throw new Error(
      "The smoke test requires distinct control-plane and maintenance databases on the same local PostgreSQL server",
    );
  }

  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const provisionerRole = `dsk_ci_provisioner_${suffix}`;
  const probeRole = `dsk_ci_probe_${suffix}`;
  const activationFailureTrigger = `dsk_ci_fail_activation_${suffix}`;
  const activationFailureFunction = `dsk_ci_fail_activation_${suffix}`;
  const provisionerPassword = randomUUID() + randomUUID();
  const probePassword = randomUUID() + randomUUID();
  const setupClient = new Client({ connectionString: setupDatabaseUrl });
  let provisioner;
  let controlPool;
  let databaseService;
  let projectDatabaseService;
  let gatewayService;
  let credentialVault;
  let fixtures;
  let firstReference;
  let secondReference;
  let firstClient;
  let secondClient;

  await setupClient.connect();
  try {
    await setupClient.query(
      `CREATE ROLE ${quoteIdentifier(provisionerRole)}
       LOGIN PASSWORD '${provisionerPassword}' CREATEDB CREATEROLE`,
    );
    await setupClient.query(
      `CREATE ROLE ${quoteIdentifier(probeRole)}
       LOGIN PASSWORD '${probePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE`,
    );

    const dataPlaneUrl = replaceUrlRole(
      adminDatabaseUrl,
      provisionerRole,
      provisionerPassword,
    ).toString();
    const provisionerConfig = {
      DATA_PLANE_ADMIN_DATABASE_URL: dataPlaneUrl,
      DATA_PLANE_CLUSTER_ID: `ci-${suffix}`,
    };
    provisioner = new PostgresProjectProvisioner({
      get: (key) => provisionerConfig[key],
    });
    assert.equal(provisioner.isConfigured, true);

    controlPool = new Pool({ connectionString: setupDatabaseUrl });
    databaseService = new DatabaseService(controlPool);
    credentialVault = new ProjectDatabaseCredentialVault({
      get: (key) =>
        key === "DATA_PLANE_CREDENTIALS_KEY" ? credentialsKey : undefined,
    });
    projectDatabaseService = new ProjectDatabaseService(
      databaseService,
      provisioner,
      credentialVault,
    );
    gatewayService = new ProjectDatabaseGatewayService(
      databaseService,
      provisioner,
      credentialVault,
      {
        getOrThrow: () => Number(process.env.DATA_PLANE_DAILY_QUERY_LIMIT ?? 1_000),
      },
    );

    await setupClient.query("BEGIN");
    try {
      const ownerResult = await setupClient.query(
        "INSERT INTO public.dsk_users DEFAULT VALUES RETURNING id::text AS id",
      );
      const viewerResult = await setupClient.query(
        "INSERT INTO public.dsk_users DEFAULT VALUES RETURNING id::text AS id",
      );
      const ownerId = ownerResult.rows[0].id;
      const viewerId = viewerResult.rows[0].id;
      const organizationResult = await setupClient.query(
        `INSERT INTO public.dsk_organizations (name, slug)
         VALUES ('Data-plane CI organization', $1)
         RETURNING id::text AS id`,
        [`org-data-plane-${suffix}`],
      );
      const organizationId = organizationResult.rows[0].id;
      await setupClient.query(
        `INSERT INTO public.dsk_organization_members
           (organization_id, user_id, role)
         VALUES ($1, $2, 'owner'), ($1, $3, 'member')`,
        [organizationId, ownerId, viewerId],
      );
      const firstProjectResult = await setupClient.query(
        `INSERT INTO public.dsk_projects (organization_id, name, slug)
         VALUES ($1, 'Data-plane smoke project one', $2)
         RETURNING id::text AS id`,
        [organizationId, `project-one-${suffix}`],
      );
      const secondProjectResult = await setupClient.query(
        `INSERT INTO public.dsk_projects (organization_id, name, slug)
         VALUES ($1, 'Data-plane smoke project two', $2)
         RETURNING id::text AS id`,
        [organizationId, `project-two-${suffix}`],
      );
      const firstProjectId = firstProjectResult.rows[0].id;
      const secondProjectId = secondProjectResult.rows[0].id;
      await setupClient.query(
        `INSERT INTO public.dsk_project_members
           (organization_id, project_id, user_id, role)
         VALUES ($1, $2, $3, 'admin'), ($1, $4, $3, 'admin'),
                ($1, $2, $5, 'viewer')`,
        [organizationId, firstProjectId, ownerId, secondProjectId, viewerId],
      );
      await setupClient.query("COMMIT");
      fixtures = {
        ownerId,
        viewerId,
        organizationId,
        projectIds: [firstProjectId, secondProjectId],
      };
    } catch (error) {
      await setupClient.query("ROLLBACK");
      throw error;
    }

    firstReference = provisioner.getReference(fixtures.projectIds[0]);
    secondReference = provisioner.getReference(fixtures.projectIds[1]);

    await setupClient.query(`
      CREATE FUNCTION public.${quoteIdentifier(activationFailureFunction)}()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'Injected project database activation failure';
      END;
      $$
    `);
    await setupClient.query(`
      CREATE TRIGGER ${quoteIdentifier(activationFailureTrigger)}
      BEFORE UPDATE OF status ON public.dsk_project_databases
      FOR EACH ROW
      WHEN (OLD.status = 'provisioning' AND NEW.status = 'active')
      EXECUTE FUNCTION public.${quoteIdentifier(activationFailureFunction)}()
    `);

    await assert.rejects(
      projectDatabaseService.provisionProjectDatabase(
        fixtures.ownerId,
        fixtures.organizationId,
        fixtures.projectIds[0],
      ),
      (error) =>
        error?.getStatus?.() === 503 &&
        /Injected project database activation failure/.test(
          error?.cause?.message ?? "",
        ),
      "a metadata activation failure should be reported after PostgreSQL resources are created",
    );

    const failedMetadata = await setupClient.query(
      `SELECT p.status AS project_status, d.status AS database_status
       FROM public.dsk_projects AS p
       JOIN public.dsk_project_databases AS d ON d.project_id = p.id
       WHERE p.id = $1`,
      [fixtures.projectIds[0]],
    );
    assert.deepEqual(failedMetadata.rows[0], {
      project_status: "failed",
      database_status: "failed",
    });

    const retainedResources = await setupClient.query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_database WHERE datname = $1
       ) AS database_exists,
       EXISTS (
         SELECT 1 FROM pg_roles
         WHERE rolname = $2
           AND shobj_description(oid, 'pg_authid') = $3
       ) AS runtime_role_exists`,
      [
        firstReference.databaseName,
        firstReference.runtimeRoleName,
        `dsk-managed-project:${firstReference.projectId}`,
      ],
    );
    assert.deepEqual(retainedResources.rows[0], {
      database_exists: true,
      runtime_role_exists: true,
    });

    await setupClient.query(
      `DROP TRIGGER ${quoteIdentifier(activationFailureTrigger)}
       ON public.dsk_project_databases`,
    );
    await setupClient.query(
      `DROP FUNCTION public.${quoteIdentifier(activationFailureFunction)}()`,
    );

    const first = await projectDatabaseService.provisionProjectDatabase(
      fixtures.ownerId,
      fixtures.organizationId,
      fixtures.projectIds[0],
    );
    const second = await projectDatabaseService.provisionProjectDatabase(
      fixtures.ownerId,
      fixtures.organizationId,
      fixtures.projectIds[1],
    );

    await assert.rejects(
      projectDatabaseService.provisionProjectDatabase(
        fixtures.viewerId,
        fixtures.organizationId,
        fixtures.projectIds[0],
      ),
      (error) => error?.getStatus?.() === 403,
    );
    await assert.rejects(
      projectDatabaseService.rotateProjectDatabaseCredentials(
        fixtures.viewerId,
        fixtures.organizationId,
        fixtures.projectIds[0],
      ),
      (error) => error?.getStatus?.() === 403,
    );

    const metadata = await setupClient.query(
      `SELECT p.status AS project_status, d.status AS database_status
       FROM public.dsk_projects AS p
       JOIN public.dsk_project_databases AS d ON d.project_id = p.id
       WHERE p.id = ANY($1::uuid[])
       ORDER BY p.id`,
      [fixtures.projectIds],
    );
    assert.equal(metadata.rows.length, 2);
    for (const row of metadata.rows) {
      assert.equal(row.project_status, "active");
      assert.equal(row.database_status, "active");
    }

    const publicDatabasePrivileges = await setupClient.query(
      `SELECT d.datname, acl.privilege_type
       FROM pg_database AS d
       CROSS JOIN LATERAL aclexplode(
         COALESCE(d.datacl, acldefault('d', d.datdba))
       ) AS acl
       WHERE d.datname = ANY($1::text[])
         AND acl.grantee = 0
         AND acl.privilege_type IN ('CONNECT', 'TEMPORARY')
       ORDER BY d.datname, acl.privilege_type`,
      [[firstReference.databaseName, secondReference.databaseName]],
    );
    assert.deepEqual(
      publicDatabasePrivileges.rows,
      [],
      "PUBLIC must not retain CONNECT or TEMPORARY on project databases",
    );

    assert.equal(first.gateway, "ready");
    assert.equal(second.gateway, "ready");
    assert.equal("connectionString" in first, false, "runtime credentials must not be returned to clients");
    const firstConnectionString = await getRuntimeConnectionString(
      setupClient,
      credentialVault,
      provisioner,
      firstReference,
    );
    const secondConnectionString = await getRuntimeConnectionString(
      setupClient,
      credentialVault,
      provisioner,
      secondReference,
    );
    firstClient = new Client({ connectionString: firstConnectionString });
    secondClient = new Client({ connectionString: secondConnectionString });
    await firstClient.connect();
    await secondClient.connect();

    const identity = await firstClient.query(
      "SELECT current_user AS role, current_database() AS database",
    );
    assert.equal(identity.rows[0].role, firstReference.runtimeRoleName);
    assert.equal(identity.rows[0].database, firstReference.databaseName);
    const encoding = await firstClient.query("SHOW server_encoding");
    assert.equal(encoding.rows[0].server_encoding, "UTF8");

    await firstClient.query(
      "CREATE TABLE public.dsk_data_plane_smoke (id integer PRIMARY KEY)",
    );
    await firstClient.query(
      "INSERT INTO public.dsk_data_plane_smoke (id) VALUES (1)",
    );
    const ownData = await firstClient.query(
      "SELECT id FROM public.dsk_data_plane_smoke",
    );
    assert.deepEqual(ownData.rows, [{ id: 1 }]);

    await gatewayService.executeSql(
      fixtures.ownerId,
      fixtures.organizationId,
      fixtures.projectIds[0],
      "CREATE TABLE public.dsk_gateway_isolation (id integer PRIMARY KEY, value text NOT NULL)",
    );
    await gatewayService.executeSql(
      fixtures.ownerId,
      fixtures.organizationId,
      fixtures.projectIds[0],
      "INSERT INTO public.dsk_gateway_isolation (id, value) VALUES ($1, $2)",
      [1, "project-one"],
    );
    const gatewayOwnData = await gatewayService.executeSql(
      fixtures.ownerId,
      fixtures.organizationId,
      fixtures.projectIds[0],
      "SELECT id, value FROM public.dsk_gateway_isolation WHERE id = $1",
      [1],
    );
    assert.deepEqual(gatewayOwnData.rows, [{ id: 1, value: "project-one" }]);
    const boundInjectionValue = "value'; DROP TABLE public.dsk_gateway_isolation; --";
    const boundValueResult = await gatewayService.executeSql(
      fixtures.ownerId,
      fixtures.organizationId,
      fixtures.projectIds[0],
      "SELECT $1::text AS value",
      [boundInjectionValue],
    );
    assert.deepEqual(boundValueResult.rows, [{ value: boundInjectionValue }]);
    await assert.rejects(
      gatewayService.executeSql(
        fixtures.ownerId,
        fixtures.organizationId,
        fixtures.projectIds[0],
        "SELECT 1; SELECT 2",
      ),
      (error) => error?.getStatus?.() === 400,
      "the prepared-statement gateway must reject multiple statements",
    );
    await assert.rejects(
      secondClient.query("SELECT id, value FROM public.dsk_gateway_isolation"),
      { code: "42P01" },
      "a different project database must not see the first project's table",
    );

    const viewerRead = await gatewayService.executeSql(
      fixtures.viewerId,
      fixtures.organizationId,
      fixtures.projectIds[0],
      "SELECT id FROM public.dsk_gateway_isolation",
    );
    assert.deepEqual(viewerRead.rows, [{ id: 1 }]);
    await assert.rejects(
      gatewayService.executeSql(
        fixtures.viewerId,
        fixtures.organizationId,
        fixtures.projectIds[0],
        "INSERT INTO public.dsk_gateway_isolation (id, value) VALUES (2, 'blocked')",
      ),
      (error) => error?.getStatus?.() === 403,
      "a project viewer must not execute write queries",
    );

    await expectConnectionFailure(
      setDatabase(firstConnectionString, secondReference.databaseName),
      "42501",
    );
    await expectConnectionFailure(
      setDatabase(
        replaceUrlRole(
          firstConnectionString,
          probeRole,
          probePassword,
        ).toString(),
        firstReference.databaseName,
      ),
      "42501",
    );

    await assert.rejects(
      firstClient.query("CREATE ROLE dsk_ci_must_not_be_created"),
      { code: "42501" },
    );
    await assert.rejects(
      firstClient.query("CREATE DATABASE dsk_ci_must_not_be_created"),
      { code: "42501" },
    );
    await firstClient.end();
    firstClient = undefined;
    await secondClient.end();
    secondClient = undefined;

    let rotated;
    try {
      rotated = await projectDatabaseService.rotateProjectDatabaseCredentials(
        fixtures.ownerId,
        fixtures.organizationId,
        fixtures.projectIds[0],
      );
    } catch (error) {
      console.log(
        `::error title=Credential rotation cause::${sanitizeErrorForAnnotation(error?.cause ?? error)}`,
      );
      throw error;
    }
    await expectConnectionFailure(firstConnectionString, "28P01");
    assert.equal("connectionString" in rotated, false, "credential rotation must not return runtime secrets");
    const rotatedConnectionString = await getRuntimeConnectionString(
      setupClient,
      credentialVault,
      provisioner,
      firstReference,
    );
    const rotatedClient = new Client({
      connectionString: rotatedConnectionString,
    });
    await rotatedClient.connect();
    const rotatedIdentity = await rotatedClient.query(
      "SELECT current_user AS role, current_database() AS database",
    );
    assert.equal(rotatedIdentity.rows[0].role, firstReference.runtimeRoleName);
    await rotatedClient.end();

    await provisioner.destroy(firstReference);
    await provisioner.destroy(secondReference);
    await provisioner.destroy(firstReference);
    const leftoverResources = await setupClient.query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_database
         WHERE datname = ANY($1::text[])
       ) AS databases_remain,
       EXISTS (
         SELECT 1 FROM pg_roles
         WHERE rolname = ANY($2::text[])
       ) AS runtime_roles_remain`,
      [
        [firstReference.databaseName, secondReference.databaseName],
        [firstReference.runtimeRoleName, secondReference.runtimeRoleName],
      ],
    );
    assert.deepEqual(leftoverResources.rows[0], {
      databases_remain: false,
      runtime_roles_remain: false,
    });

    console.log(
      "PostgreSQL data-plane integration checks passed: project isolation, least-privilege roles, membership enforcement, activation-failure recovery, credential rotation and resource cleanup.",
    );
  } finally {
    await firstClient?.end().catch(() => undefined);
    await secondClient?.end().catch(() => undefined);
    await controlPool?.end().catch(() => undefined);
    await setupClient
      .query(
        `DROP TRIGGER IF EXISTS ${quoteIdentifier(activationFailureTrigger)}
         ON public.dsk_project_databases`,
      )
      .catch(() => undefined);
    await setupClient
      .query(
        `DROP FUNCTION IF EXISTS public.${quoteIdentifier(activationFailureFunction)}()`,
      )
      .catch(() => undefined);

    if (provisioner) {
      if (firstReference) {
        await provisioner.destroy(firstReference).catch(() => undefined);
      }
      if (secondReference) {
        await provisioner.destroy(secondReference).catch(() => undefined);
      }
      await provisioner.onApplicationShutdown().catch(() => undefined);
    }

    if (fixtures) {
      await setupClient.query("BEGIN").catch(() => undefined);
      await setupClient
        .query(
          "DELETE FROM public.dsk_project_databases WHERE project_id = ANY($1::uuid[])",
          [fixtures.projectIds],
        )
        .catch(() => undefined);
      await setupClient
        .query("DELETE FROM public.dsk_organizations WHERE id = $1", [
          fixtures.organizationId,
        ])
        .catch(() => undefined);
      await setupClient
        .query("DELETE FROM public.dsk_users WHERE id = ANY($1::uuid[])", [
          [fixtures.ownerId, fixtures.viewerId],
        ])
        .catch(() => undefined);
      await setupClient.query("COMMIT").catch(() => undefined);
    }

    await setupClient
      .query(`DROP ROLE IF EXISTS ${quoteIdentifier(probeRole)}`)
      .catch(() => undefined);
    await setupClient
      .query(`DROP ROLE IF EXISTS ${quoteIdentifier(provisionerRole)}`)
      .catch(() => undefined);
    await setupClient.end();
  }
}

main().catch((error) => {
  console.error(error);
  console.log(
    `::error title=Data-plane PostgreSQL smoke test::${sanitizeErrorForAnnotation(error?.cause ?? error)}`,
  );
  process.exitCode = 1;
});
