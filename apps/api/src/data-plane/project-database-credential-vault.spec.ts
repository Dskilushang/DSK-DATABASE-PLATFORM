import { ConfigService } from "@nestjs/config";
import { ProjectDatabaseCredentialVault } from "./project-database-credential-vault";

const PROJECT_ID = "123e4567-e89b-42d3-a456-426614174000";
const KEY = "a".repeat(64);

function createVault(key?: string): ProjectDatabaseCredentialVault {
  return new ProjectDatabaseCredentialVault({
    get: (name: string) =>
      name === "DATA_PLANE_CREDENTIALS_KEY" ? key : undefined,
  } as unknown as ConfigService);
}

describe("ProjectDatabaseCredentialVault", () => {
  it("encrypts project passwords and decrypts them only for the same project", () => {
    const vault = createVault(KEY);
    const first = vault.encrypt(PROJECT_ID, "random-runtime-password");
    const second = vault.encrypt(PROJECT_ID, "random-runtime-password");

    expect(vault.isConfigured).toBe(true);
    expect(first.ciphertext.toString("utf8")).not.toBe("random-runtime-password");
    expect(first.nonce).not.toEqual(second.nonce);
    expect(vault.decrypt(PROJECT_ID, first)).toBe("random-runtime-password");
    expect(() =>
      vault.decrypt("423e4567-e89b-42d3-a456-426614174000", first),
    ).toThrow("Project database credential could not be decrypted");
  });

  it("rejects ciphertext whose authentication tag was modified", () => {
    const vault = createVault(KEY);
    const encrypted = vault.encrypt(PROJECT_ID, "runtime-password");
    encrypted.authenticationTag = Buffer.alloc(16);

    expect(() => vault.decrypt(PROJECT_ID, encrypted)).toThrow(
      "Project database credential could not be decrypted",
    );
  });

  it("fails closed when encryption is not configured", () => {
    const vault = createVault();

    expect(vault.isConfigured).toBe(false);
    expect(() => vault.encrypt(PROJECT_ID, "runtime-password")).toThrow(
      "Project database credential encryption is not configured",
    );
    expect(() =>
      vault.decrypt(PROJECT_ID, {
        version: 1,
        nonce: Buffer.alloc(12),
        ciphertext: Buffer.from("ciphertext"),
        authenticationTag: Buffer.alloc(16),
      }),
    ).toThrow("Project database credential encryption is not configured");
  });
});
