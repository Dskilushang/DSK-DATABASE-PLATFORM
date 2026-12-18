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

  it("rejects a missing or invalid PostgreSQL URL", () => {
    expect(() => validateEnvironment({})).toThrow("DATABASE_URL is required");
    expect(() =>
      validateEnvironment({ DATABASE_URL: "https://example.com/database" }),
    ).toThrow("DATABASE_URL must use the postgres:// or postgresql:// scheme");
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
