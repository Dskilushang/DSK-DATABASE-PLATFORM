"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

export type ApiStatus = "checking" | "online" | "offline";
export type DatabaseStatus = "checking" | "ready" | "unavailable";

export interface DskSession {
  user: {
    id: string;
    email: string;
    emailVerifiedAt: string;
  };
  tokenType: "Bearer";
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
}

export interface DskIdentity {
  id: string;
  provider: string;
  email: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "admin" | "member";
  createdAt: string;
}

export interface ProjectSummary {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  status: "pending" | "provisioning" | "active" | "suspended" | "deleting" | "failed";
  createdAt: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type ApiRequestOptions = {
  anonymous?: boolean;
};

interface WorkspaceContextValue {
  apiStatus: ApiStatus;
  databaseStatus: DatabaseStatus;
  session: DskSession | null;
  request: <T>(
    path: string,
    init?: RequestInit,
    options?: ApiRequestOptions,
  ) => Promise<T>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ message: string }>;
  signOut: () => Promise<void>;
  signOutAll: () => Promise<void>;
  projects: ProjectSummary[];
  setProjects: Dispatch<SetStateAction<ProjectSummary[]>>;
  projectsLoaded: boolean;
  setProjectsLoaded: Dispatch<SetStateAction<boolean>>;
  selectedProject: ProjectSummary | null;
  setSelectedProject: Dispatch<SetStateAction<ProjectSummary | null>>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function errorMessage(body: unknown, fallback: string): string {
  if (typeof body !== "object" || body === null) return fallback;
  const message = (body as { message?: unknown }).message;
  if (typeof message === "string") return message;
  if (Array.isArray(message) && message.every((item) => typeof item === "string")) {
    return message.join(" ");
  }
  return fallback;
}

async function timedFetch(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs = 15_000,
): Promise<Response> {
  try {
    return await fetch(input, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error(`L’API DSK n’a pas répondu dans le délai de ${Math.round(timeoutMs / 1000)} secondes. Réessaie.`);
    }
    throw error;
  }
}

async function responseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  return response.json().catch(() => undefined);
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [databaseStatus, setDatabaseStatus] =
    useState<DatabaseStatus>("checking");
  const [session, setSession] = useState<DskSession | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [selectedProject, setSelectedProject] =
    useState<ProjectSummary | null>(null);

  useEffect(() => {
    let cancelled = false;

    const restoreSession = async () => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 12_000);
          let response: Response;
          try {
            response = await fetch("/api/v1/auth/session/refresh", {
              method: "POST",
              headers: { Accept: "application/json" },
              credentials: "same-origin",
              cache: "no-store",
              signal: controller.signal,
            });
          } finally {
            window.clearTimeout(timeout);
          }
          if (!response.ok) return;
          const restored = (await responseBody(response)) as DskSession;
          if (!cancelled && restored?.accessToken) setSession(restored);
          return;
        } catch {
          if (cancelled || attempt === 2) return;
          await new Promise((resolve) => window.setTimeout(resolve, 1_500 * (attempt + 1)));
        }
      }
    };

    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    let checking = false;
    const checkServices = async () => {
      if (checking || cancelled) return;
      checking = true;
      try {
        let liveness: Response | null = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const controller = new AbortController();
          const timeout = window.setTimeout(() => controller.abort(), 12_000);
          try {
            liveness = await fetch("/api/v1/health", {
              cache: "no-store",
              signal: controller.signal,
            });
          } catch {
            liveness = null;
          } finally {
            window.clearTimeout(timeout);
          }
          if (liveness?.ok || cancelled) break;
          if (attempt < 2) {
            await new Promise((resolve) => window.setTimeout(resolve, 1_500 * (attempt + 1)));
          }
        }
        if (cancelled) return;
        if (!liveness?.ok) {
          setApiStatus("offline");
          setDatabaseStatus("unavailable");
          return;
        }
        setApiStatus("online");

        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12_000);
        try {
          const readiness = await fetch("/api/v1/health/ready", {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!cancelled) setDatabaseStatus(readiness.ok ? "ready" : "unavailable");
        } finally {
          window.clearTimeout(timeout);
        }
      } catch {
        if (cancelled) return;
        setDatabaseStatus("unavailable");
      } finally {
        checking = false;
      }
    };

    void checkServices();
    const interval = window.setInterval(() => void checkServices(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  const request = useCallback(
    async <T,>(
      path: string,
      init: RequestInit = {},
      options: ApiRequestOptions = {},
    ): Promise<T> => {
      const anonymous = options.anonymous === true;
      const makeRequest = (token?: string) => {
        const headers = new Headers(init.headers);
        headers.set("Accept", "application/json");
        if (init.body && !headers.has("Content-Type")) {
          headers.set("Content-Type", "application/json");
        }
        if (token) headers.set("Authorization", `Bearer ${token}`);
        return timedFetch(`/api/v1${path}`, {
          ...init,
          headers,
          credentials: "same-origin",
          cache: "no-store",
        });
      };

      let response = await makeRequest(anonymous ? undefined : session?.accessToken);
      const refreshable = ![
        "/auth/login",
        "/auth/register",
        "/auth/refresh",
      ].includes(path);

      if (response.status === 401 && session && refreshable && !anonymous) {
        try {
          const refreshResponse = await timedFetch("/api/v1/auth/session/refresh", {
            method: "POST",
            headers: { Accept: "application/json" },
            credentials: "same-origin",
            cache: "no-store",
          });
          if (!refreshResponse.ok) throw new Error("Session refresh rejected");
          const refreshed = (await responseBody(refreshResponse)) as DskSession;
          setSession(refreshed);
          response = await makeRequest(refreshed.accessToken);
        } catch {
          setSession(null);
          setProjects([]);
          setProjectsLoaded(false);
          setSelectedProject(null);
        }
      }

      const body = await responseBody(response);
      if (!response.ok) {
        throw new ApiError(
          errorMessage(body, `Request failed with HTTP ${response.status}`),
          response.status,
        );
      }
      return body as T;
    },
    [session],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      const nextSession = await request<DskSession>(
        "/auth/browser/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        },
        { anonymous: true },
      );
      setSession(nextSession);
    },
    [request],
  );

  const signUp = useCallback(
    (email: string, password: string) =>
      request<{ message: string }>(
        "/auth/register",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        },
        { anonymous: true },
      ),
    [request],
  );

  const signOut = useCallback(async () => {
    try {
      await request<void>("/auth/logout", { method: "POST" });
    } finally {
      window.localStorage.removeItem("dsk.selectedProjectId");
      setSession(null);
      setProjects([]);
      setProjectsLoaded(false);
      setSelectedProject(null);
    }
  }, [request]);

  const signOutAll = useCallback(async () => {
    await request<{ revoked: true }>("/auth/logout-all", { method: "POST" });
    window.localStorage.removeItem("dsk.selectedProjectId");
    setSession(null);
    setProjects([]);
    setProjectsLoaded(false);
    setSelectedProject(null);
  }, [request]);

  useEffect(() => {
    if (typeof window === "undefined" || !session || !selectedProject) return;
    window.localStorage.setItem("dsk.selectedProjectId", selectedProject.id);
  }, [session, selectedProject]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      apiStatus,
      databaseStatus,
      session,
      request,
      signIn,
      signUp,
      signOut,
      signOutAll,
      projects,
      setProjects,
      projectsLoaded,
      setProjectsLoaded,
      selectedProject,
      setSelectedProject,
    }),
    [
      apiStatus,
      databaseStatus,
      session,
      request,
      signIn,
      signUp,
      signOut,
      signOutAll,
      projects,
      projectsLoaded,
      selectedProject,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return value;
}
