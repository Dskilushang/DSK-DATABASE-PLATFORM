import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Injectable } from "@nestjs/common";

const SCRYPT_COST = 1 << 15;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const MAX_MEMORY_BYTES = 64 * 1024 * 1024;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;
const MAX_PASSWORD_BYTES = 1024;

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      KEY_BYTES,
      {
        N: SCRYPT_COST,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION,
        maxmem: MAX_MEMORY_BYTES,
      },
      (error, derivedKey) => {
        if (error) reject(error);
        else resolve(derivedKey);
      },
    );
  });
}

function isPasswordWithinLimits(password: string): boolean {
  return (
    password.length >= MIN_PASSWORD_LENGTH &&
    password.length <= MAX_PASSWORD_LENGTH &&
    Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_BYTES
  );
}

@Injectable()
export class PasswordHasher {
  private readonly dummyHash = this.hash(randomBytes(32).toString("base64url"));

  async hash(password: string): Promise<string> {
    if (!isPasswordWithinLimits(password)) {
      throw new Error("Password does not meet the configured length policy");
    }
    const salt = randomBytes(SALT_BYTES);
    const derivedKey = await deriveKey(password, salt);
    return [
      "scrypt",
      SCRYPT_COST,
      SCRYPT_BLOCK_SIZE,
      SCRYPT_PARALLELIZATION,
      salt.toString("base64url"),
      derivedKey.toString("base64url"),
    ].join("$");
  }

  async verify(password: string, encodedHash: string): Promise<boolean> {
    if (
      typeof password !== "string" ||
      password.length > MAX_PASSWORD_LENGTH ||
      Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
    ) {
      return false;
    }

    const parts = encodedHash.split("$");
    if (
      parts.length !== 6 ||
      parts[0] !== "scrypt" ||
      Number(parts[1]) !== SCRYPT_COST ||
      Number(parts[2]) !== SCRYPT_BLOCK_SIZE ||
      Number(parts[3]) !== SCRYPT_PARALLELIZATION
    ) {
      return false;
    }

    const saltPart = parts[4];
    const keyPart = parts[5];
    if (!saltPart || !keyPart) return false;
    const salt = Buffer.from(saltPart, "base64url");
    const expected = Buffer.from(keyPart, "base64url");
    if (
      salt.length !== SALT_BYTES ||
      expected.length !== KEY_BYTES ||
      salt.toString("base64url") !== saltPart ||
      expected.toString("base64url") !== keyPart
    ) {
      return false;
    }

    const actual = await deriveKey(password, salt);
    return timingSafeEqual(actual, expected);
  }

  async verifyOrDummy(
    password: string,
    encodedHash: string | null,
  ): Promise<boolean> {
    if (encodedHash) return this.verify(password, encodedHash);
    return this.verify(password, await this.dummyHash);
  }
}
