import { createHash } from "node:crypto";
import {
  createDskToken,
  hashDskToken,
  hashRateLimitSubject,
  isDskAccessToken,
  isDskToken,
  isValidDskToken,
} from "./auth-token";

describe("DSK auth tokens", () => {
  it.each([
    ["access", "dsk_at_"],
    ["refresh", "dsk_rt_"],
    ["verify", "dsk_vf_"],
    ["password", "dsk_pw_"],
  ] as const)("creates an opaque 256-bit %s token", (kind, prefix) => {
    const token = createDskToken(kind);

    expect(token).toMatch(new RegExp(`^${prefix}[A-Za-z0-9_-]{43}$`));
    expect(isDskToken(token)).toBe(true);
    expect(isValidDskToken(token, kind)).toBe(true);
    expect(isValidDskToken(token, "access")).toBe(kind === "access");
    expect(isDskAccessToken(token)).toBe(kind === "access");
  });

  it("stores only deterministic SHA-256 hashes, not the raw token or subject", () => {
    const token = "dsk_at_" + "A".repeat(43);
    const expectedTokenHash = createHash("sha256").update(token).digest();
    const expectedSubjectHash = createHash("sha256")
      .update("person@example.test")
      .digest();

    expect(hashDskToken(token)).toEqual(expectedTokenHash);
    expect(hashDskToken(token).toString("utf8")).not.toContain(token);
    expect(hashRateLimitSubject("person@example.test")).toEqual(
      expectedSubjectHash,
    );
    expect(isDskToken("access-token")).toBe(false);
    expect(isValidDskToken(token, "refresh")).toBe(false);
    expect(isValidDskToken(`${token}x`, "access")).toBe(false);
  });
});
