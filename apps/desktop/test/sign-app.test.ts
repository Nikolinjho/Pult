import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { SIGNING_CERTIFICATE, signApp } from "../scripts/sign-app.mjs";

function keychain(...rows: string[]) {
  return vi.fn(async (_file: string, _args: string[]) => ({
    stdout: rows.join("\n"),
  }));
}

it("подписывает приложение сертификатом Pult, даже если macOS ему не доверяет", async () => {
  const execute = keychain(
    `  1) ${"A".repeat(40)} "Example Signing"`,
    `  2) ${SIGNING_CERTIFICATE} "Pult Signing" (CSSMERR_TP_NOT_TRUSTED)`,
  );
  await expect(signApp("/example/Pult.app", execute)).resolves.toBe(true);
  expect(execute.mock.calls[1]?.[1]).toEqual(
    expect.arrayContaining(["--sign", SIGNING_CERTIFICATE, "runtime"]),
  );
});

it("без сертификата Pult не берёт чужой и оставляет подпись сборки", async () => {
  const execute = keychain(`  1) ${"A".repeat(40)} "Pult Signing"`);
  await expect(signApp("/example/Pult.app", execute)).resolves.toBe(false);
  expect(execute).toHaveBeenCalledTimes(1);
});

it("CI выпускает только сборки с тем же сертификатом", async () => {
  const workflow = await readFile(
    resolve(process.cwd(), "../../.github/workflows/release-candidate.yml"),
    "utf8",
  );
  expect(workflow).toContain(`certificate leaf = H"${SIGNING_CERTIFICATE}"`);
});
