import {
  KeychainError,
  runSecurity,
  type KeychainCommandRunner,
} from "./keychain.js";

const ACCESS_PROMPT_TIMEOUT_MS = 120_000;
const SITE_PROTOCOLS = { "https:": "htps", "http:": "http" } as const;
const DEFAULT_PORTS = { "https:": 443, "http:": 80 } as const;

type SiteProtocol = keyof typeof SITE_PROTOCOLS;

export interface KeychainItem {
  kind: "generic" | "internet";
  service: string;
  name: string;
  username: string;
}

export interface KeychainItems {
  find(url: URL): Promise<KeychainItem | null>;
  readPassword(item: KeychainItem): Promise<string>;
}

function isSiteProtocol(protocol: string): protocol is SiteProtocol {
  return Object.hasOwn(SITE_PROTOCOLS, protocol);
}

function parseValue(text: string): string | null {
  const hex = /^0x([0-9A-F]+)(?:\s|$)/.exec(text)?.[1];
  if (hex !== undefined) return Buffer.from(hex, "hex").toString("utf8");
  return /^"(.*)"$/.exec(text)?.[1] ?? null;
}

function attribute(output: string, key: string): string {
  const line = output
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(key));
  return line?.slice(line.indexOf("=") + 1) ?? "";
}

function matchesSite(
  output: string,
  url: URL,
  protocol: SiteProtocol,
): boolean {
  const itemProtocol = (parseValue(attribute(output, '"ptcl"')) ?? "")
    .replaceAll("\0", "")
    .trim();
  if (itemProtocol !== "" && itemProtocol !== SITE_PROTOCOLS[protocol])
    return false;
  const port = Number.parseInt(attribute(output, '"port"'), 16) || 0;
  return port === 0 || port === (Number(url.port) || DEFAULT_PORTS[protocol]);
}

export function createKeychainItems(
  options: { run?: KeychainCommandRunner } = {},
): KeychainItems {
  const run = options.run ?? runSecurity;

  return {
    async find(url) {
      const { protocol } = url;
      if (!isSiteProtocol(protocol)) return null;

      const lookUp = async (
        kind: KeychainItem["kind"],
        service: string,
        filter: readonly string[] = [],
      ): Promise<KeychainItem | null> => {
        const { exitCode, stdout } = await run(
          [`find-${kind}-password`, "-s", service, ...filter],
          null,
        );
        if (exitCode !== 0) return null;
        if (kind === "internet" && !matchesSite(stdout, url, protocol))
          return null;
        return {
          kind,
          service,
          name: parseValue(attribute(stdout, "0x00000007")) || service,
          username: parseValue(attribute(stdout, '"acct"')) ?? "",
        };
      };

      const names = new Set([
        url.origin,
        `${url.origin}/`,
        url.host,
        url.hostname,
      ]);
      const found = await Promise.all([
        lookUp("internet", url.hostname, ["-r", SITE_PROTOCOLS[protocol]]),
        ...[...names].map((name) => lookUp("generic", name)),
        lookUp("internet", url.hostname),
      ]);
      return found.find((item) => item !== null) ?? null;
    },
    async readPassword({ kind, service, username }) {
      const { exitCode, stderr } = await run(
        [
          `find-${kind}-password`,
          "-g",
          "-s",
          service,
          ...(username === "" ? [] : ["-a", username]),
        ],
        null,
        ACCESS_PROMPT_TIMEOUT_MS,
      );
      const line = stderr
        .split("\n")
        .find((entry) => entry.startsWith("password: "));
      const password =
        exitCode === 0 && line !== undefined
          ? parseValue(line.slice("password: ".length))
          : null;
      if (!password)
        throw new KeychainError("Could not read the password from Keychain");
      return password;
    },
  };
}
