import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Source } from "../contract.js";
import { SourceRequestError } from "./gitlab-client.js";

export const KEYCHAIN_TIMEOUT_MS = 10_000;

export type CommandRunner = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<{ stdout: string }>;

export interface CredentialStore {
  readToken(source: Source): Promise<string>;
  hasStoredToken(sourceId: string): Promise<boolean>;
  setToken(sourceId: string, token: string): Promise<void>;
  deleteToken(sourceId: string): Promise<void>;
}

const tokenFileSchema = z.record(z.string(), z.string());

function credentialsError(message: string): SourceRequestError {
  return new SourceRequestError("credentials", message, null);
}

export function createCredentialStore(options: {
  directory: () => string;
  runCommand: CommandRunner;
  platform: NodeJS.Platform;
}): CredentialStore {
  function tokensPath(): string {
    return join(options.directory(), "secrets", "tokens.json");
  }

  async function readTokens(): Promise<Record<string, string>> {
    let raw: string;
    try {
      raw = await readFile(tokensPath(), "utf8");
    } catch {
      return {};
    }
    try {
      const parsed = tokenFileSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : {};
    } catch {
      return {};
    }
  }

  async function writeTokens(tokens: Record<string, string>): Promise<void> {
    const directory = join(options.directory(), "secrets");
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700);
    const target = tokensPath();
    const temporary = `${target}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(tokens), { mode: 0o600 });
    await chmod(temporary, 0o600);
    await rename(temporary, target);
  }

  async function readKeychain(
    service: string,
    account: string | null,
  ): Promise<string> {
    if (options.platform !== "darwin")
      throw credentialsError(
        "macOS Keychain is only available when the Pult server runs on a Mac. Store a token instead.",
      );
    const args = ["find-generic-password", "-s", service];
    if (account !== null) args.push("-a", account);
    args.push("-w");
    let stdout: string;
    try {
      ({ stdout } = await options.runCommand("security", args, {
        timeoutMs: KEYCHAIN_TIMEOUT_MS,
      }));
    } catch {
      throw credentialsError(
        `No readable Keychain item for service "${service}"${account === null ? "" : ` and account "${account}"`} on the machine running Pult.`,
      );
    }
    const token = stdout.replace(/\r?\n$/, "");
    if (token.trim().length === 0)
      throw credentialsError(
        `The Keychain item for service "${service}" is empty.`,
      );
    return token;
  }

  return {
    async readToken(source) {
      if (source.auth.mode === "keychain")
        return readKeychain(source.auth.service, source.auth.account);
      const token = (await readTokens())[source.id];
      if (token === undefined || token.length === 0)
        throw credentialsError(
          "No token is stored for this source. Add one in Settings → MR dashboard.",
        );
      return token;
    },
    async hasStoredToken(sourceId) {
      const token = (await readTokens())[sourceId];
      return token !== undefined && token.length > 0;
    },
    async setToken(sourceId, token) {
      const tokens = await readTokens();
      tokens[sourceId] = token;
      await writeTokens(tokens);
    },
    async deleteToken(sourceId) {
      const tokens = await readTokens();
      if (!(sourceId in tokens)) return;
      delete tokens[sourceId];
      await writeTokens(tokens);
    },
  };
}
