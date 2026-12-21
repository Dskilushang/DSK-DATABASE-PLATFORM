export type ProjectDatabaseStatus =
  "provisioning" | "active" | "rotating" | "failed" | "deleting";

export interface ProjectDatabaseReference {
  projectId: string;
  clusterId: string;
  databaseName: string;
  runtimeRoleName: string;
  provider?: "postgres" | "neon";
  neonProjectId?: string;
  neonBranchId?: string;
  ownerRoleName?: string;
}

export interface ProvisionedProjectDatabase extends ProjectDatabaseReference {
  runtimePassword: string;
}

export class ProjectDatabaseProvisioningInProgressError extends Error {
  constructor() {
    super("Project database provisioning is already in progress");
    this.name = "ProjectDatabaseProvisioningInProgressError";
  }
}

export interface ProjectDatabaseProvisioner {
  readonly isConfigured: boolean;
  getReference(projectId: string): ProjectDatabaseReference;
  provision(
    reference: ProjectDatabaseReference,
    hooks?: {
      beforeProvision?: () => Promise<void>;
      afterProviderProjectCreated?: (reference: ProjectDatabaseReference) => Promise<void>;
      afterProvision?: (database: ProvisionedProjectDatabase) => Promise<void>;
    },
  ): Promise<ProvisionedProjectDatabase>;
  rotateCredentials(
    reference: ProjectDatabaseReference,
    afterRotation?: (database: ProvisionedProjectDatabase) => Promise<void>,
  ): Promise<ProvisionedProjectDatabase>;
  destroy(reference: ProjectDatabaseReference): Promise<void>;
  createRuntimeConnectionString(reference: ProjectDatabaseReference, credential: string): string;
}

export const PROJECT_DATABASE_PROVISIONER = Symbol("PROJECT_DATABASE_PROVISIONER");
