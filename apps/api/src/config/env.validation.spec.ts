import { validateEnvironment } from "./env.validation";

const validEnvironment = {
  DATABASE_URL:
    "postgresql://dsk_platform:local-only@localhost:5432/dsk_platform",
};

describe("validateEnvironment", () => {
  it("applies safe local defaults and normalizes CORS origins", () => {
    expect(
      validateEnvironment({
        ...validEnvironment,
        CORS_ORIGIN: " http://localhost:3000, https://console.example.com ",
      }),
    ).toMatchObject({
      API_PORT: 4000,
      CORS_ORIGIN: "http://localhost:3000,https://console.example.com",
    });
  });

  it("rejects a missing, invalid, or unnamed PostgreSQL URL", () => {
    expect(() => validateEnvironment({})).toThrow("DATABASE_URL is required");
    expect(() =>
      validateEnvironment({ DATABASE_URL: "https://example.com/database" }),
    ).toThrow("DATABASE_URL must use the postgres:// or postgresql:// scheme");
    expect(() =>
      validateEnvironment({ DATABASE_URL: "postgresql://dsk_platform:secret@localhost" }),
    ).toThrow("DATABASE_URL must target a named PostgreSQL database");
  });

  it("validates the optional project-database provisioning configuration", () => {
    expect(
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
        DATA_PLANE_CLUSTER_ID: "local-dev",
      }),
    ).toMatchObject({
      DATA_PLANE_ADMIN_DATABASE_URL:
        "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
      DATA_PLANE_CLUSTER_ID: "local-dev",
    });

    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
      }),
    ).toThrow("must be configured together");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:local-only@localhost:5432/dsk_platform",
        DATA_PLANE_CLUSTER_ID: "local-dev",
      }),
    ).toThrow("maintenance database separate from DATABASE_URL");
    expect(
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
        DATA_PLANE_CLUSTER_ID: "local-dev",
      }),
    ).toHaveProperty(
      "DATA_PLANE_ADMIN_DATABASE_URL",
      "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
    );
    expect(
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
        DATA_PLANE_CLUSTER_ID: "local-dev",
        DATA_PLANE_CREDENTIALS_KEY: "a".repeat(64),
      }),
    ).toHaveProperty("DATA_PLANE_CREDENTIALS_KEY", "a".repeat(64));
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:local-only@localhost:5432/postgres",
        DATA_PLANE_CLUSTER_ID: "local-dev",
        DATA_PLANE_CREDENTIALS_KEY: "not-a-key",
      }),
    ).toThrow("must be a 64-character hex key");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@db.example.com:5432/postgres",
        DATA_PLANE_CLUSTER_ID: "production",
        NODE_ENV: "production",
      }),
    ).toThrow("must use sslmode=verify-full in production");
    expect(
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@db.example.com:5432/postgres?sslmode=verify-full",
        DATA_PLANE_CLUSTER_ID: "production",
        DATA_PLANE_CREDENTIALS_KEY: "b".repeat(64),
        NODE_ENV: "production",
        AUTH_SMTP_URL: "smtps://smtp.example.test",
        AUTH_EMAIL_FROM: "no-reply@example.test",
      }),
    ).toHaveProperty("DATA_PLANE_CLUSTER_ID", "production");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@db.example.com:5432/postgres?sslmode=verify-full",
        DATA_PLANE_CLUSTER_ID: "production",
        NODE_ENV: "production",
      }),
    ).toThrow("DATA_PLANE_CREDENTIALS_KEY is required in production");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@localhost/dsk_platform",
        DATA_PLANE_CLUSTER_ID: "local-dev",
      }),
    ).toThrow("maintenance database separate from DATABASE_URL");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@localhost:5432/postgres#fragment",
        DATA_PLANE_CLUSTER_ID: "local-dev",
      }),
    ).toThrow("must target a named PostgreSQL database");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@localhost:5432/postgres?password=leak",
        DATA_PLANE_CLUSTER_ID: "local-dev",
      }),
    ).toThrow("does not support the password query option");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@db.example.com:5432/postgres?sslmode=verify-full&sslmode=disable",
        DATA_PLANE_CLUSTER_ID: "production",
        NODE_ENV: "production",
      }),
    ).toThrow("must specify sslmode at most once");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_ADMIN_DATABASE_URL:
          "postgresql://dsk_provisioner:secret@localhost:5432/postgres",
        DATA_PLANE_CLUSTER_ID: "Not a safe cluster id",
      }),
    ).toThrow("valid DATA_PLANE_CLUSTER_ID");
  });

  it("validates optional Neon Management API settings as an all-or-nothing server-side group", () => {
    expect(
      validateEnvironment({
        ...validEnvironment,
        NEON_API_KEY: "napi_example_server_secret",
        NEON_ORG_ID: "org-example-12345678",
        NEON_REGION_ID: "aws-eu-central-1",
      }),
    ).toMatchObject({
      NEON_API_KEY: "napi_example_server_secret",
      NEON_ORG_ID: "org-example-12345678",
      NEON_REGION_ID: "aws-eu-central-1",
    });

    expect(validateEnvironment(validEnvironment)).not.toHaveProperty("NEON_API_KEY");
    expect(
      validateEnvironment({
        ...validEnvironment,
        NEON_API_KEY: "napi_example_server_secret",
        NEON_ORG_ID: "org-example-12345678",
        NEON_REGION_ID: "aws-eu-central-1",
        DATA_PLANE_CREDENTIALS_KEY: "c".repeat(64),
      }),
    ).toHaveProperty("DATA_PLANE_CREDENTIALS_KEY", "c".repeat(64));
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NEON_API_KEY: "napi_example_server_secret",
      }),
    ).toThrow("must be configured together");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NEON_API_KEY: "napi_example_server_secret",
        NEON_ORG_ID: "not-an-org-id",
        NEON_REGION_ID: "aws-eu-central-1",
      }),
    ).toThrow("valid NEON_ORG_ID");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NEON_API_KEY: "napi_example_server_secret",
        NEON_ORG_ID: "org-example-12345678",
        NEON_REGION_ID: "not-a-region",
      }),
    ).toThrow("valid NEON_REGION_ID");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        NEON_API_KEY: "napi_secret with whitespace",
        NEON_ORG_ID: "org-example-12345678",
        NEON_REGION_ID: "aws-eu-central-1",
      }),
    ).toThrow("must be configured together");
  });

  it("keeps Supabase Auth optional but validates its configuration as a pair", () => {
    expect(validateEnvironment(validEnvironment)).not.toHaveProperty(
      "SUPABASE_URL",
    );
    expect(
      validateEnvironment({
        ...validEnvironment,
        SUPABASE_URL: "https://project.example.supabase.co/",
        SUPABASE_ANON_KEY: "public-anon-key",
      }),
    ).toMatchObject({
      SUPABASE_URL: "https://project.example.supabase.co",
      SUPABASE_ANON_KEY: "public-anon-key",
    });
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        SUPABASE_URL: "https://project.example.supabase.co",
      }),
    ).toThrow("SUPABASE_URL and SUPABASE_ANON_KEY must both be set");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        SUPABASE_URL: "http://supabase.example.com",
        SUPABASE_ANON_KEY: "public-anon-key",
      }),
    ).toThrow("SUPABASE_URL must be an HTTPS origin");
  });

  it("validates optional SMTP delivery configuration for native authentication", () => {
    expect(
      validateEnvironment({
        ...validEnvironment,
        AUTH_SMTP_URL: "smtps://mailer:local-only@smtp.example.test:465",
        AUTH_EMAIL_FROM: "no-reply@example.test",
      }),
    ).toMatchObject({
      AUTH_SMTP_URL: "smtps://mailer:local-only@smtp.example.test:465",
      AUTH_EMAIL_FROM: "no-reply@example.test",
    });
    expect(validateEnvironment(validEnvironment)).not.toHaveProperty(
      "AUTH_SMTP_URL",
    );

    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        AUTH_SMTP_URL: "smtps://mailer@smtp.example.test",
      }),
    ).toThrow("must be configured together");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        AUTH_SMTP_URL: "https://smtp.example.test",
        AUTH_EMAIL_FROM: "no-reply@example.test",
      }),
    ).toThrow("AUTH_SMTP_URL must use smtp:// or smtps://");
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        AUTH_SMTP_URL: "smtp://smtp.example.test",
        AUTH_EMAIL_FROM: "not an address",
      }),
    ).toThrow("a valid AUTH_EMAIL_FROM address");
    expect(() =>
      validateEnvironment({ ...validEnvironment, NODE_ENV: "production" }),
    ).toThrow("AUTH_SMTP_URL and AUTH_EMAIL_FROM are required in production");
    expect(
      validateEnvironment({
        ...validEnvironment,
        AUTH_SMTP_URL: "smtps://smtp.example.test",
        AUTH_EMAIL_FROM: "no-reply@example.test",
        NODE_ENV: "production",
      }),
    ).toHaveProperty("AUTH_EMAIL_FROM", "no-reply@example.test");
  });

  it("accepts an optional strong owner-bootstrap secret and rejects weak values", () => {
    const secret = "s".repeat(32);
    expect(
      validateEnvironment({
        ...validEnvironment,
        PLATFORM_OWNER_BOOTSTRAP_SECRET: secret,
      }),
    ).toHaveProperty("PLATFORM_OWNER_BOOTSTRAP_SECRET", secret);
    expect(() =>
      validateEnvironment({
        ...validEnvironment,
        PLATFORM_OWNER_BOOTSTRAP_SECRET: "too-short",
      }),
    ).toThrow(
      "PLATFORM_OWNER_BOOTSTRAP_SECRET must be a 32-256 character secret",
    );
  });

  it("rejects a Supabase service-role or secret key in the public-key setting", () => {
    const legacyServiceRoleKey = `header.${Buffer.from(
      JSON.stringify({ role: "service_role" }),
    ).toString("base64url")}.signature`;

    for (const key of ["sb_secret_test-only", legacyServiceRoleKey]) {
      expect(() =>
        validateEnvironment({
          ...validEnvironment,
          SUPABASE_URL: "https://project.example.supabase.co",
          SUPABASE_ANON_KEY: key,
        }),
      ).toThrow("must be a public anon/publishable key");
    }
  });

  it("validates and normalizes the project SQL daily quota", () => {
    expect(validateEnvironment(validEnvironment)).toHaveProperty(
      "DATA_PLANE_DAILY_QUERY_LIMIT",
      1_000,
    );
    expect(
      validateEnvironment({
        ...validEnvironment,
        DATA_PLANE_DAILY_QUERY_LIMIT: "2500",
      }),
    ).toHaveProperty("DATA_PLANE_DAILY_QUERY_LIMIT", 2_500);
    for (const value of ["0", "1000001", "1.5", "invalid"]) {
      expect(() =>
        validateEnvironment({
          ...validEnvironment,
          DATA_PLANE_DAILY_QUERY_LIMIT: value,
        }),
      ).toThrow("DATA_PLANE_DAILY_QUERY_LIMIT must be an integer");
    }
  });

  it("rejects invalid ports and wildcard CORS origins", () => {
    expect(() =>
      validateEnvironment({ ...validEnvironment, API_PORT: "70000" }),
    ).toThrow("API_PORT must be an integer between 1 and 65535");
    expect(() =>
      validateEnvironment({ ...validEnvironment, CORS_ORIGIN: "*" }),
    ).toThrow("CORS_ORIGIN must contain at least one explicit origin");
  });
});
