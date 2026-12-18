import { ConfigService } from "@nestjs/config";
import {
  PostgresProjectProvisioner,
  projectDatabaseNames,
} from "./postgres-project-provisioner";

const PROJECT_ID = "123e4567-e89b-42d3-a456-426614174000";

function config(values: Record<string, string>) {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

describe("projectDatabaseNames", () => {
  it("derives bounded, deterministic database and role names from a UUID", () => {
    expect(projectDatabaseNames(PROJECT_ID)).toEqual({
      databaseName: "dsk_123e4567e89b42d3a456426614174000",
      runtimeRoleName: "dsk_app_123e4567e89b42d3a456426614174000",
    });
    expect(projectDatabaseNames(PROJECT_ID.toUpperCase())).toEqual(
      projectDatabaseNames(PROJECT_ID),
    );
    expect(() => projectDatabaseNames("not-a-project-id")).toThrow(
      "A valid DSK project UUID is required",
    );
  });
});

describe("PostgresProjectProvisioner", () => {
  it("remains disabled without both provisioning settings", () => {
    const provisioner = new PostgresProjectProvisioner(config({}));

    expect(provisioner.isConfigured).toBe(false);
    expect(provisioner.clusterId).toBeNull();
    expect(() => provisioner.getReference(PROJECT_ID)).toThrow(
      "Project database provisioning is not configured",
    );
  });

  it("normalizes project IDs in references and closes the optional pool", async () => {
    const provisioner = new PostgresProjectProvisioner(
      config({
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
        DATA_PLANE_CLUSTER_ID: "local-dev",
      }),
    );

    expect(provisioner.isConfigured).toBe(true);
    expect(provisioner.clusterId).toBe("local-dev");
    expect(provisioner.getReference(PROJECT_ID.toUpperCase())).toEqual({
      projectId: PROJECT_ID,
      clusterId: "local-dev",
      ...projectDatabaseNames(PROJECT_ID),
    });
    await provisioner.onApplicationShutdown();
  });
});
