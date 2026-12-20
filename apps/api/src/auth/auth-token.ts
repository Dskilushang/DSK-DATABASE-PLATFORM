import { createHash, randomBytes } from "node:crypto";

export type DskTokenKind = "access" | "refresh" | "verify" | "password";

const TOKEN_PREFIXES: Record<DskTokenKind, string> = {
  access: "dsk_at_",
  refresh: "dsk_rt_",
  verify: "dsk_vf_",
  password: "dsk_pw_",
};
const TOKEN_PATTERN = /^dsk_(?:at|rt|vf|pw)_[A-Za-z0-9_-]{43}$/;

export function createDskToken(kind: DskTokenKind): string {
  return `${TOKEN_PREFIXES[kind]}${randomBytes(32).toString("base64url")}`;
}

export function isDskToken(token: string): boolean {
  return token.startsWith("dsk_");
}

export function isDskAccessToken(token: string): boolean {
  return token.startsWith(TOKEN_PREFIXES.access);
}

export function hashDskToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export function isValidDskToken(token: string, kind: DskTokenKind): boolean {
  if (!TOKEN_PATTERN.test(token)) return false;
  return token.startsWith(TOKEN_PREFIXES[kind]);
}

export function hashRateLimitSubject(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}
