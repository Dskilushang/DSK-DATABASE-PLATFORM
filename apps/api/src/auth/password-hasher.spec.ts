import { PasswordHasher } from "./password-hasher";

describe("PasswordHasher", () => {
  const passwords = new PasswordHasher();

  it("hashes passwords with a unique salt and verifies them", async () => {
    const first = await passwords.hash("correct horse battery staple");
    const second = await passwords.hash("correct horse battery staple");

    expect(first).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(first).not.toBe(second);
    await expect(
      passwords.verify("correct horse battery staple", first),
    ).resolves.toBe(true);
    await expect(
      passwords.verify("incorrect horse battery staple", first),
    ).resolves.toBe(false);
  });

  it.each([
    "",
    "short",
    "scrypt$1$8$1$not-base64$not-base64",
    `scrypt$32768$8$1$${"!".repeat(22)}$${"!".repeat(43)}`,
  ])("rejects malformed or unsupported stored hashes safely", async (hash) => {
    await expect(
      passwords.verify("a sufficiently long password", hash),
    ).resolves.toBe(false);
  });

  it("uses a valid dummy hash for missing credentials", async () => {
    await expect(
      passwords.verifyOrDummy("correct horse battery staple", null),
    ).resolves.toBe(false);
  });

  it("enforces the password policy before hashing", async () => {
    await expect(passwords.hash("too-short")).rejects.toThrow(
      "Password does not meet the configured length policy",
    );
  });
});
