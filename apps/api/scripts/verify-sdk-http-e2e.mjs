import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("reflect-metadata");

const assert = require("node:assert/strict");
const { ValidationPipe } = require("@nestjs/common");
const { Test } = require("@nestjs/testing");
const { json } = require("express");
const { AppModule } = require("../dist/app.module.js");
const { AccountMailer } = require("../dist/auth/account-mailer.js");
const { DatabaseService } = require("../dist/database/database.service.js");
const { PostgresProjectProvisioner } = require("../dist/data-plane/postgres-project-provisioner.js");
const { DskClient, DskApiError } = await import("../../../packages/sdk/dist/index.js");

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const setupDatabaseUrl = process.env.DATABASE_URL ?? process.env.MIGRATION_DATABASE_URL;
const adminDatabaseUrl = process.env.DATA_PLANE_ADMIN_DATABASE_URL;
const credentialKey = process.env.DATA_PLANE_CREDENTIALS_KEY;
const clusterId = process.env.DATA_PLANE_CLUSTER_ID;

function requireDisposableLocalConfiguration() {
  if (process.env.DATA_PLANE_TEST_ALLOW_DESTRUCTIVE !== "1") {
    throw new Error(
      "Set DATA_PLANE_TEST_ALLOW_DESTRUCTIVE=1 only for an explicitly disposable local PostgreSQL server",
    );
  }
  if (!setupDatabaseUrl || !adminDatabaseUrl || !credentialKey || !clusterId) {
    throw new Error(
      "Set DATABASE_URL, DATA_PLANE_ADMIN_DATABASE_URL, DATA_PLANE_CREDENTIALS_KEY and DATA_PLANE_CLUSTER_ID for a disposable PostgreSQL server",
    );
  }
  if (!/^[a-fA-F0-9]{64}$/.test(credentialKey)) {
    throw new Error("DATA_PLANE_CREDENTIALS_KEY must be a 64-character hex key");
  }

  const setupUrl = new URL(setupDatabaseUrl);
  const adminUrl = new URL(adminDatabaseUrl);
  if (
    !LOOPBACK_HOSTS.has(setupUrl.hostname) ||
    !LOOPBACK_HOSTS.has(adminUrl.hostname) ||
    setupUrl.hostname !== adminUrl.hostname ||
    (setupUrl.port || "5432") !== (adminUrl.port || "5432") ||
    decodeURIComponent(setupUrl.pathname.slice(1)) ===
      decodeURIComponent(adminUrl.pathname.slice(1))
  ) {
    throw new Error(
      "The SDK HTTP end-to-end test is restricted to distinct control-plane and maintenance databases on one loopback PostgreSQL server",
    );
  }
}

function safeError(error) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return message
    .replace(/(postgres(?:ql)?:\/\/[^:/\s]+:)[^@\s/]+@/gi, "$1[redacted]@")
    .replace(/[\r\n]/g, " ");
}

async function main() {
  requireDisposableLocalConfiguration();
  const verificationTokens = new Map();
  const mailer = {
    isConfigured: true,
    async sendEmailVerification(email, token) {
      verificationTokens.set(email, token);
    },
    async sendPasswordRecovery() {},
  };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AccountMailer)
    .useValue(mailer)
    .compile();
  const app = moduleRef.createNestApplication({ cors: false, bodyParser: false });
  app.use(json({ limit: "2mb" }));
  app.setGlobalPrefix("v1");
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );

  let appStarted = false;
  let testFailure;
  const userIds = new Set();
  const organizationIds = new Set();
  const projectIds = new Set();
  const clients = [];
  let database;
  let provisioner;

  try {
    await app.listen(0, "127.0.0.1");
    appStarted = true;
    database = app.get(DatabaseService);
    provisioner = app.get(PostgresProjectProvisioner);
    const address = app.getHttpServer().address();
    assert.ok(address && typeof address === "object" && address.port > 0);

    const client = new DskClient({ baseUrl: `http://127.0.0.1:${address.port}/v1` });
    const secondClient = new DskClient({ baseUrl: `http://127.0.0.1:${address.port}/v1` });
    clients.push(client, secondClient);

    const suffix = randomUUID().replaceAll("-", "");
    const password = "E2e-Strong-Password-123!";
    const firstEmail = `sdk-owner-${suffix}@example.test`;
    const secondEmail = `sdk-visitor-${suffix}@example.test`;

    await client.register(firstEmail, password);
    const firstVerificationToken = verificationTokens.get(firstEmail);
    assert.equal(typeof firstVerificationToken, "string");
    await client.verifyEmail(firstVerificationToken, password);
    const ownerSession = await client.login(firstEmail, password);
    userIds.add(ownerSession.user.id);

    const organization = await client.createOrganization(
      "SDK external E2E organization",
      `sdk-e2e-${suffix}`,
    );
    organizationIds.add(organization.id);
    const firstProject = await client.createProject(
      organization.id,
      "SDK isolation project one",
      `sdk-project-one-${suffix}`,
    );
    const secondProject = await client.createProject(
      organization.id,
      "SDK isolation project two",
      `sdk-project-two-${suffix}`,
    );
    projectIds.add(firstProject.id);
    projectIds.add(secondProject.id);

    const firstDatabase = await client.provisionDatabase(organization.id, firstProject.id);
    const secondDatabase = await client.provisionDatabase(organization.id, secondProject.id);
    assert.equal(firstDatabase.status, "active");
    assert.equal(secondDatabase.status, "active");
    assert.equal(firstDatabase.databaseName === secondDatabase.databaseName, false);

    await client.executeSql(
      organization.id,
      firstProject.id,
      "CREATE TABLE public.dsk_sdk_e2e_records (id integer PRIMARY KEY, value text NOT NULL)",
    );
    const injectionValue = `bound-value-${suffix}'; DROP TABLE public.dsk_sdk_e2e_records; --`;
    await client.executeSql(
      organization.id,
      firstProject.id,
      "INSERT INTO public.dsk_sdk_e2e_records (id, value) VALUES ($1, $2)",
      [1, injectionValue],
    );
    const storedValue = await client.executeSql(
      organization.id,
      firstProject.id,
      "SELECT id, value FROM public.dsk_sdk_e2e_records WHERE id = $1",
      [1],
    );
    assert.deepEqual(storedValue.rows, [{ id: 1, value: injectionValue }]);

    const firstIdentity = await client.executeSql(
      organization.id,
      firstProject.id,
      "SELECT current_database() AS database_name",
    );
    const secondIdentity = await client.executeSql(
      organization.id,
      secondProject.id,
      "SELECT current_database() AS database_name",
    );
    assert.notEqual(
      firstIdentity.rows[0]?.database_name,
      secondIdentity.rows[0]?.database_name,
    );
    await assert.rejects(
      client.executeSql(
        organization.id,
        secondProject.id,
        "SELECT id FROM public.dsk_sdk_e2e_records",
      ),
      (error) => error instanceof DskApiError && error.status === 400,
    );

    const boundedRows = await client.executeSql(
      organization.id,
      firstProject.id,
      "SELECT generate_series(1, 501) AS id",
    );
    assert.equal(boundedRows.rows.length, 500);
    assert.equal(boundedRows.rowsTruncated, true);
    const boundedBytes = await client.executeSql(
      organization.id,
      firstProject.id,
      "SELECT repeat('x', 1000001) AS payload",
    );
    assert.deepEqual(boundedBytes.rows, []);
    assert.equal(boundedBytes.rowsTruncated, true);
    await assert.rejects(
      client.executeSql(organization.id, firstProject.id, "SELECT 1; SELECT 2"),
      (error) => error instanceof DskApiError && error.status === 400,
    );

    await secondClient.register(secondEmail, password);
    const secondVerificationToken = verificationTokens.get(secondEmail);
    assert.equal(typeof secondVerificationToken, "string");
    await secondClient.verifyEmail(secondVerificationToken, password);
    const visitorSession = await secondClient.login(secondEmail, password);
    userIds.add(visitorSession.user.id);
    assert.deepEqual(await secondClient.listOrganizations(), []);
    await assert.rejects(
      secondClient.getDatabaseStatus(organization.id, firstProject.id),
      (error) => error instanceof DskApiError && error.status === 404,
    );
    await assert.rejects(
      secondClient.executeSql(organization.id, firstProject.id, "SELECT 1"),
      (error) => error instanceof DskApiError && error.status === 404,
    );

    const deletion = await client.deleteDatabase(organization.id, firstProject.id);
    assert.deepEqual(deletion, {
      projectId: firstProject.id,
      deleted: true,
      projectStatus: "pending",
    });
    const deletedStatus = await client.getDatabaseStatus(organization.id, firstProject.id);
    assert.equal(deletedStatus.databaseStatus, null);
    assert.equal(deletedStatus.projectStatus, "pending");

    const recreated = await client.provisionDatabase(organization.id, firstProject.id);
    assert.equal(recreated.status, "active");
    const emptyAfterRecreation = await client.executeSql(
      organization.id,
      firstProject.id,
      "SELECT to_regclass('public.dsk_sdk_e2e_records') AS table_name",
    );
    assert.deepEqual(emptyAfterRecreation.rows, [{ table_name: null }]);

    await client.deleteDatabase(organization.id, firstProject.id);
    await client.deleteDatabase(organization.id, secondProject.id);
    projectIds.clear();
    console.log(
      "SDK HTTP E2E passed: native signup/verification/login, organization and project creation, two isolated PostgreSQL databases, bound SQL, row/byte caps, cross-tenant denial, and database deletion/recreation.",
    );
  } catch (error) {
    testFailure = error;
  } finally {
    for (const client of clients) {
      await client.logout().catch(() => undefined);
    }

    const cleanupErrors = [];
    if (database && provisioner) {
      for (const projectId of projectIds) {
        try {
          await provisioner.destroy(provisioner.getReference(projectId));
        } catch (error) {
          cleanupErrors.push(error);
        }
      }
      if (cleanupErrors.length === 0) {
        try {
          await database.transaction(async (client) => {
            if (projectIds.size > 0) {
              await client.query(
                "DELETE FROM public.dsk_project_databases WHERE project_id = ANY($1::uuid[])",
                [[...projectIds]],
              );
            }
            if (organizationIds.size > 0) {
              await client.query(
                "DELETE FROM public.dsk_organizations WHERE id = ANY($1::uuid[])",
                [[...organizationIds]],
              );
            }
            if (userIds.size > 0) {
              await client.query(
                "DELETE FROM public.dsk_users WHERE id = ANY($1::uuid[])",
                [[...userIds]],
              );
            }
          });
        } catch (error) {
          cleanupErrors.push(error);
        }
      }
    }
    if (appStarted) await app.close().catch((error) => cleanupErrors.push(error));
    else await moduleRef.close().catch((error) => cleanupErrors.push(error));

    if (cleanupErrors.length > 0 && !testFailure) {
      testFailure = new AggregateError(cleanupErrors, "SDK E2E cleanup failed");
    }
    if (cleanupErrors.length > 0 && testFailure) {
      console.error(`SDK E2E cleanup issue: ${safeError(cleanupErrors[0])}`);
    }
  }

  if (testFailure) throw testFailure;
}

main().catch((error) => {
  console.error(safeError(error));
  process.exitCode = 1;
});
