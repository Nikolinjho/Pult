import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Source } from "../contract";
import { createCredentialStore, type CommandRunner } from "./credentials";

let directory: string;
let calls: { file: string; args: readonly string[] }[];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "mr-dashboard-credentials-"));
  calls = [];
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function store(
  runCommand: CommandRunner,
  platform: NodeJS.Platform = "darwin",
) {
  return createCredentialStore({
    directory: () => directory,
    runCommand: async (file, args, options) => {
      calls.push({ file, args });
      return runCommand(file, args, options);
    },
    platform,
  });
}

const tokenSource: Source = {
  id: "src_a",
  kind: "gitlab",
  host: "https://gitlab.example.com",
  auth: { mode: "token" },
};

const keychainSource: Source = {
  id: "src_b",
  kind: "gitlab",
  host: "https://gitlab.example.com",
  auth: { mode: "keychain", service: "gitlab-token", account: "dev-a" },
};

describe("хранилище токенов", () => {
  it("хранит токен в файле с правами 0600 и читает его обратно", async () => {
    const credentials = store(async () => ({ stdout: "" }));
    await credentials.setToken("src_a", "secret-value");
    await expect(credentials.readToken(tokenSource)).resolves.toBe(
      "secret-value",
    );
    await expect(credentials.hasStoredToken("src_a")).resolves.toBe(true);
    const mode =
      statSync(join(directory, "secrets", "tokens.json")).mode & 0o777;
    expect(mode).toBe(0o600);
    await credentials.deleteToken("src_a");
    await expect(credentials.hasStoredToken("src_a")).resolves.toBe(false);
  });

  it("сообщает о проблеме с учётными данными, когда токена нет", async () => {
    const credentials = store(async () => ({ stdout: "" }));
    await expect(credentials.readToken(tokenSource)).rejects.toMatchObject({
      kind: "credentials",
    });
  });

  it("читает токен из Keychain по сервису и аккаунту без токена в аргументах", async () => {
    const credentials = store(async () => ({ stdout: "keychain-secret\n" }));
    await expect(credentials.readToken(keychainSource)).resolves.toBe(
      "keychain-secret",
    );
    expect(calls).toEqual([
      {
        file: "security",
        args: [
          "find-generic-password",
          "-s",
          "gitlab-token",
          "-a",
          "dev-a",
          "-w",
        ],
      },
    ]);
  });

  it("не раскрывает вывод security при ошибке Keychain", async () => {
    const credentials = store(async () => {
      throw new Error("security: SecKeychainSearchCopyNext: item not found");
    });
    const error = await credentials
      .readToken(keychainSource)
      .catch((cause: unknown) => cause);
    expect(error).toMatchObject({ kind: "credentials" });
    expect(String((error as Error).message)).toContain(
      'service "gitlab-token"',
    );
  });

  it("не обращается к Keychain вне macOS", async () => {
    const credentials = store(async () => ({ stdout: "x" }), "linux");
    await expect(credentials.readToken(keychainSource)).rejects.toMatchObject({
      kind: "credentials",
    });
    expect(calls).toEqual([]);
  });
});
