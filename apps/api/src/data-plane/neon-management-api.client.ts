import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

const NEON_API_ORIGIN = "https://console.neon.tech/api/v2";
const DEFAULT_POSTGRES_VERSION = 17;
const MIN_COMPUTE_UNITS = 0.25;
const MAX_COMPUTE_UNITS = 0.25;
const COMPUTE_SUSPEND_SECONDS = 300;

interface NeonApiErrorPayload {
  message?: unknown;
  error?: unknown;
}

interface NeonProjectCreateResponse {
  project?: { id?: unknown };
  branch?: { id?: unknown };
}

interface NeonConnectionUriResponse {
  uri?: unknown;
}

export interface NeonCreatedProject {
  projectId: string;
  branchId: string;
}

export interface NeonProjectConnectionOptions {
  projectId: string;
  branchId: string;
  databaseName: string;
  roleName: string;
  pooled: boolean;
}

@Injectable()
export class NeonManagementApiClient {
  private readonly apiKey: string | undefined;
  private readonly organizationId: string | undefined;
  private readonly regionId: string | undefined;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>("NEON_API_KEY");
    this.organizationId = config.get<string>("NEON_ORG_ID");
    this.regionId = config.get<string>("NEON_REGION_ID");
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey && this.organizationId && this.regionId);
  }

  async createProject(
    dskProjectId: string,
    databaseName: string,
    ownerRoleName: string,
  ): Promise<NeonCreatedProject> {
    this.requireConfiguration();
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dskProjectId) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(databaseName) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(ownerRoleName)
    ) {
      throw new Error("Neon project resource identifiers are invalid");
    }

    const response = await this.request<NeonProjectCreateResponse>(
      "POST",
      "/projects",
      {
        project: {
          name: `dsk-${dskProjectId.toLowerCase()}`,
          org_id: this.organizationId,
          region_id: this.regionId,
          pg_version: DEFAULT_POSTGRES_VERSION,
          store_passwords: true,
          provisioner: "k8s-neonvm",
          default_endpoint_settings: {
            autoscaling_limit_min_cu: MIN_COMPUTE_UNITS,
            autoscaling_limit_max_cu: MAX_COMPUTE_UNITS,
            suspend_timeout_seconds: COMPUTE_SUSPEND_SECONDS,
          },
          branch: {
            name: "main",
            database_name: databaseName,
            role_name: ownerRoleName,
          },
        },
      },
    );

    const projectId = response.project?.id;
    const branchId = response.branch?.id;
    if (
      typeof projectId !== "string" ||
      !/^[a-z0-9-]{8,64}$/.test(projectId) ||
      typeof branchId !== "string" ||
      !/^[a-z0-9-]{8,64}$/.test(branchId)
    ) {
      throw new Error("Neon did not return valid project and branch identifiers");
    }

    return { projectId, branchId };
  }

  async getProject(projectId: string): Promise<Record<string, unknown>> {
    this.assertProjectId(projectId);
    return this.request<Record<string, unknown>>(
      "GET",
      `/projects/${encodeURIComponent(projectId)}`,
    );
  }

  async getConnectionUri(
    options: NeonProjectConnectionOptions,
  ): Promise<string> {
    this.assertProjectId(options.projectId);
    if (
      !/^[a-z0-9-]{8,64}$/.test(options.branchId) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(options.databaseName) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(options.roleName)
    ) {
      throw new Error("Neon connection resource identifiers are invalid");
    }

    const query = new URLSearchParams({
      database_name: options.databaseName,
      role_name: options.roleName,
      branch_id: options.branchId,
      pooled: String(options.pooled),
    });
    const response = await this.request<NeonConnectionUriResponse>(
      "GET",
      `/projects/${encodeURIComponent(options.projectId)}/connection_uri?${query.toString()}`,
    );
    if (
      typeof response.uri !== "string" ||
      !response.uri.startsWith("postgresql://")
    ) {
      throw new Error("Neon did not return a valid PostgreSQL connection URI");
    }
    return response.uri;
  }

  async deleteProject(projectId: string): Promise<void> {
    this.assertProjectId(projectId);
    await this.request<Record<string, unknown>>(
      "DELETE",
      `/projects/${encodeURIComponent(projectId)}`,
    );
  }

  private assertProjectId(projectId: string): void {
    if (!/^[a-z0-9-]{8,64}$/.test(projectId)) {
      throw new Error("Neon project identifier is invalid");
    }
  }

  private requireConfiguration(): void {
    if (!this.isConfigured) {
      throw new Error(
        "Neon project provisioning requires NEON_API_KEY, NEON_ORG_ID and NEON_REGION_ID",
      );
    }
  }

  private async request<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: Record<string, unknown>,
  ): Promise<T> {
    this.requireConfiguration();
    const response = await fetch(`${NEON_API_ORIGIN}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${this.apiKey}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      // Do not include provider response bodies: they can contain identifiers
      // or connection material and are not needed to classify the failure.
      throw new Error(`Neon Management API request failed with HTTP ${response.status}`);
    }

    if (response.status === 204) return {} as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new Error("Neon Management API returned an invalid JSON response");
    }
  }
}
