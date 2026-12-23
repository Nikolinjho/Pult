import { Command } from "commander";
import type {
  PultSdk,
  RemoteAccessAuditEntry,
  RemoteAccessDevice,
  RemoteAccessStatus,
} from "@pult/sdk";
import { action } from "../action.js";
import { CliUsageError } from "../cli-usage-error.js";
import { createCliPultSdk } from "../client.js";
import { outputJson } from "../command-result.js";
import { columnWidths, printBorderlessTable } from "../table.js";

interface JsonOptions {
  json?: boolean;
}

interface PasswordSetOptions extends JsonOptions {
  stdin?: boolean;
}

interface AuditOptions extends JsonOptions {
  limit?: string;
}

function time(value: number | null): string {
  return value === null ? "-" : new Date(value).toLocaleString();
}

export function formatRemoteAccessStatus(status: RemoteAccessStatus): string {
  const lines = [
    `Remote access: ${status.enabled ? "on" : "off"}`,
    `  sign-in gate: ${status.gateActive ? "active" : status.enabled ? "not ready" : "off"}`,
    `  password: ${status.passwordSet ? "set" : "not set"}`,
    `  passkeys: ${status.passkeyCount}`,
  ];
  if (status.ingressUrl !== null) {
    lines.push(`  listener: ${status.ingressUrl}`);
  }
  for (const origin of status.publicOrigins) {
    lines.push(`  public address: ${origin.origin} (${origin.providerId})`);
  }
  if (status.pendingCount > 0) {
    lines.push(
      `  waiting for approval: ${status.pendingCount} (pult remote devices)`,
    );
  }
  if (status.lockedUntil !== null) {
    lines.push(
      `  sign-in locked until ${time(status.lockedUntil)} (pult remote unlock)`,
    );
  }
  if (status.enabled && !status.signInConfigured) {
    lines.push(
      "  No password or passkey. Sign a device in with `pult remote sign-in-link`, or set a password with `pult remote password set`.",
    );
  }
  return lines.join("\n");
}

function printDevices(devices: RemoteAccessDevice[]): void {
  if (devices.length === 0) {
    console.log("No devices have asked for access.");
    return;
  }
  const rows = devices.map((device) => [
    device.id,
    device.label,
    device.status,
    device.approvalCode ?? "",
    String(device.passkeyCount),
    time(device.lastSeenAt),
  ]);
  const head = ["ID", "Device", "Status", "Code", "Passkeys", "Last seen"];
  printBorderlessTable(
    { head, colWidths: columnWidths([head, ...rows], [4, 6, 6, 4, 8, 9]) },
    rows,
  );
}

function printAudit(entries: RemoteAccessAuditEntry[]): void {
  if (entries.length === 0) {
    console.log("No sign-in activity yet.");
    return;
  }
  for (const entry of entries) {
    const parts = [time(entry.at), entry.event];
    if (entry.deviceId !== null) parts.push(entry.deviceId);
    if (entry.ip !== null) parts.push(entry.ip);
    if (entry.detail !== null) parts.push(entry.detail);
    console.log(parts.join("  "));
  }
}

async function resolveDevice(
  sdk: PultSdk,
  target: string,
): Promise<RemoteAccessDevice> {
  const { devices } = await sdk.remoteAccess.devices();
  const normalized = target.replace(/\s+/gu, "");
  const match = devices.find(
    (device) =>
      device.id === target ||
      (device.approvalCode !== null && device.approvalCode === normalized),
  );
  if (match === undefined) {
    throw new CliUsageError({
      code: "not_found",
      hint: "List devices with `pult remote devices`.",
      message: `No device matches '${target}'.`,
    });
  }
  return match;
}

async function readPassword(fromStdin: boolean): Promise<string> {
  const stdin = process.stdin;
  if (fromStdin || !stdin.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of stdin) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    }
    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/u, "");
  }
  const ask = (prompt: string) =>
    new Promise<string>((resolve, reject) => {
      process.stderr.write(prompt);
      stdin.setRawMode(true);
      stdin.resume();
      let value = "";
      const onData = (data: Buffer) => {
        for (const char of data.toString("utf8")) {
          if (char === "\r" || char === "\n") {
            cleanup();
            process.stderr.write("\n");
            resolve(value);
            return;
          }
          if (char === "\u0003") {
            cleanup();
            reject(new Error("Cancelled"));
            return;
          }
          if (char === "\u007f") value = value.slice(0, -1);
          else value += char;
        }
      };
      const cleanup = () => {
        stdin.off("data", onData);
        stdin.setRawMode(false);
        stdin.pause();
      };
      stdin.on("data", onData);
    });
  const first = await ask("New remote access password: ");
  const second = await ask("Repeat password: ");
  if (first !== second) {
    throw new CliUsageError({
      code: "invalid_value",
      hint: null,
      message: "The passwords don't match.",
    });
  }
  return first;
}

export function registerRemoteCommands(
  program: Command,
  getUrl: () => string,
): void {
  const remote = program
    .command("remote")
    .description(
      "Remote access: sign-in gate, devices, password and passkeys for opening Pult from other devices (for example through Tailscale Funnel)",
    );
  const sdk = () => createCliPultSdk(getUrl());
  const printStatus = (opts: JsonOptions, status: RemoteAccessStatus) => {
    if (outputJson(opts, status)) return;
    console.log(formatRemoteAccessStatus(status));
  };

  remote
    .command("status")
    .description("Show whether remote access and its sign-in gate are active")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        printStatus(opts, await sdk().remoteAccess.status());
      }),
    );
  remote
    .command("enable")
    .description(
      "Start the remote access listener. Every request through it must sign in",
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        printStatus(opts, await sdk().remoteAccess.setEnabled({ enabled: true }));
      }),
    );
  remote
    .command("disable")
    .description(
      "Stop the remote access listener. Public routes such as Tailscale Funnel stop reaching Pult",
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        printStatus(
          opts,
          await sdk().remoteAccess.setEnabled({ enabled: false }),
        );
      }),
    );

  remote
    .command("sign-in-link")
    .description(
      "Create a one-time link that signs a device in without a password. Anyone who opens it first gets full access",
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        const link = await sdk().remoteAccess.createSignInLink();
        if (outputJson(opts, link)) return;
        console.log(
          `${link.url}\nWorks once, until ${new Date(link.expiresAt).toLocaleTimeString()}. Show it as a QR code: pult tailscale qr`,
        );
      }),
    );
  remote
    .command("devices")
    .description("List devices that asked for or were given access")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        const result = await sdk().remoteAccess.devices();
        if (outputJson(opts, result)) return;
        printDevices(result.devices);
      }),
    );
  for (const [name, verb, description] of [
    ["approve", "approveDevice", "Allow a waiting device (by ID or the code it shows)"],
    ["deny", "denyDevice", "Refuse a waiting device (by ID or the code it shows)"],
    ["revoke", "revokeDevice", "Sign a device out and remove its passkeys"],
  ] as const) {
    remote
      .command(`${name} <device>`)
      .description(description)
      .option("--json", "Print machine-readable JSON output")
      .action(
        action(async (target: string, opts: JsonOptions) => {
          const client = sdk();
          const device = await resolveDevice(client, target);
          const result = await client.remoteAccess[verb]({
            deviceId: device.id,
          });
          if (outputJson(opts, result)) return;
          console.log(`${result.label}: ${result.status}`);
        }),
      );
  }

  const password = remote
    .command("password")
    .description("Manage the remote sign-in password (set only from this machine)");
  password
    .command("set")
    .description(
      "Set the remote sign-in password. Prompts on a terminal, or reads stdin",
    )
    .option("--stdin", "Read the password from stdin")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: PasswordSetOptions) => {
        const value = await readPassword(opts.stdin === true);
        printStatus(
          opts,
          await sdk().remoteAccess.setPassword({ password: value }),
        );
      }),
    );
  password
    .command("clear")
    .description("Remove the password; only passkeys can sign in afterwards")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        printStatus(opts, await sdk().remoteAccess.clearPassword());
      }),
    );

  const passkey = remote
    .command("passkey")
    .description(
      "List or remove passkeys. Add one from the device itself after it signs in",
    );
  passkey
    .command("list")
    .description("List registered passkeys")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        const result = await sdk().remoteAccess.passkeys();
        if (outputJson(opts, result)) return;
        if (result.passkeys.length === 0) {
          console.log(
            "No passkeys. Sign in from the device, then choose “Use Face ID next time”.",
          );
          return;
        }
        for (const entry of result.passkeys) {
          console.log(
            `${entry.credentialId}  ${entry.deviceLabel}  added ${time(entry.createdAt)}  last used ${time(entry.lastUsedAt)}`,
          );
        }
      }),
    );
  passkey
    .command("remove <credentialId>")
    .description("Remove a passkey")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (credentialId: string, opts: JsonOptions) => {
        printStatus(
          opts,
          await sdk().remoteAccess.removePasskey({ credentialId }),
        );
      }),
    );

  remote
    .command("audit")
    .description("Show recent sign-ins, approvals and denied requests")
    .option("--limit <count>", "Number of entries", "50")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: AuditOptions) => {
        const limit = Number(opts.limit ?? "50");
        if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
          throw new CliUsageError({
            code: "invalid_value",
            hint: null,
            message: "--limit must be a whole number from 1 to 500.",
          });
        }
        const result = await sdk().remoteAccess.audit({ limit });
        if (outputJson(opts, result)) return;
        printAudit(result.entries);
      }),
    );
  remote
    .command("unlock")
    .description("Lift the sign-in lockout after too many failed attempts")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (opts: JsonOptions) => {
        printStatus(opts, await sdk().remoteAccess.unlock());
      }),
    );
}
