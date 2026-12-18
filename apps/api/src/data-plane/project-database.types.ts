export type ProjectDatabaseStatus =
  "provisioning" | "active" | "rotating" | "failed" | "deleting";

export interface ProjectDatabaseReference {
  projectId: string;
  clusterId: string;
  databaseName: string;
  runtimeRoleName: string;
}

export interface ProvisionedProjectDatabase extends ProjectDatabaseReference {
  connectionString: string;
}

export class ProjectDatabaseProvisioningInProgressError extends Error {
  constructor() {
    super("Project database provisioning is already in progress");
    this.name = "ProjectDatabaseProvisioningInProgressError";
  }
}
