export interface DskSession {
  user: {
    id: string;
    email: string;
    emailVerifiedAt: string;
  };
  tokenType: "Bearer";
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface DskOrganization {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "admin" | "member";
  createdAt: string;
}

export interface DskProject {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  status: "pending" | "provisioning" | "active" | "suspended" | "deleting" | "failed";
  createdAt: string;
}

export interface DskSqlResult {
  projectId: string;
  command: string;
  rowCount: number;
  columns: Array<{ name: string; dataTypeId: number }>;
  rows: Array<Record<string, unknown>>;
  rowsTruncated: boolean;
  readOnly: boolean;
  durationMs: number;
  usage: {
    periodStart: string;
    requestsUsed: number;
    dailyLimit: number;
    remaining: number;
  };
}

export interface DskProjectDatabaseStatus {
  projectId: string;
  projectStatus: DskProject["status"];
  databaseStatus: "provisioning" | "active" | "rotating" | "failed" | "deleting" | null;
  gateway: "ready" | "not_configured" | "unavailable";
}

export interface DskClientOptions {
  /** API base URL ending in /v1, or a same-origin relative path such as /api/v1. */
  baseUrl: string;
  /** Optional fetch implementation for tests or non-browser runtimes. */
  fetch?: typeof fetch;
}

export class DskApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "DskApiError";
  }
}

function bodyMessage(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const message = (body as { message?: unknown }).message;
  if (typeof message === "string") return message;
  if (Array.isArray(message) && message.every((part) => typeof part === "string")) {
    return message.join(" ");
  }
  return undefined;
}

function bodyCode(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

export class DskClient {
  private readonly baseUrl: string;
  private readonly fetcher: typeof fetch;
  private currentSession: DskSession | undefined;
  private refreshInFlight: Promise<void> | undefined;

  constructor(options: DskClientOptions) {
    const baseUrl = options.baseUrl.trim();
    if (!baseUrl || baseUrl.endsWith("?")) {
      throw new Error("DskClient requires an API baseUrl");
    }
    if (baseUrl.startsWith("/")) {
      if (baseUrl.startsWith("//") || baseUrl.includes("?") || baseUrl.includes("#")) {
        throw new Error("DskClient relative baseUrl must be a same-origin path");
      }
    } else {
      if (!/^https?:\/\//i.test(baseUrl)) {
        throw new Error("DskClient baseUrl must be an absolute HTTP(S) URL or same-origin path");
      }
      const parsed = new URL(baseUrl);
      const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
      if (
        parsed.username ||
        parsed.password ||
        parsed.search ||
        parsed.hash ||
        (parsed.protocol === "http:" && !localHosts.has(parsed.hostname))
      ) {
        throw new Error("DskClient requires HTTPS, except for a local development API, and forbids URL credentials/query/fragments");
      }
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  get session(): DskSession | null {
    return this.currentSession ?? null;
  }

  setSession(session: DskSession | null): void {
    this.currentSession = session ?? undefined;
  }

  async register(email: string, password: string): Promise<{ message: string }> {
    return this.send("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }, false, false);
  }

  async login(email: string, password: string): Promise<DskSession> {
    const session = await this.send<DskSession>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }, false, false);
    this.currentSession = session;
    return session;
  }

  async verifyEmail(token: string, password: string): Promise<{ verified: true }> {
    return this.send("/auth/email/verify", {
      method: "POST",
      body: JSON.stringify({ token, password }),
    }, false, false);
  }

  async requestPasswordRecovery(email: string): Promise<{ message: string }> {
    return this.send("/auth/password-recovery", {
      method: "POST",
      body: JSON.stringify({ email }),
    }, false, false);
  }

  async confirmPasswordRecovery(token: string, password: string): Promise<{ changed: true }> {
    return this.send("/auth/password-recovery/confirm", {
      method: "POST",
      body: JSON.stringify({ token, newPassword: password }),
    }, false, false);
  }

  async logout(): Promise<void> {
    if (!this.currentSession) return;
    try {
      await this.send("/auth/logout", { method: "POST" }, true, true);
    } finally {
      this.currentSession = undefined;
    }
  }

  async listOrganizations(): Promise<DskOrganization[]> {
    return this.send("/organizations", {}, true, true);
  }

  async createOrganization(name: string, slug: string): Promise<DskOrganization> {
    return this.send("/organizations", {
      method: "POST",
      body: JSON.stringify({ name, slug }),
    }, true, true);
  }

  async listProjects(organizationId: string): Promise<DskProject[]> {
    return this.send(`/organizations/${encodeURIComponent(organizationId)}/projects`, {}, true, true);
  }

  async createProject(
    organizationId: string,
    name: string,
    slug: string,
  ): Promise<DskProject> {
    return this.send(`/organizations/${encodeURIComponent(organizationId)}/projects`, {
      method: "POST",
      body: JSON.stringify({ name, slug }),
    }, true, true);
  }

  async getDatabaseStatus(
    organizationId: string,
    projectId: string,
  ): Promise<DskProjectDatabaseStatus> {
    return this.send(
      `/organizations/${encodeURIComponent(organizationId)}/projects/${encodeURIComponent(projectId)}/database`,
      {},
      true,
      true,
    );
  }

  async provisionDatabase(
    organizationId: string,
    projectId: string,
  ): Promise<{ projectId: string; databaseName: string; status: "active"; gateway: "ready" | "not_configured" }> {
    return this.send(
      `/organizations/${encodeURIComponent(organizationId)}/projects/${encodeURIComponent(projectId)}/database`,
      { method: "POST", body: JSON.stringify({}) },
      true,
      true,
    );
  }

  async deleteDatabase(
    organizationId: string,
    projectId: string,
  ): Promise<{ projectId: string; deleted: true; projectStatus: "pending" }> {
    return this.send(
      `/organizations/${encodeURIComponent(organizationId)}/projects/${encodeURIComponent(projectId)}/database`,
      { method: "DELETE" },
      true,
      true,
    );
  }

  async executeSql(
    organizationId: string,
    projectId: string,
    sql: string,
    parameters: unknown[] = [],
  ): Promise<DskSqlResult> {
    return this.send(
      `/organizations/${encodeURIComponent(organizationId)}/projects/${encodeURIComponent(projectId)}/database/query`,
      {
        method: "POST",
        body: JSON.stringify({ sql, parameters }),
      },
      true,
      true,
    );
  }

  /** Send an authenticated request to an API path relative to the configured /v1 base. */
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    return this.send(path, init, true, true);
  }

  private async send<T>(
    path: string,
    init: RequestInit,
    authenticated: boolean,
    allowRefresh: boolean,
  ): Promise<T> {
    const requestAccessToken = authenticated
      ? this.currentSession?.accessToken
      : undefined;
    const response = await this.fetcher(this.baseUrl + path, {
      ...init,
      cache: "no-store",
      headers: this.buildHeaders(init.headers, authenticated, init.body !== undefined),
    });

    if (
      response.status === 401 &&
      authenticated &&
      allowRefresh &&
      this.currentSession &&
      path !== "/auth/refresh"
    ) {
      if (this.currentSession.accessToken !== requestAccessToken) {
        return this.send(path, init, authenticated, false);
      }
      await this.refreshSession();
      return this.send(path, init, authenticated, false);
    }

    const body = response.status === 204
      ? undefined
      : await response.json().catch(() => undefined);
    if (!response.ok) {
      throw new DskApiError(
        bodyMessage(body) ?? `DSK API request failed with HTTP ${response.status}`,
        response.status,
        bodyCode(body),
      );
    }
    return body as T;
  }

  private refreshSession(): Promise<void> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const refreshToken = this.currentSession?.refreshToken;
    if (!refreshToken) return Promise.reject(new DskApiError("No DSK refresh token is available", 401));

    this.refreshInFlight = this.send<DskSession>("/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
    }, false, false)
      .then((session) => {
        this.currentSession = session;
      })
      .catch((error: unknown) => {
        this.currentSession = undefined;
        throw error;
      })
      .finally(() => {
        this.refreshInFlight = undefined;
      });
    return this.refreshInFlight;
  }

  private buildHeaders(
    headersInit: HeadersInit | undefined,
    authenticated: boolean,
    hasBody: boolean,
  ): Headers {
    const headers = new Headers(headersInit);
    headers.set("Accept", "application/json");
    if (hasBody && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (authenticated && this.currentSession) {
      headers.set("Authorization", `Bearer ${this.currentSession.accessToken}`);
    }
    return headers;
  }
}
