import {
  PluginCliError,
  cliCommand,
  defineCli,
  type PultPluginApi,
  type PluginCliResult,
} from "@pult/plugin-sdk";
import { renderANSI } from "uqr";
import { phoneQr } from "./phone-qr.js";
import type { TailscaleControls } from "./rpc.js";
import type { TailscaleStatus } from "./types.js";

const DESCRIPTION = [
  "Reach Pult privately at https://<machine>.<tailnet>.ts.net through Tailscale Serve.",
  "The tailnet is the access boundary: only devices on your tailnet that its ACLs allow can reach the address.",
  "",
  "`pult tailscale connect` connects Tailscale and sets up Serve after sign-in. On macOS with the Homebrew CLI, Pult can start a private userspace service.",
  "The managed service keeps its session in memory. Sign in again after quitting Pult or reloading this plugin.",
  "`pult tailscale setup` runs `tailscale serve --bg --https=443 <Pult's loopback URL>` on the server's machine,",
  "or uses Pult's own port (https://<machine>.<tailnet>.ts.net:<Pult port>) when another service already has 443.",
  "It never replaces someone else's Serve mapping or shadows a service already listening on the tailnet address.",
  "A Serve mapping you made yourself that points at Pult is adopted as it is.",
  "`pult tailscale qr` prints a QR code and address after verifying that private HTTPS reaches this server.",
  "`pult tailscale teardown` removes only the mapping Pult created.",
  "Tailscale must be installed, signed in, with MagicDNS and HTTPS certificates on in the tailnet.",
].join("\n");

const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

const STATE_TEXT: Record<TailscaleStatus["state"], string> = {
  "not-installed": "not installed",
  "not-running": "not running",
  "logged-out": "signed out",
  "needs-approval": "waiting for approval",
  "needs-magicdns": "MagicDNS is off",
  "needs-https": "HTTPS certificates are off",
  "not-served": "not set up",
  conflict: "Serve ports in use",
  served: "serving Pult",
  error: "error",
};

export function formatStatus(status: TailscaleStatus): string {
  const state =
    status.state !== "served"
      ? STATE_TEXT[status.state]
      : status.https?.result === "other-server"
        ? "set up, but reaches a different Pult server"
        : status.https?.result === "no-answer"
          ? "set up, but not answering"
          : status.serve?.funnel === true
            ? "public on the internet (Funnel is on)"
            : STATE_TEXT.served;
  const lines = [`Tailscale: ${state}`];
  if (status.serve !== null) {
    lines.push(
      `  address: ${status.serve.url}${status.serve.owner === "adopted" ? "  (set up outside Pult; adopted)" : ""}`,
    );
  }
  if (status.https !== null) {
    lines.push(
      `  https: ${status.https.result === "ok" ? "ok" : `failing (${status.https.error ?? "unknown error"})`}`,
    );
  }
  if (status.message !== null) {
    lines.push(
      `  ${status.message}${status.adminUrl === null ? "" : `: ${status.adminUrl}`}`,
    );
  }
  if (status.dnsName !== null) lines.push(`  machine: ${status.dnsName}`);
  if (status.tailnet !== null) lines.push(`  tailnet: ${status.tailnet}`);
  if (status.managed)
    lines.push(
      "  Runs while Pult is open. Sign in again after quitting Pult or reloading this plugin.",
    );
  lines.push(`  forwards to: ${status.target}`);
  if (status.cliPath !== null) {
    lines.push(
      `  cli: ${status.cliPath}${status.version === null ? "" : ` (${status.version})`}`,
    );
  }
  return lines.join("\n");
}

function asJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function attempt(
  work: () => Promise<PluginCliResult>,
): Promise<PluginCliResult> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PluginCliError) throw error;
    throw new PluginCliError(
      error instanceof Error ? error.message : String(error),
      { code: "tailscale_failed" },
    );
  }
}

export function registerTailscaleCli(
  pult: Pick<PultPluginApi, "cli">,
  controls: TailscaleControls,
): void {
  pult.cli.register(
    defineCli({
      name: "tailscale",
      summary:
        "Reach Pult privately at https://<machine>.<tailnet>.ts.net through Tailscale Serve",
      description: DESCRIPTION,
      commands: {
        connect: cliCommand({
          summary:
            "Start Tailscale, sign in, and prepare Pult's private address",
          options: { json: JSON_OPTION },
          run: (input) =>
            attempt(async () => {
              const status = await controls.connect();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? asJson(status)
                  : `${formatStatus(status)}\n`,
              };
            }),
        }),
        status: cliCommand({
          summary: "Show whether Tailscale Serve reaches Pult, and its address",
          options: { json: JSON_OPTION },
          run: (input) =>
            attempt(async () => {
              const status = await controls.status();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? asJson(status)
                  : `${formatStatus(status)}\n`,
              };
            }),
        }),
        qr: cliCommand({
          summary: "Show the QR code for the verified private phone address",
          options: { json: JSON_OPTION },
          run: (input) =>
            attempt(async () => {
              const status = await controls.status();
              const qr = phoneQr(status);
              if (!qr)
                throw new Error(
                  "The private phone address is not ready. Check pult tailscale status.",
                );
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? asJson(qr)
                  : `${renderANSI(qr.url, { border: 4 })}\n${qr.url}\n`,
              };
            }),
        }),
        setup: cliCommand({
          summary:
            "Set up Tailscale Serve for Pult (port 443, or Pult's own port when 443 is taken)",
          options: { json: JSON_OPTION },
          run: (input) =>
            attempt(async () => {
              const status = await controls.setup();
              if (input.options.json) {
                return { exitCode: 0, stdout: asJson(status) };
              }
              const url = status.serve?.url ?? "its tailnet address";
              return {
                exitCode: 0,
                stdout:
                  status.serve?.owner === "adopted"
                    ? `Tailscale Serve already reaches Pult at ${url}; Pult adopted that mapping without changing it.\n`
                    : `Pult is available at ${url} on your tailnet.\n`,
              };
            }),
        }),
        teardown: cliCommand({
          summary: "Remove the Tailscale Serve mapping Pult created",
          options: { json: JSON_OPTION },
          run: (input) =>
            attempt(async () => {
              const status = await controls.teardown();
              return {
                exitCode: 0,
                stdout: input.options.json
                  ? asJson(status)
                  : "Pult's Tailscale Serve mapping is removed. Other Serve mappings are untouched.\n",
              };
            }),
        }),
      },
    }),
  );
}
