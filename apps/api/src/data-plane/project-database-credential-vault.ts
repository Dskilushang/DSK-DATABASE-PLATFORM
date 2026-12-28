import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

const CREDENTIAL_KEY_BYTES = 32;
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const CREDENTIAL_VERSION = 1;

export interface EncryptedProjectDatabaseCredential {
  version: number;
  nonce: Buffer;
  ciphertext: Buffer;
  authenticationTag: Buffer;
}

function associatedData(projectId: string, version: number): Buffer {
  return Buffer.from(`dsk-project-database-credential:${version}:${projectId}`, "utf8");
}

@Injectable()
export class ProjectDatabaseCredentialVault {
  private readonly key: Buffer | undefined;

  constructor(config: ConfigService) {
    const configuredKey = config.get<string>("DATA_PLANE_CREDENTIALS_KEY");
    if (configuredKey) {
      this.key = Buffer.from(configuredKey, "hex");
    }
  }

  get isConfigured(): boolean {
    return this.key?.length === CREDENTIAL_KEY_BYTES;
  }

  encrypt(
    projectId: string,
    password: string,
  ): EncryptedProjectDatabaseCredential {
    const key = this.requireKey();
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(associatedData(projectId, CREDENTIAL_VERSION));
    const ciphertext = Buffer.concat([
      cipher.update(password, "utf8"),
      cipher.final(),
    ]);

    return {
      version: CREDENTIAL_VERSION,
      nonce,
      ciphertext,
      authenticationTag: cipher.getAuthTag(),
    };
  }

  decrypt(
    projectId: string,
    credential: EncryptedProjectDatabaseCredential,
  ): string {
    const key = this.requireKey();
    if (
      credential.version !== CREDENTIAL_VERSION ||
      credential.nonce.length !== NONCE_BYTES ||
      credential.authenticationTag.length !== AUTH_TAG_BYTES ||
      credential.ciphertext.length === 0
    ) {
      throw new Error("Project database credential is not in a supported format");
    }

    try {
      const decipher = createDecipheriv("aes-256-gcm", key, credential.nonce);
      decipher.setAAD(associatedData(projectId, credential.version));
      decipher.setAuthTag(credential.authenticationTag);
      return Buffer.concat([
        decipher.update(credential.ciphertext),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      throw new Error("Project database credential could not be decrypted");
    }
  }

  private requireKey(): Buffer {
    if (!this.isConfigured || !this.key) {
      throw new Error("Project database credential encryption is not configured");
    }
    return this.key;
  }
}
