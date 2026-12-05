import { describe, expect, it } from "vitest";
import { hashPassword, passwordProblem, verifyPassword } from "./password.js";

describe("пароль удалённого доступа", () => {
  it("проверяет правильный пароль и отклоняет неправильный", async () => {
    const hash = await hashPassword("a long enough passphrase");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("passphrase");
    await expect(verifyPassword("a long enough passphrase", hash)).resolves.toBe(true);
    await expect(verifyPassword("a long enough passphrasf", hash)).resolves.toBe(false);
  });

  it("отклоняет повреждённый хеш", async () => {
    await expect(verifyPassword("anything", "scrypt$1$2")).resolves.toBe(false);
    await expect(
      verifyPassword("anything", "scrypt$1073741824$8$1$AAAA$AAAA"),
    ).resolves.toBe(false);
  });

  it("требует длинный и не однообразный пароль", () => {
    expect(passwordProblem("short")).not.toBeNull();
    expect(passwordProblem("aaaaaaaaaaaaaaaa")).not.toBeNull();
    expect(passwordProblem("a long enough passphrase")).toBeNull();
  });
});
