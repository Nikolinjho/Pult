import type { PultPluginApi } from "@pult/plugin-sdk";
import path from "node:path";
import { z } from "zod";
import { registerTailscaleCli } from "./cli.js";
import { ManagedTailscale, type TailscaleConnection } from "./connection.js";
import { phoneQr } from "./phone-qr.js";
import { createRpcHandlers, tailscaleRpcContract } from "./rpc.js";
import { systemTailscale, type LocateTailscale } from "./tailscale-cli.js";
import {
  Tailscale,
  type OwnershipStore,
  type RemoteAccessGate,
  type TailscaleOptions,
  type TailscaleTiming,
} from "./tailscale.js";
import { TAILSCALE_REALTIME_CHANNEL } from "./types.js";

export const TAILSCALE_PROVIDER_ID = "tailscale";
export const OWNED_MAPPING_KEY = "owned-serve-mapping";
export const OWNED_FUNNEL_KEY = "owned-funnel-mapping";
const FUNNEL_POLL_INTERVAL_MS = 5_000;
const POLL_INTERVAL_MS = 30_000;

const ownedMappingSchema = z
  .object({
    port: z.number().int().min(1).max(65535),
    target: z.string().url(),
  })
  .strict();

export interface TailscalePluginOptions {
  connection?: TailscaleConnection;
  locate?: LocateTailscale;
  fetch?: typeof fetch;
  now?: () => number;
  timing?: Partial<TailscaleTiming>;
  pollIntervalMs?: number;
  listening?: (address: string, port: number) => Promise<boolean>;
  remoteAccess?: RemoteAccessGate;
  probePublic?: TailscaleOptions["probePublic"];
  probeIngress?: TailscaleOptions["probeIngress"];
}

function kvOwnership(pult: PultPluginApi, key: string): OwnershipStore {
  return {
    async get() {
      const raw = await pult.storage.kv.get<unknown>(key);
      if (raw === undefined) return null;
      const parsed = ownedMappingSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
    set: (mapping) => pult.storage.kv.set(key, mapping),
    clear: () => pult.storage.kv.delete(key),
  };
}

function sdkRemoteAccess(pult: PultPluginApi): RemoteAccessGate {
  return {
    async status() {
      const status = await pult.sdk.remoteAccess.status();
      return {
        enabled: status.enabled,
        gateActive: status.gateActive,
        ingressUrl: status.ingressUrl,
        gateId: status.gateId,
      };
    },
    async setPublicOrigin(origin) {
      await pult.sdk.remoteAccess.setPublicOrigin({
        providerId: TAILSCALE_PROVIDER_ID,
        origin,
      });
    },
    createSignInLink: () =>
      pult.sdk.remoteAccess.createSignInLink({
        providerId: TAILSCALE_PROVIDER_ID,
      }),
    signInLinkState: (linkId) =>
      pult.sdk.remoteAccess.signInLinkState({ linkId }),
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

export function createTailscalePlugin(options: TailscalePluginOptions = {}) {
  return async function plugin(pult: PultPluginApi): Promise<void> {
    const connection =
      options.connection ??
      (options.locate
        ? null
        : new ManagedTailscale({
            locate: systemTailscale(),
            stateDirectory: () =>
              path.join(pult.storage.experimental_directory(), "tailscaled"),
          }));
    if (connection !== null) pult.onDispose(() => connection.dispose());
    let monitorWake = new AbortController();
    const gate = options.remoteAccess ?? sdkRemoteAccess(pult);
    const tailscale = new Tailscale({
      locate: connection?.locate ?? options.locate ?? systemTailscale(),
      connection,
      target: () => pult.server.loopbackBaseUrl,
      ownership: kvOwnership(pult, OWNED_MAPPING_KEY),
      funnelOwnership: kvOwnership(pult, OWNED_FUNNEL_KEY),
      gate,
      ...(options.probePublic === undefined
        ? {}
        : { probePublic: options.probePublic }),
      ...(options.probeIngress === undefined
        ? {}
        : { probeIngress: options.probeIngress }),
      fetch: options.fetch ?? fetch,
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.timing === undefined ? {} : { timing: options.timing }),
      ...(options.listening === undefined
        ? {}
        : { listening: options.listening }),
      onChange: (status, availabilityChanged) => {
        pult.realtime.publish(TAILSCALE_REALTIME_CHANNEL, status);
        if (availabilityChanged) pult.experimental_serverAccess.recheck();
      },
    });

    pult.experimental_serverAccess.register({
      id: TAILSCALE_PROVIDER_ID,
      displayName: "Tailscale",
      description:
        "Use this server's private tailnet address (Tailscale Serve). Machines must be on the same tailnet.",
      availability: () => tailscale.availability(),
      async acquire({ hostId, signal }) {
        signal.throwIfAborted();
        const availability = await tailscale.availability();
        if (availability.status !== "available") {
          return { status: "failed", message: availability.message };
        }
        return { id: hostId, serverUrl: availability.serverUrl };
      },
      async release() {},
    });

    const controls = {
      status: () => tailscale.status({ maxAgeMs: 0 }),
      qr: async () =>
        phoneQr(await tailscale.status({ maxAgeMs: 0 }), gate),
      qrState: (linkId: string) => gate.signInLinkState(linkId),
      connect: async () => {
        try {
          return await tailscale.connect();
        } finally {
          monitorWake.abort();
          monitorWake = new AbortController();
        }
      },
      setup: () => tailscale.setup(),
      teardown: () => tailscale.teardown(),
      funnelOn: async () => {
        try {
          return await tailscale.enableFunnel();
        } finally {
          monitorWake.abort();
          monitorWake = new AbortController();
        }
      },
      funnelOff: () => tailscale.disableFunnelNow(),
    };
    pult.rpc.register(tailscaleRpcContract, createRpcHandlers(controls));
    registerTailscaleCli(pult, controls);

    pult.background.service("monitor", {
      async start(signal) {
        await tailscale.resumeSavedLogin().catch((error: unknown) => {
          pult.log.warn(
            `Couldn't restart the saved Tailscale session: ${errorText(error)}`,
          );
        });
        while (!signal.aborted) {
          const wakeSignal = monitorWake.signal;
          await tailscale.reconcileConnection().catch((error: unknown) => {
            pult.log.warn(`Couldn't read Tailscale status: ${errorText(error)}`);
          });
          await tailscale.reconcileFunnel().catch((error: unknown) => {
            pult.log.warn(`Couldn't check Tailscale Funnel: ${errorText(error)}`);
          });
          await sleep(
            tailscale.connecting
              ? 1_000
              : tailscale.funnelOn
                ? Math.min(
                    FUNNEL_POLL_INTERVAL_MS,
                    options.pollIntervalMs ?? POLL_INTERVAL_MS,
                  )
                : (options.pollIntervalMs ?? POLL_INTERVAL_MS),
            AbortSignal.any([signal, wakeSignal]),
          );
        }
      },
    });
  };
}
