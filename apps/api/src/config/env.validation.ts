type Environment = Record<string, unknown>;

const DEFAULT_PORT = 4000;
const DEFAULT_CORS_ORIGIN = "http://localhost:3000";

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
  };
}
