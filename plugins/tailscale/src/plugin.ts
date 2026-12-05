import type { PultPluginApi } from "@pult/plugin-sdk";
import { z } from "zod";
import { registerTailscaleCli } from "./cli.js";
import { ManagedTailscale, type TailscaleConnection } from "./connection.js";
import { createRpcHandlers, tailscaleRpcContract } from "./rpc.js";
import { systemTailscale, type LocateTailscale } from "./tailscale-cli.js";
import {
  Tailscale,
  type OwnershipStore,
  type TailscaleTiming,
} from "./tailscale.js";
import { TAILSCALE_REALTIME_CHANNEL } from "./types.js";

export const TAILSCALE_PROVIDER_ID = "tailscale";
export const OWNED_MAPPING_KEY = "owned-serve-mapping";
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
}

function kvOwnership(pult: PultPluginApi): OwnershipStore {
  return {
    async get() {
      const raw = await pult.storage.kv.get<unknown>(OWNED_MAPPING_KEY);
      if (raw === undefined) return null;
      const parsed = ownedMappingSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    },
    set: (mapping) => pult.storage.kv.set(OWNED_MAPPING_KEY, mapping),
    clear: () => pult.storage.kv.delete(OWNED_MAPPING_KEY),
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
        : new ManagedTailscale({ locate: systemTailscale() }));
    if (connection !== null) pult.onDispose(() => connection.dispose());
    let monitorWake = new AbortController();
    const tailscale = new Tailscale({
      locate: connection?.locate ?? options.locate ?? systemTailscale(),
      connection,
      target: () => pult.server.loopbackBaseUrl,
      ownership: kvOwnership(pult),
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
    };
    pult.rpc.register(tailscaleRpcContract, createRpcHandlers(controls));
    registerTailscaleCli(pult, controls);

    pult.background.service("monitor", {
      async start(signal) {
        while (!signal.aborted) {
          const wakeSignal = monitorWake.signal;
          await tailscale.reconcileConnection().catch((error: unknown) => {
            pult.log.warn(`Couldn't read Tailscale status: ${errorText(error)}`);
          });
          await sleep(
            tailscale.connecting
              ? 1_000
              : (options.pollIntervalMs ?? POLL_INTERVAL_MS),
            AbortSignal.any([signal, wakeSignal]),
          );
        }
      },
    });
  };
}
