import { execHostFileCallback } from "@pult/process-utils";

const SECURITY_PATH = "/usr/bin/security";
const COMMAND_TIMEOUT_MS = 10_000;
const ITEM_NOT_FOUND_EXIT_CODE = 44;
const SECURITY_LINE_LIMIT_BYTES = 4096;
const NAME_PATTERN = /^[A-Za-z0-9 ._-]+$/;

export type KeychainCommandRunner = (
  args: readonly string[],
  stdin: string | null,
  timeoutMs?: number,
) => Promise<{ exitCode: number | null; stdout: string; stderr: string }>;

export class KeychainError extends Error {}

export interface KeychainStore {
  read(service: string, account: string): Promise<string | null>;
  write(service: string, account: string, secret: string): Promise<void>;
  remove(service: string, account: string): Promise<void>;
}

export const runSecurity: KeychainCommandRunner = (
  args,
  stdin,
  timeoutMs = COMMAND_TIMEOUT_MS,
) =>
  new Promise((resolve) => {
    const child = execHostFileCallback(
      SECURITY_PATH,
      args,
      { encoding: "utf8", timeout: timeoutMs },
      (error, stdout, stderr) => {
        const exitCode = !error
          ? 0
          : typeof error.code === "number"
            ? error.code
            : null;
        resolve({ exitCode, stdout, stderr });
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(stdin ?? "");
  });

function assertNames(service: string, account: string): void {
  if (!NAME_PATTERN.test(service) || !NAME_PATTERN.test(account))
    throw new KeychainError("Unsupported Keychain service or account name");
}

function commandError(action: string, exitCode: number | null): KeychainError {
  return new KeychainError(
    exitCode === null
      ? `Keychain ${action} did not finish`
      : `Keychain ${action} failed with exit code ${exitCode}`,
  );
}

export function createKeychainStore(
  options: { run?: KeychainCommandRunner } = {},
): KeychainStore {
  const run = options.run ?? runSecurity;

  async function read(
    service: string,
    account: string,
  ): Promise<string | null> {
    assertNames(service, account);
    const result = await run(
      ["find-generic-password", "-w", "-s", service, "-a", account],
      null,
    );
    if (result.exitCode === ITEM_NOT_FOUND_EXIT_CODE) return null;
    if (result.exitCode !== 0) throw commandError("read", result.exitCode);
    return Buffer.from(result.stdout.trim(), "base64").toString("utf8");
  }

  return {
    read,
    async write(service, account, secret) {
      assertNames(service, account);
      const encoded = Buffer.from(secret, "utf8").toString("base64");
      const hex = Buffer.from(encoded).toString("hex");
      const line = `add-generic-password -U -s "${service}" -a "${account}" -X ${hex}\n`;
      if (Buffer.byteLength(line) > SECURITY_LINE_LIMIT_BYTES)
        throw new KeychainError("Secret is too long for the Keychain");
      const result = await run(["-i"], line);
      if (result.exitCode !== 0) throw commandError("write", result.exitCode);
      if ((await read(service, account)) !== secret)
        throw new KeychainError("Keychain did not store the secret");
    },
    async remove(service, account) {
      assertNames(service, account);
      const result = await run(
        ["delete-generic-password", "-s", service, "-a", account],
        null,
      );
      if (result.exitCode !== 0 && result.exitCode !== ITEM_NOT_FOUND_EXIT_CODE)
        throw commandError("removal", result.exitCode);
    },
  };
}
