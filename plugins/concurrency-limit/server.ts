import {
  defineRpcContract,
  PluginCliError,
  cliCommand,
  defineCli,
  type PultPluginApi,
  type MessageDispatchHookDecision,
  type PluginThreadEventName,
  experimental_sliceUtf16Head as sliceUtf16Head,
} from "@pult/plugin-sdk";
import { z } from "zod";
import {
  concurrencyLimitHostContract,
  pushSlotClaimSchema,
} from "./contract.js";
import {
  automaticHostLimit,
  MAX_LIMIT_VALUE,
  parseLimitValue,
  resolveHostLimit,
  resolvePushLimit,
  summarizeUsage,
  type HostCapacity,
  type HostPushLimit,
  type LimitConfiguration,
  type PushLimitSetting,
} from "./limits.js";
import { PushQueue } from "./push-queue.js";
import { readThreadTitles, readUsage, usageSchema } from "./usage.js";

const CONFIGURATION_KEY = "configuration";
const CAPACITIES_KEY = "host-capacities";
const PUSH_LIMITS_KEY = "push-limits";
const CONFIGURATION_CHANGED_CHANNEL = "configuration-changed";
const PUSH_QUEUE_CHANGED_CHANNEL = "push-queue-changed";
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;
export const MAX_REASON_LENGTH = 200;

const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

const limitSchema = z.number().int().min(0).max(MAX_LIMIT_VALUE);
const hostOverrideSchema = z
  .object({
    hostId: z.string().min(1).max(256),
    limit: limitSchema,
  })
  .strict();
const configurationShape = {
  globalLimit: limitSchema.nullable(),
  hostOverrides: z.array(hostOverrideSchema).max(256),
};
const configurationSchema = z
  .object(configurationShape)
  .strict()
  .superRefine((configuration, context) => {
    const seen = new Set<string>();
    for (const override of configuration.hostOverrides) {
      if (seen.has(override.hostId)) {
        context.addIssue({
          code: "custom",
          message: `Duplicate host override for ${override.hostId}`,
          path: ["hostOverrides"],
        });
      }
      seen.add(override.hostId);
    }
  });
const capacityRecordSchema = z
  .object({
    hostId: z.string().min(1).max(256),
    availableParallelism: z.number().int().positive(),
    totalMemoryBytes: z.number().int().positive().nullable().default(null),
  })
  .strict();
const pushLimitValueSchema = z.number().int().min(1).max(MAX_LIMIT_VALUE);
const pushLimitSettingSchema = z.union([
  z.literal("auto"),
  z.literal("off"),
  pushLimitValueSchema,
]);
const pushLimitsSchema = z
  .array(
    z
      .object({
        hostId: z.string().min(1).max(256),
        limit: z.union([z.literal("off"), pushLimitValueSchema]),
      })
      .strict(),
  )
  .max(256);
const capacityRecordsSchema = z.array(capacityRecordSchema).max(256);
const hostConfigurationSchema = z
  .object({
    ...configurationShape,
    hosts: z.array(
      z
        .object({
          id: z.string().min(1),
          name: z.string(),
          status: z.enum(["connected", "disconnected"]),
          availableParallelism: z.number().int().positive().nullable(),
          totalMemoryBytes: z.number().int().positive().nullable(),
          automaticLimit: limitSchema,
          effectiveLimit: limitSchema,
          override: limitSchema.nullable(),
          pushLimit: z
            .object({
              setting: pushLimitSettingSchema,
              automatic: pushLimitValueSchema,
              effective: pushLimitValueSchema.nullable(),
            })
            .strict(),
        })
        .strict(),
    ),
  })
  .strict();

export const concurrencyLimitRpcContract = defineRpcContract({
  getUsage: { input: z.null(), output: usageSchema },
  getConfiguration: {
    input: z.null(),
    output: hostConfigurationSchema,
  },
  setConfiguration: {
    input: configurationSchema,
    output: hostConfigurationSchema,
  },
  setPushLimit: {
    experimental_description:
      "Set how many git pushes with a pre-push hook may run at the same time on one host: auto, off or a number.",
    input: z
      .object({
        hostId: z.string().min(1).max(256),
        limit: pushLimitSettingSchema,
      })
      .strict(),
    output: hostConfigurationSchema,
  },
  claimPushSlot: {
    experimental_description:
      "Claim or renew a push slot on the thread's host. The pult git guard repeats the call with one requestId until the slot is granted, then repeats it with holding set to keep the slot. A claim that stops repeating expires.",
    input: z
      .object({
        threadId: z.string().min(1).max(256),
        requestId: z.string().min(1).max(256),
        holding: z.boolean(),
      })
      .strict(),
    output: pushSlotClaimSchema,
  },
  releasePushSlot: {
    experimental_description: "Give back a push slot, or leave the push queue.",
    input: z.object({ requestId: z.string().min(1).max(256) }).strict(),
    output: z.object({ ok: z.literal(true) }).strict(),
  },
});

type Configuration = z.infer<typeof configurationSchema>;
type CapacityRecord = z.infer<typeof capacityRecordSchema>;
type RefreshOutcome = "settled" | "retry";

const DEFAULT_CONFIGURATION: Configuration = {
  globalLimit: null,
  hostOverrides: [],
};

const CAPACITY_FREED_EVENTS = [
  "thread.idle",
  "thread.failed",
  "thread.archived",
  "thread.deleted",
] as const satisfies readonly PluginThreadEventName[];

function normalizeConfiguration(
  configuration: LimitConfiguration,
): Configuration {
  return {
    globalLimit: configuration.globalLimit,
    hostOverrides: [...configuration.hostOverrides].sort((left, right) =>
      left.hostId.localeCompare(right.hostId),
    ),
  };
}

function waitDecision(
  limit: number,
  scopeLabel: string,
): MessageDispatchHookDecision {
  const reason = `${limit} of ${limit} running on ${scopeLabel}`;
  return {
    action: "wait",
    reason:
      reason.length <= MAX_REASON_LENGTH
        ? reason
        : `${sliceUtf16Head(reason, MAX_REASON_LENGTH - 1)}…`,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseLimitArgument(
  raw: string,
  automaticKeyword: "auto" | "unlimited",
): number | null {
  if (raw === automaticKeyword) return null;
  const value = parseLimitValue(raw);
  if (value === null) {
    throw new PluginCliError(
      `Limit must be ${automaticKeyword} or a whole number from 0 to ${MAX_LIMIT_VALUE}`,
      { code: "invalid_limit" },
    );
  }
  return value;
}

function setHostOverride(
  configuration: Configuration,
  hostId: string,
  limit: number | null,
): Configuration {
  const hostOverrides = configuration.hostOverrides.filter(
    (override) => override.hostId !== hostId,
  );
  if (limit !== null) hostOverrides.push({ hostId, limit });
  return normalizeConfiguration({
    globalLimit: configuration.globalLimit,
    hostOverrides,
  });
}

function parsePushLimitArgument(raw: string): PushLimitSetting {
  if (raw === "auto" || raw === "off") return raw;
  const value = parseLimitValue(raw);
  if (value === null || value === 0) {
    throw new PluginCliError(
      `Push limit must be auto, off or a whole number from 1 to ${MAX_LIMIT_VALUE}`,
      { code: "invalid_limit" },
    );
  }
  return value;
}

function formatPushLimit(pushLimit: {
  setting: PushLimitSetting;
  automatic: number;
}): string {
  if (pushLimit.setting === "auto") return `auto, ${pushLimit.automatic}`;
  return String(pushLimit.setting);
}

function formatHostLine(host: {
  name: string;
  status: "connected" | "disconnected";
  availableParallelism: number | null;
  totalMemoryBytes: number | null;
  effectiveLimit: number;
  override: number | null;
}): string {
  const source =
    host.override === null
      ? `auto, ${host.effectiveLimit}`
      : String(host.override);
  const processors =
    host.availableParallelism === null
      ? "processors unknown"
      : `${host.availableParallelism} processors`;
  const memory =
    host.totalMemoryBytes === null
      ? ""
      : `${Math.round(host.totalMemoryBytes / 1024 ** 3)} GB, `;
  return `${host.name}: ${source} (${processors}, ${memory}${host.status})`;
}

export default async function concurrencyLimitPlugin(
  pult: PultPluginApi,
): Promise<void> {
  const hostClient = pult.hosts.experimental_client({
    contract: concurrencyLimitHostContract,
  });
  const storedConfiguration = configurationSchema.safeParse(
    await pult.storage.kv.get<unknown>(CONFIGURATION_KEY),
  );
  let configuration = storedConfiguration.success
    ? normalizeConfiguration(storedConfiguration.data)
    : DEFAULT_CONFIGURATION;
  const storedCapacities = capacityRecordsSchema.safeParse(
    await pult.storage.kv.get<unknown>(CAPACITIES_KEY),
  );
  const capacities = new Map<string, HostCapacity>(
    (storedCapacities.success ? storedCapacities.data : []).map(
      ({ hostId, ...capacity }) => [hostId, capacity],
    ),
  );
  const storedPushLimits = pushLimitsSchema.safeParse(
    await pult.storage.kv.get<unknown>(PUSH_LIMITS_KEY),
  );
  let pushLimits: HostPushLimit[] = storedPushLimits.success
    ? storedPushLimits.data
    : [];
  const pushQueue = new PushQueue({
    now: () => Date.now(),
    onChange: () => pult.realtime.publish(PUSH_QUEUE_CHANGED_CHANNEL, {}),
  });

  async function readConfiguration() {
    const availableHosts = await pult.sdk.hosts.list();
    return {
      ...configuration,
      hosts: availableHosts.map(({ id, name, status }) => {
        const capacity = capacities.get(id) ?? null;
        const resolved = resolveHostLimit(configuration, id, capacity);
        return {
          id,
          name,
          status,
          availableParallelism: capacity?.availableParallelism ?? null,
          totalMemoryBytes: capacity?.totalMemoryBytes ?? null,
          automaticLimit: automaticHostLimit(capacity),
          effectiveLimit: resolved.limit,
          override: resolved.mode === "override" ? resolved.limit : null,
          pushLimit: resolvePushLimit(pushLimits, id, capacity),
        };
      }),
    };
  }

  async function saveConfiguration(next: Configuration): Promise<void> {
    const normalized = normalizeConfiguration(next);
    await pult.storage.kv.set(CONFIGURATION_KEY, normalized);
    configuration = normalized;
    pult.realtime.publish(CONFIGURATION_CHANGED_CHANNEL, {});
    await pult.experimental_hooks.recheck("message.dispatch");
  }

  async function savePushLimit(
    hostId: string,
    limit: PushLimitSetting,
  ): Promise<void> {
    const next = pushLimits.filter((candidate) => candidate.hostId !== hostId);
    if (limit !== "auto") next.push({ hostId, limit });
    next.sort((left, right) => left.hostId.localeCompare(right.hostId));
    await pult.storage.kv.set(PUSH_LIMITS_KEY, next);
    pushLimits = next;
    pult.realtime.publish(CONFIGURATION_CHANGED_CHANNEL, {});
  }

  async function threadHostId(threadId: string): Promise<string | null> {
    const thread = await pult.sdk.threads.get({ threadId });
    if (thread.environmentId === null) return null;
    const environment = await pult.sdk.environments.get({
      environmentId: thread.environmentId,
    });
    return environment.hostId;
  }

  async function persistCapacities(): Promise<void> {
    const records: CapacityRecord[] = [...capacities]
      .map(([hostId, capacity]) => ({ hostId, ...capacity }))
      .sort((left, right) => left.hostId.localeCompare(right.hostId));
    await pult.storage.kv.set(CAPACITIES_KEY, records);
  }

  pult.rpc.register(concurrencyLimitRpcContract, {
    getUsage: () => readUsage(pult, pushQueue.list()),
    getConfiguration: readConfiguration,
    async setConfiguration(next) {
      await saveConfiguration(next);
      return readConfiguration();
    },
    async setPushLimit({ hostId, limit }) {
      await savePushLimit(hostId, limit);
      return readConfiguration();
    },
    async claimPushSlot({ threadId, requestId, holding }) {
      const hostId = await threadHostId(threadId);
      if (hostId === null) return { status: "granted" as const };
      const limit = resolvePushLimit(
        pushLimits,
        hostId,
        capacities.get(hostId) ?? null,
      ).effective;
      const result = pushQueue.claim({
        hostId,
        threadId,
        requestId,
        holding,
        limit,
      });
      if (result.status === "granted") return { status: "granted" as const };
      const titles = await readThreadTitles(pult, result.runningThreadIds);
      return {
        status: "waiting" as const,
        ahead: result.ahead,
        running: result.runningThreadIds.map((id) => titles.get(id) ?? id),
      };
    },
    releasePushSlot({ requestId }) {
      pushQueue.release(requestId);
      return { ok: true as const };
    },
  });

  function unknownHost(hostId: string): PluginCliError {
    return new PluginCliError(`Unknown host: ${hostId}`, {
      code: "unknown_host",
      hint: "Run `pult machine list` for the enrolled host ids.",
    });
  }

  pult.cli.register(
    defineCli({
      name: "concurrency-limit",
      summary: "Configure thread limits and the git push queue",
      description:
        "A thread limit holds new turns in line until a running thread goes idle. A push limit holds git pushes with a pre-push hook in line until a running push ends. Automatic limits follow the processors and memory of each host.",
      commands: {
        status: cliCommand({
          summary:
            "Show limits, running counts and threads that wait for capacity",
          options: { json: JSON_OPTION },
          async run(input) {
            const [view, usage] = await Promise.all([
              readConfiguration(),
              readUsage(pult, pushQueue.list()),
            ]);
            const { hosts, unassigned, globalFull } = summarizeUsage(
              view,
              usage,
            );
            const status = {
              ...view,
              runningCount: usage.runningCount,
              waitingCount: usage.waiting.length,
              hosts: view.hosts.map((host) => ({
                ...host,
                ...hosts.get(host.id)!,
                pushes: usage.pushes.filter((push) => push.hostId === host.id),
              })),
              unassigned,
            };
            const now = Date.now();
            function describeQueue(
              threads: typeof usage.waiting,
              scope: string | null,
            ) {
              return threads.map((thread) => {
                const minutes = Math.max(
                  0,
                  Math.floor((now - thread.queuedAt) / 60_000),
                );
                return `  ${thread.id} ${thread.title} (${minutes} min, ${scope === null ? "pending recheck" : `${scope} limit`})`;
              });
            }
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify(status)
                : [
                    `Overall: ${view.globalLimit ?? "unlimited"} · ${status.runningCount} running · ${status.waitingCount} waiting`,
                    "Automatic limits follow the processors and memory of each host",
                    ...status.hosts.flatMap((host) => [
                      `${formatHostLine(host)} · ${host.runningCount} running · ${host.waiting.length} waiting`,
                      ...describeQueue(host.waiting, host.blockedBy),
                      `  Pushes: ${formatPushLimit(host.pushLimit)} · ${host.pushes.filter((push) => push.running).length} running · ${host.pushes.filter((push) => !push.running).length} waiting`,
                      ...host.pushes.map(
                        (push) =>
                          `    ${push.threadId} ${push.title} (${push.running ? "pushing" : "waiting"})`,
                      ),
                    ]),
                    ...(unassigned.length
                      ? [
                          "No matching host",
                          ...describeQueue(
                            unassigned,
                            globalFull ? "global" : null,
                          ),
                        ]
                      : []),
                  ].join("\n"),
            };
          },
        }),
        global: cliCommand({
          summary: "Show or set the overall limit",
          positionals: [
            {
              name: "limit",
              description: `unlimited, or a whole number from 0 to ${MAX_LIMIT_VALUE} (0 holds every new turn); omit it to print the current limit`,
            },
          ],
          options: { json: JSON_OPTION },
          async run(input) {
            const requested = input.positionals.limit;
            if (requested !== undefined) {
              await saveConfiguration({
                ...configuration,
                globalLimit: parseLimitArgument(requested, "unlimited"),
              });
            }
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify({ globalLimit: configuration.globalLimit })
                : configuration.globalLimit === null
                  ? "Unlimited"
                  : String(configuration.globalLimit),
            };
          },
        }),
        host: cliCommand({
          summary: "Show or set one host limit",
          positionals: [
            {
              name: "host-id",
              description: "Enrolled host id, as `pult machine list` prints it",
              required: true,
            },
            {
              name: "limit",
              description: `auto, or a whole number from 0 to ${MAX_LIMIT_VALUE} (0 holds every new turn on that host); omit it to print the host's limit`,
            },
          ],
          options: { json: JSON_OPTION },
          async run(input) {
            const hostId = input.positionals["host-id"];
            const view = await readConfiguration();
            if (!view.hosts.some((candidate) => candidate.id === hostId)) {
              throw unknownHost(hostId);
            }
            const requested = input.positionals.limit;
            if (requested !== undefined) {
              await saveConfiguration(
                setHostOverride(
                  configuration,
                  hostId,
                  parseLimitArgument(requested, "auto"),
                ),
              );
            }
            const updated = (await readConfiguration()).hosts.find(
              (candidate) => candidate.id === hostId,
            );
            if (updated === undefined) throw unknownHost(hostId);
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify(updated)
                : formatHostLine(updated),
            };
          },
        }),
        push: cliCommand({
          summary: "Show or set how many git pushes run at once on one host",
          positionals: [
            {
              name: "host-id",
              description: "Enrolled host id, as `pult machine list` prints it",
              required: true,
            },
            {
              name: "limit",
              description: `auto, off, or a whole number from 1 to ${MAX_LIMIT_VALUE}; omit it to print the host's push limit`,
            },
          ],
          options: { json: JSON_OPTION },
          async run(input) {
            const hostId = input.positionals["host-id"];
            const view = await readConfiguration();
            if (!view.hosts.some((candidate) => candidate.id === hostId)) {
              throw unknownHost(hostId);
            }
            const requested = input.positionals.limit;
            if (requested !== undefined) {
              await savePushLimit(hostId, parsePushLimitArgument(requested));
            }
            const updated = (await readConfiguration()).hosts.find(
              (candidate) => candidate.id === hostId,
            );
            if (updated === undefined) throw unknownHost(hostId);
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify(updated)
                : `${updated.name}: ${formatPushLimit(updated.pushLimit)}`,
            };
          },
        }),
      },
    }),
  );

  let refreshAllRequested = true;
  const requestedHostIds = new Set<string>();
  let wakeWaiter: (() => void) | null = null;

  function requestRefresh(hostId?: string): void {
    if (hostId === undefined) refreshAllRequested = true;
    else requestedHostIds.add(hostId);
    wakeWaiter?.();
  }

  async function refreshCapacities(
    signal: AbortSignal,
    refreshAll: boolean,
    hostIds: ReadonlySet<string>,
  ): Promise<RefreshOutcome> {
    try {
      const availableHosts = await pult.sdk.hosts.list({ signal });
      let changed = false;
      if (refreshAll) {
        const availableHostIds = new Set(availableHosts.map((host) => host.id));
        for (const hostId of capacities.keys()) {
          if (!availableHostIds.has(hostId)) {
            capacities.delete(hostId);
            changed = true;
          }
        }
      }
      let retry = false;
      const targets = availableHosts.filter(
        (availableHost) =>
          availableHost.status === "connected" &&
          (refreshAll || hostIds.has(availableHost.id)),
      );
      await Promise.all(
        targets.map(async (availableHost) => {
          try {
            const result = await hostClient.call("getCapacity", null, {
              hostId: availableHost.id,
              signal,
            });
            const known = capacities.get(availableHost.id);
            if (
              known?.availableParallelism !== result.availableParallelism ||
              known?.totalMemoryBytes !== result.totalMemoryBytes
            ) {
              capacities.set(availableHost.id, result);
              changed = true;
            }
          } catch (error) {
            if (signal.aborted) return;
            retry = true;
            pult.log.warn(
              `Could not detect capacity for host ${availableHost.id}: ${errorMessage(error)}`,
            );
          }
        }),
      );
      if (changed) {
        await persistCapacities();
        pult.realtime.publish(CONFIGURATION_CHANGED_CHANNEL, {});
        await pult.experimental_hooks.recheck("message.dispatch");
      }
      return retry ? "retry" : "settled";
    } catch (error) {
      if (!signal.aborted) {
        pult.log.warn(
          `Could not load hosts for capacity detection: ${errorMessage(error)}`,
        );
      }
      return signal.aborted ? "settled" : "retry";
    }
  }

  function waitForRefresh(
    signal: AbortSignal,
    retryDelayMs: number | null,
  ): Promise<"requested" | "retry" | "aborted"> {
    if (signal.aborted) return Promise.resolve("aborted");
    if (refreshAllRequested || requestedHostIds.size > 0) {
      return Promise.resolve("requested");
    }
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let settled = false;
      const finish = (reason: "requested" | "retry" | "aborted"): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        if (wakeWaiter === wake) wakeWaiter = null;
        signal.removeEventListener("abort", abort);
        resolve(reason);
      };
      const wake = (): void => finish("requested");
      const abort = (): void => finish("aborted");
      wakeWaiter = wake;
      signal.addEventListener("abort", abort, { once: true });
      if (retryDelayMs !== null) {
        timer = setTimeout(() => finish("retry"), retryDelayMs);
      }
    });
  }

  pult.background.service("capacity-detector", {
    async start(signal) {
      const unsubscribeHost = pult.sdk.subscribe({
        event: "host:changed",
        callback: (event) => {
          if (
            event.changes.some(
              (change) =>
                change === "host-connected" || change === "host-disconnected",
            )
          )
            pult.realtime.publish(CONFIGURATION_CHANGED_CHANNEL, {});
          if (event.changes.includes("host-connected"))
            requestRefresh(event.id);
        },
      });
      const unsubscribeRealtime = pult.sdk.subscribe({
        event: "realtime:connection",
        callback: (event) => {
          if (event.state === "connected" && event.reconnected)
            requestRefresh();
        },
      });
      let retryMs = RETRY_MIN_MS;
      try {
        while (!signal.aborted) {
          const refreshAll = refreshAllRequested;
          const hostIds = new Set(requestedHostIds);
          refreshAllRequested = false;
          requestedHostIds.clear();
          const outcome = await refreshCapacities(signal, refreshAll, hostIds);
          if (signal.aborted) break;
          if (refreshAllRequested || requestedHostIds.size > 0) continue;
          const wakeReason = await waitForRefresh(
            signal,
            outcome === "retry" ? retryMs : null,
          );
          if (wakeReason === "retry") {
            refreshAllRequested = true;
            retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
          } else if (outcome === "settled") {
            retryMs = RETRY_MIN_MS;
          }
        }
      } finally {
        unsubscribeRealtime();
        unsubscribeHost();
        wakeWaiter?.();
        wakeWaiter = null;
      }
    },
  });

  for (const event of CAPACITY_FREED_EVENTS) {
    pult.events.on(event, async () => {
      await pult.experimental_hooks.recheck("message.dispatch");
    });
  }

  pult.experimental_hooks.on("message.dispatch", async (context) => {
    if (
      context.attempt === "join-turn" ||
      context.thread.status === "active" ||
      context.thread.status === "starting"
    ) {
      return { action: "proceed" };
    }

    const host = context.host;
    if (configuration.globalLimit === null && host === null) {
      return { action: "proceed" };
    }
    const running = await pult.sdk.threads.listRunning();

    if (
      configuration.globalLimit !== null &&
      running.length >= configuration.globalLimit
    ) {
      return waitDecision(configuration.globalLimit, "all hosts");
    }

    if (host !== null) {
      const resolved = resolveHostLimit(
        configuration,
        host.id,
        capacities.get(host.id) ?? null,
      );
      const onHost = running.filter((thread) => thread.hostId === host.id);
      if (onHost.length >= resolved.limit) {
        const label = host.name.trim() === "" ? host.id : host.name;
        return waitDecision(resolved.limit, `host ${label}`);
      }
    }

    return { action: "proceed" };
  });
}
