type Environment = Record<string, unknown>;

const DEFAULT_PORT = 4000;
const DEFAULT_CORS_ORIGIN = "http://localhost:3000";
const DEFAULT_DATA_PLANE_DAILY_QUERY_LIMIT = 1_000;
const MAX_DATA_PLANE_DAILY_QUERY_LIMIT = 1_000_000;
const UNSUPPORTED_DATA_PLANE_URL_OPTIONS = new Set([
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

function postgresDatabaseName(url: URL): string | undefined {
  const encodedName = url.pathname.startsWith("/") ? url.pathname.slice(1) : "";
  if (!encodedName || encodedName.includes("/")) return undefined;

  try {
    const name = decodeURIComponent(encodedName);
    if (!name || name.includes("/") || Buffer.byteLength(name, "utf8") > 63) {
      return undefined;
    }
    return name;
  } catch {
    return undefined;
  }
}

function isSupabaseServiceRoleKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;

  const payloadSegment = key.split(".")[1];
  if (!payloadSegment) return false;

  try {
    const payload: unknown = JSON.parse(
      Buffer.from(payloadSegment, "base64url").toString("utf8"),
    );
    return (
      typeof payload === "object" &&
      payload !== null &&
      (payload as { role?: unknown }).role === "service_role"
    );
  } catch {
    return false;
  }
}

export function validateEnvironment(environment: Environment): Environment {
  const portValue = environment.API_PORT ?? DEFAULT_PORT;
  const port = typeof portValue === "number" ? portValue : Number(portValue);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("API_PORT must be an integer between 1 and 65535");
  }

  const databaseUrl = environment.DATABASE_URL;
  if (typeof databaseUrl !== "string" || databaseUrl.trim() === "") {
    throw new Error("DATABASE_URL is required");
  }

  let parsedDatabaseUrl: URL;
  try {
    parsedDatabaseUrl = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL");
  }
  if (
    !["postgres:", "postgresql:"].includes(parsedDatabaseUrl.protocol) ||
    parsedDatabaseUrl.hostname === ""
  ) {
    throw new Error(
      "DATABASE_URL must use the postgres:// or postgresql:// scheme",
    );
  }
  const controlPlaneDatabaseName = postgresDatabaseName(parsedDatabaseUrl);
  if (!controlPlaneDatabaseName) {
    throw new Error("DATABASE_URL must target a named PostgreSQL database");
  }

  const dataPlaneAdminUrlValue = environment.DATA_PLANE_ADMIN_DATABASE_URL;
  const dataPlaneClusterIdValue = environment.DATA_PLANE_CLUSTER_ID;
  let dataPlaneAdminDatabaseUrl: string | undefined;
  let dataPlaneClusterId: string | undefined;

  if (
    dataPlaneAdminUrlValue !== undefined ||
    dataPlaneClusterIdValue !== undefined
  ) {
    if (
      typeof dataPlaneAdminUrlValue !== "string" ||
      dataPlaneAdminUrlValue.trim() === "" ||
      typeof dataPlaneClusterIdValue !== "string" ||
      dataPlaneClusterIdValue.trim() !== dataPlaneClusterIdValue ||
      !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(dataPlaneClusterIdValue)
    ) {
      throw new Error(
        "DATA_PLANE_ADMIN_DATABASE_URL and a valid DATA_PLANE_CLUSTER_ID must be configured together",
      );
    }

    let parsedDataPlaneUrl: URL;
    try {
      parsedDataPlaneUrl = new URL(dataPlaneAdminUrlValue);
    } catch {
      throw new Error(
        "DATA_PLANE_ADMIN_DATABASE_URL must be a valid PostgreSQL connection URL",
      );
    }
    const dataPlaneDatabaseName = postgresDatabaseName(parsedDataPlaneUrl);
    if (
      !["postgres:", "postgresql:"].includes(parsedDataPlaneUrl.protocol) ||
      parsedDataPlaneUrl.hostname === "" ||
      !dataPlaneDatabaseName ||
      parsedDataPlaneUrl.username === "" ||
      parsedDataPlaneUrl.password === "" ||
      parsedDataPlaneUrl.hash !== ""
    ) {
      throw new Error(
        "DATA_PLANE_ADMIN_DATABASE_URL must target a named PostgreSQL database and include credentials",
      );
    }

    const unsupportedOption = [...parsedDataPlaneUrl.searchParams.keys()].find(
      (option) => UNSUPPORTED_DATA_PLANE_URL_OPTIONS.has(option.toLowerCase()),
    );
    if (unsupportedOption) {
      throw new Error(
        `DATA_PLANE_ADMIN_DATABASE_URL does not support the ${unsupportedOption} query option`,
      );
    }
    if (parsedDataPlaneUrl.searchParams.getAll("sslmode").length > 1) {
      throw new Error(
        "DATA_PLANE_ADMIN_DATABASE_URL must specify sslmode at most once",
      );
    }

    if (
      parsedDataPlaneUrl.hostname === parsedDatabaseUrl.hostname &&
      (parsedDataPlaneUrl.port || "5432") ===
        (parsedDatabaseUrl.port || "5432") &&
      dataPlaneDatabaseName === controlPlaneDatabaseName
    ) {
      throw new Error(
        "DATA_PLANE_ADMIN_DATABASE_URL must target a maintenance database separate from DATABASE_URL",
      );
    }

    const isLocalDataPlane = ["localhost", "127.0.0.1", "[::1]"].includes(
      parsedDataPlaneUrl.hostname,
    );
    if (
      environment.NODE_ENV === "production" &&
      !isLocalDataPlane &&
      parsedDataPlaneUrl.searchParams.get("sslmode")?.toLowerCase() !==
        "verify-full"
    ) {
      throw new Error(
        "DATA_PLANE_ADMIN_DATABASE_URL must use sslmode=verify-full in production",
      );
    }

    dataPlaneAdminDatabaseUrl = parsedDataPlaneUrl.toString();
    dataPlaneClusterId = dataPlaneClusterIdValue;
  }

  const credentialsKeyValue = environment.DATA_PLANE_CREDENTIALS_KEY;
  let dataPlaneCredentialsKey: string | undefined;
  if (credentialsKeyValue !== undefined) {
    if (
      typeof credentialsKeyValue !== "string" ||
      !/^[a-fA-F0-9]{64}$/.test(credentialsKeyValue) ||
      (!dataPlaneAdminDatabaseUrl && typeof environment.NEON_API_KEY !== "string")
    ) {
      throw new Error(
        "DATA_PLANE_CREDENTIALS_KEY must be a 64-character hex key and requires project-database provisioning configuration",
      );
    }
    dataPlaneCredentialsKey = credentialsKeyValue.toLowerCase();
  } else if (
    environment.NODE_ENV === "production" &&
    (dataPlaneAdminDatabaseUrl || environment.NEON_API_KEY)
  ) {
    throw new Error(
      "DATA_PLANE_CREDENTIALS_KEY is required in production when project database provisioning is enabled",
    );
  }

  const neonApiKeyValue = environment.NEON_API_KEY;
  const neonOrganizationIdValue = environment.NEON_ORG_ID;
  const neonRegionIdValue = environment.NEON_REGION_ID;
  let neonApiKey: string | undefined;
  let neonOrganizationId: string | undefined;
  let neonRegionId: string | undefined;

  if (
    neonApiKeyValue !== undefined ||
    neonOrganizationIdValue !== undefined ||
    neonRegionIdValue !== undefined
  ) {
    if (
      typeof neonApiKeyValue !== "string" ||
      neonApiKeyValue.trim() !== neonApiKeyValue ||
      neonApiKeyValue.length < 16 ||
      neonApiKeyValue.length > 256 ||
      /\s/.test(neonApiKeyValue) ||
      typeof neonOrganizationIdValue !== "string" ||
      !/^org-[a-z0-9-]{8,64}$/.test(neonOrganizationIdValue) ||
      typeof neonRegionIdValue !== "string" ||
      !/^aws-[a-z]+-[a-z]+-\d$/.test(neonRegionIdValue)
    ) {
      throw new Error(
        "NEON_API_KEY, a valid NEON_ORG_ID and a valid NEON_REGION_ID must be configured together",
      );
    }
    neonApiKey = neonApiKeyValue;
    neonOrganizationId = neonOrganizationIdValue;
    neonRegionId = neonRegionIdValue;
  }

  const dailyQueryLimitValue =
    environment.DATA_PLANE_DAILY_QUERY_LIMIT ??
    DEFAULT_DATA_PLANE_DAILY_QUERY_LIMIT;
  const dailyQueryLimit =
    typeof dailyQueryLimitValue === "number"
      ? dailyQueryLimitValue
      : Number(dailyQueryLimitValue);
  if (
    !Number.isInteger(dailyQueryLimit) ||
    dailyQueryLimit < 1 ||
    dailyQueryLimit > MAX_DATA_PLANE_DAILY_QUERY_LIMIT
  ) {
    throw new Error(
      `DATA_PLANE_DAILY_QUERY_LIMIT must be an integer between 1 and ${MAX_DATA_PLANE_DAILY_QUERY_LIMIT}`,
    );
  }

  const supabaseUrlValue = environment.SUPABASE_URL;
  const supabaseAnonKeyValue = environment.SUPABASE_ANON_KEY;
  const platformOwnerBootstrapSecretValue =
    environment.PLATFORM_OWNER_BOOTSTRAP_SECRET;
  let supabaseUrl: string | undefined;
  let supabaseAnonKey: string | undefined;
  let platformOwnerBootstrapSecret: string | undefined;

  if (supabaseUrlValue !== undefined || supabaseAnonKeyValue !== undefined) {
    if (
      typeof supabaseUrlValue !== "string" ||
      supabaseUrlValue.trim() === "" ||
      typeof supabaseAnonKeyValue !== "string" ||
      supabaseAnonKeyValue.trim() === ""
    ) {
      throw new Error(
        "SUPABASE_URL and SUPABASE_ANON_KEY must both be set to enable Supabase Auth",
      );
    }

    let parsedSupabaseUrl: URL;
    try {
      parsedSupabaseUrl = new URL(supabaseUrlValue);
    } catch {
      throw new Error("SUPABASE_URL must be a valid base URL");
    }

    const isLocalHttp =
      parsedSupabaseUrl.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(parsedSupabaseUrl.hostname);
    if (
      (parsedSupabaseUrl.protocol !== "https:" && !isLocalHttp) ||
      parsedSupabaseUrl.pathname !== "/" ||
      parsedSupabaseUrl.search !== "" ||
      parsedSupabaseUrl.hash !== "" ||
      parsedSupabaseUrl.username !== "" ||
      parsedSupabaseUrl.password !== ""
    ) {
      throw new Error(
        "SUPABASE_URL must be an HTTPS origin (or a local HTTP origin) without credentials or a path",
      );
    }

    supabaseUrl = parsedSupabaseUrl.origin;
    supabaseAnonKey = supabaseAnonKeyValue.trim();
    if (isSupabaseServiceRoleKey(supabaseAnonKey)) {
      throw new Error(
        "SUPABASE_ANON_KEY must be a public anon/publishable key, not a service-role/secret key",
      );
    }
  }

  if (platformOwnerBootstrapSecretValue !== undefined) {
    if (
      typeof platformOwnerBootstrapSecretValue !== "string" ||
      platformOwnerBootstrapSecretValue.trim() !==
        platformOwnerBootstrapSecretValue ||
      platformOwnerBootstrapSecretValue.length < 32 ||
      platformOwnerBootstrapSecretValue.length > 256
    ) {
      throw new Error(
        "PLATFORM_OWNER_BOOTSTRAP_SECRET must be a 32-256 character secret without surrounding whitespace",
      );
    }
    platformOwnerBootstrapSecret = platformOwnerBootstrapSecretValue;
  }

  const authSmtpUrlValue = environment.AUTH_SMTP_URL;
  const authEmailFromValue = environment.AUTH_EMAIL_FROM;
  let authSmtpUrl: string | undefined;
  let authEmailFrom: string | undefined;

  if (authSmtpUrlValue !== undefined || authEmailFromValue !== undefined) {
    if (
      typeof authSmtpUrlValue !== "string" ||
      authSmtpUrlValue.trim() === "" ||
      typeof authEmailFromValue !== "string" ||
      authEmailFromValue.trim() !== authEmailFromValue ||
      authEmailFromValue.length > 320 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmailFromValue)
    ) {
      throw new Error(
        "AUTH_SMTP_URL and a valid AUTH_EMAIL_FROM address must be configured together",
      );
    }

    let parsedSmtpUrl: URL;
    try {
      parsedSmtpUrl = new URL(authSmtpUrlValue);
    } catch {
      throw new Error("AUTH_SMTP_URL must be a valid SMTP URL");
    }
    if (
      !["smtp:", "smtps:"].includes(parsedSmtpUrl.protocol) ||
      parsedSmtpUrl.hostname === "" ||
      parsedSmtpUrl.hash !== "" ||
      (parsedSmtpUrl.username === "") !== (parsedSmtpUrl.password === "")
    ) {
      throw new Error(
        "AUTH_SMTP_URL must use smtp:// or smtps://, include a host, and not contain a fragment",
      );
    }
    authSmtpUrl = authSmtpUrlValue;
    authEmailFrom = authEmailFromValue;
  } else if (environment.NODE_ENV === "production") {
    throw new Error(
      "AUTH_SMTP_URL and AUTH_EMAIL_FROM are required in production for native email verification and account recovery",
    );
  }

  const corsOriginValue = environment.CORS_ORIGIN ?? DEFAULT_CORS_ORIGIN;
  if (typeof corsOriginValue !== "string") {
    throw new Error("CORS_ORIGIN must be a comma-separated list of origins");
  }
  const origins = corsOriginValue
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (origins.length === 0 || origins.some((origin) => origin === "*")) {
    throw new Error(
      "CORS_ORIGIN must contain at least one explicit origin; wildcards are not allowed",
    );
  }
  for (const origin of origins) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS origin: ${origin}`);
    }
    if (!(
      ["http:", "https:"].includes(parsedOrigin.protocol) &&
      parsedOrigin.origin === origin
    )) {
      throw new Error(
        `CORS origin must be an http(s) origin without a path: ${origin}`,
      );
    }
  }

  return {
    ...environment,
    API_PORT: port,
    CORS_ORIGIN: origins.join(","),
    DATA_PLANE_DAILY_QUERY_LIMIT: dailyQueryLimit,
    ...(dataPlaneAdminDatabaseUrl && dataPlaneClusterId
      ? {
          DATA_PLANE_ADMIN_DATABASE_URL: dataPlaneAdminDatabaseUrl,
          DATA_PLANE_CLUSTER_ID: dataPlaneClusterId,
        }
      : {}),
    ...(dataPlaneCredentialsKey
      ? { DATA_PLANE_CREDENTIALS_KEY: dataPlaneCredentialsKey }
      : {}),
    ...(neonApiKey && neonOrganizationId && neonRegionId
      ? {
          NEON_API_KEY: neonApiKey,
          NEON_ORG_ID: neonOrganizationId,
          NEON_REGION_ID: neonRegionId,
        }
      : {}),
    ...(supabaseUrl && supabaseAnonKey
      ? { SUPABASE_URL: supabaseUrl, SUPABASE_ANON_KEY: supabaseAnonKey }
      : {}),
    ...(platformOwnerBootstrapSecret
      ? { PLATFORM_OWNER_BOOTSTRAP_SECRET: platformOwnerBootstrapSecret }
      : {}),
    ...(authSmtpUrl && authEmailFrom
      ? { AUTH_SMTP_URL: authSmtpUrl, AUTH_EMAIL_FROM: authEmailFrom }
      : {}),
  };
}
