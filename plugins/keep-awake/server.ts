import {
  defineRpcContract,
  PluginCliError,
  cliCommand,
  defineCli,
  type PultPluginApi,
} from "@pult/plugin-sdk";
import { z } from "zod";
import {
  ACTIVITY_CHANGED,
  activitySchema,
  type KeepAwakeHostActivity,
} from "./activity.js";
import { keepAwakeHostContract } from "./contract.js";

const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;
const CONFIGURATION_KEY = "configuration";
const MAX_SELECTED_HOSTS = 256;

const JSON_OPTION = {
  type: "boolean",
  description: "Emit machine-readable JSON",
} as const;

const hostSelectionSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("all") }).strict(),
  z
    .object({
      mode: z.literal("selected"),
      hostIds: z.array(z.string().min(1)).min(1).max(256),
    })
    .strict(),
]);
const hostSummarySchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    status: z.enum(["connected", "disconnected"]),
  })
  .strict();
const keepAwakeConfigurationSchema = z
  .object({
    enabled: z.boolean(),
    selection: hostSelectionSchema,
  })
  .strict();
const hostConfigurationSchema = z
  .object({
    enabled: z.boolean(),
    selection: hostSelectionSchema,
    hosts: z.array(hostSummarySchema),
  })
  .strict();

export const keepAwakeRpcContract = defineRpcContract({
  getActivity: { input: z.null(), output: activitySchema },
  getConfiguration: {
    input: z.null(),
    output: hostConfigurationSchema,
  },
  setConfiguration: {
    input: keepAwakeConfigurationSchema,
    output: hostConfigurationSchema,
  },
});

type HostSelection = z.infer<typeof hostSelectionSchema>;
type KeepAwakeConfiguration = z.infer<typeof keepAwakeConfigurationSchema>;

type ReconcileOutcome = "settled" | "retry";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeSelection(selection: HostSelection): HostSelection {
  if (selection.mode === "all") return selection;
  return { mode: "selected", hostIds: [...new Set(selection.hostIds)] };
}

function normalizeConfiguration(
  configuration: KeepAwakeConfiguration,
): KeepAwakeConfiguration {
  return {
    enabled: configuration.enabled,
    selection: normalizeSelection(configuration.selection),
  };
}

export default async function keepAwakePlugin(
  pult: PultPluginApi,
): Promise<void> {
  const host = pult.hosts.experimental_client({
    contract: keepAwakeHostContract,
  });

  let reconcileRequested = true;
  let retryRequested = false;
  let wakeWaiter: (() => void) | null = null;
  const storedConfiguration = keepAwakeConfigurationSchema.safeParse(
    await pult.storage.kv.get<unknown>(CONFIGURATION_KEY),
  );
  let configuration: KeepAwakeConfiguration = storedConfiguration.success
    ? normalizeConfiguration(storedConfiguration.data)
    : { enabled: false, selection: { mode: "all" } };

  let activity: KeepAwakeHostActivity[] = [];

  function publishActivity(next: KeepAwakeHostActivity[]) {
    if (JSON.stringify(next) === JSON.stringify(activity)) return;
    activity = next;
    pult.realtime.publish(ACTIVITY_CHANGED, {});
  }

  function requestReconcile(): void {
    reconcileRequested = true;
    wakeWaiter?.();
  }

  function requestRetry(): void {
    retryRequested = true;
    wakeWaiter?.();
  }

  async function readHostConfiguration() {
    const availableHosts = await pult.sdk.hosts.list();
    return {
      ...configuration,
      hosts: availableHosts.map(({ id, name, status }) => ({
        id,
        name,
        status,
      })),
    };
  }

  async function saveConfiguration(
    next: KeepAwakeConfiguration,
  ): Promise<void> {
    const normalized = normalizeConfiguration(next);
    await pult.storage.kv.set(CONFIGURATION_KEY, normalized);
    configuration = normalized;
    requestReconcile();
  }

  pult.rpc.register(keepAwakeRpcContract, {
    getConfiguration: readHostConfiguration,
    getActivity: () => activity,
    async setConfiguration(next) {
      await saveConfiguration(next);
      return readHostConfiguration();
    },
  });

  async function setEnabled(
    enabled: boolean,
    json: boolean,
  ): Promise<{ exitCode: number; stdout: string }> {
    await saveConfiguration({ ...configuration, enabled });
    return {
      exitCode: 0,
      stdout: json
        ? JSON.stringify(configuration)
        : `Keep Awake ${configuration.enabled ? "enabled" : "disabled"}`,
    };
  }

  pult.cli.register(
    defineCli({
      name: "keep-awake",
      summary: "Configure idle-sleep prevention",
      description:
        "Keep Awake keeps every selected macOS or Windows host from idle-sleeping while agents are working on that host.",
      commands: {
        status: cliCommand({
          summary: "Show whether Keep Awake is enabled and which hosts it uses",
          options: { json: JSON_OPTION },
          run: (input) => ({
            exitCode: 0,
            stdout: input.options.json
              ? JSON.stringify({ ...configuration, activity })
              : `${configuration.enabled ? "Enabled" : "Disabled"}\nHosts: ${
                  configuration.selection.mode === "all"
                    ? "all"
                    : configuration.selection.hostIds.join(", ")
                }${activity.map((row) => `\n${row.name}: idle sleep ${row.sleep}; active threads: ${row.threads?.length ?? "unknown"}`).join("")}`,
          }),
        }),
        enable: cliCommand({
          summary: "Enable Keep Awake",
          options: { json: JSON_OPTION },
          run: (input) => setEnabled(true, input.options.json),
        }),
        disable: cliCommand({
          summary: "Disable Keep Awake",
          options: { json: JSON_OPTION },
          run: (input) => setEnabled(false, input.options.json),
        }),
        hosts: cliCommand({
          summary: "Show or replace the Keep Awake host selection",
          positionals: [
            {
              name: "host-id",
              description: `Host ids to keep awake, at most ${MAX_SELECTED_HOSTS}, or the single word "all"; omit every id to print the current selection`,
              variadic: true,
            },
          ],
          options: { json: JSON_OPTION },
          async run(input) {
            const requested = input.positionals["host-id"];
            if (requested[0] === "all") {
              if (requested.length !== 1) {
                throw new PluginCliError(
                  '"all" cannot be combined with individual host ids',
                  {
                    code: "invalid_host_selection",
                    hint: "Run `pult keep-awake hosts all`, or list only host ids.",
                  },
                );
              }
              await saveConfiguration({
                ...configuration,
                selection: { mode: "all" },
              });
            } else if (requested.length > 0) {
              if (requested.length > MAX_SELECTED_HOSTS) {
                throw new PluginCliError(
                  `Select at most ${MAX_SELECTED_HOSTS} hosts, or use "all"`,
                  { code: "invalid_host_selection" },
                );
              }
              if (requested.some((hostId) => hostId.length === 0)) {
                throw new PluginCliError("Host ids cannot be empty", {
                  code: "invalid_host_selection",
                });
              }
              await saveConfiguration({
                ...configuration,
                selection: { mode: "selected", hostIds: requested },
              });
            }
            return {
              exitCode: 0,
              stdout: input.options.json
                ? JSON.stringify(configuration.selection)
                : configuration.selection.mode === "all"
                  ? "All hosts"
                  : configuration.selection.hostIds.join("\n"),
            };
          },
        }),
      },
    }),
  );

  host.experimental_onWorkerExit(({ hostId }) => {
    pult.log.warn(
      `Keep Awake host worker exited unexpectedly on host ${hostId}; retrying`,
    );
    publishActivity(
      activity.map((row) =>
        row.hostId === hostId ? { ...row, sleep: "unknown" } : row,
      ),
    );
    requestRetry();
  });

  async function workingThreads(
    selected: ReadonlySet<string>,
    signal: AbortSignal,
  ) {
    const byHost = new Map<string, { id: string; title: string }[]>();
    if (!selected.size) return byHost;
    const running = await pult.sdk.threads.listRunning({ signal });
    const hostsByThread = new Map(
      running.flatMap(({ id, hostId }) =>
        hostId !== null && selected.has(hostId) ? [[id, hostId] as const] : [],
      ),
    );
    const ids = [...hostsByThread.keys()];
    for (let offset = 0; offset < ids.length; offset += 100) {
      const threadIds = ids.slice(offset, offset + 100);
      const entries = await pult.sdk.threads.list({
        threadIds,
        includeHidden: true,
        limit: threadIds.length,
        signal,
      });
      for (const entry of entries) {
        const hostId = hostsByThread.get(entry.id);
        if (
          !hostId ||
          entry.hasPendingInteraction ||
          (entry.status !== "starting" && entry.status !== "active")
        )
          continue;
        const batch = byHost.get(hostId) ?? [];
        batch.push({
          id: entry.id,
          title: entry.title ?? entry.titleFallback ?? entry.id,
        });
        byHost.set(hostId, batch);
      }
    }
    return byHost;
  }

  async function reconcile(signal: AbortSignal): Promise<ReconcileOutcome> {
    try {
      const desiredConfiguration = configuration;
      const availableHosts = await pult.sdk.hosts.list();
      const selection = desiredConfiguration.selection;
      const selected = new Set(
        availableHosts
          .filter(
            ({ id }) =>
              desiredConfiguration.enabled &&
              (selection.mode === "all" || selection.hostIds.includes(id)),
          )
          .map(({ id }) => id),
      );
      const working = await workingThreads(selected, signal);
      const byHost = new Map<string, KeepAwakeHostActivity>();
      const outcomes = await Promise.all(
        availableHosts.map(async (availableHost): Promise<ReconcileOutcome> => {
          const threads = working.get(availableHost.id) ?? [];
          const desired = selected.has(availableHost.id) && threads.length > 0;
          const report = (sleep: KeepAwakeHostActivity["sleep"]) => {
            if (selected.has(availableHost.id))
              byHost.set(availableHost.id, {
                hostId: availableHost.id,
                name: availableHost.name,
                sleep,
                threads,
              });
          };
          if (availableHost.status !== "connected") {
            report("offline");
            return "settled";
          }
          try {
            const actual = await host.call(
              "setEnabled",
              { enabled: desired },
              { hostId: availableHost.id, signal },
            );
            report(
              !actual.supported
                ? "unsupported"
                : actual.enabled
                  ? "prevented"
                  : "allowed",
            );
            if (!actual.supported) {
              if (desired) {
                pult.log.warn(
                  `Keep Awake is enabled but host ${availableHost.id} is not macOS or Windows`,
                );
              }
              return "settled";
            }
            if (actual.enabled !== desired) {
              pult.log.warn(
                `Keep Awake did not reach its configured state on host ${availableHost.id}; retrying`,
              );
              return "retry";
            }
            return "settled";
          } catch (error) {
            if (signal.aborted) return "settled";
            report("unknown");
            pult.log.warn(
              `Could not reconcile Keep Awake on host ${availableHost.id}: ${errorMessage(error)}`,
            );
            return "retry";
          }
        }),
      );
      if (!signal.aborted) {
        publishActivity(
          availableHosts.flatMap(({ id }) => byHost.get(id) ?? []),
        );
      }
      return outcomes.includes("retry") ? "retry" : "settled";
    } catch (error) {
      if (signal.aborted) return "settled";
      publishActivity(
        activity.map((row) => ({ ...row, sleep: "unknown", threads: null })),
      );
      pult.log.warn(`Could not load Keep Awake state: ${errorMessage(error)}`);
      return "retry";
    }
  }

  function waitForReconcile(
    signal: AbortSignal,
    options: { readonly retryDelayMs: number; readonly retryPending: boolean },
  ): Promise<void> {
    if (signal.aborted || reconcileRequested) return Promise.resolve();
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        if (timer !== null) clearTimeout(timer);
        if (wakeWaiter === wake) wakeWaiter = null;
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const armRetry = (): void => {
        if (timer !== null) return;
        timer = setTimeout(finish, options.retryDelayMs);
      };
      const wake = (): void => {
        if (signal.aborted || reconcileRequested) {
          finish();
          return;
        }
        if (retryRequested) armRetry();
      };
      wakeWaiter = wake;
      signal.addEventListener("abort", finish, { once: true });
      if (options.retryPending) armRetry();
      wake();
    });
  }

  pult.background.service("desired-state-reconciler", {
    async start(signal) {
      const unsubscribeThread = pult.sdk.subscribe({
        event: "thread:changed",
        callback: (event) => {
          if (
            configuration.enabled &&
            event.changes.some(
              (change) =>
                change === "status-changed" ||
                change === "interactions-changed" ||
                change === "archived-changed" ||
                change === "title-changed" ||
                change === "thread-deleted" ||
                change === "environment-changed",
            )
          )
            requestReconcile();
        },
      });
      const healthCheck = setInterval(() => {
        if (activity.some((row) => row.sleep === "prevented"))
          requestReconcile();
      }, 30_000);
      const unsubscribeHost = pult.sdk.subscribe({
        event: "host:changed",
        callback: (event) => {
          if (
            event.changes.some(
              (change) =>
                change === "host-connected" || change === "host-disconnected",
            )
          )
            requestReconcile();
        },
      });
      const unsubscribeRealtime = pult.sdk.subscribe({
        event: "realtime:connection",
        callback: (event) => {
          if (event.state === "connected" && event.reconnected) {
            requestReconcile();
          }
        },
      });
      let retryMs = RETRY_MIN_MS;
      try {
        while (!signal.aborted) {
          reconcileRequested = false;
          retryRequested = false;
          const outcome = await reconcile(signal);
          if (signal.aborted) break;
          if (reconcileRequested) continue;
          const retryPending = outcome === "retry" || retryRequested;
          if (!retryPending) retryMs = RETRY_MIN_MS;
          await waitForReconcile(signal, {
            retryDelayMs: retryMs,
            retryPending,
          });
          if (retryPending || retryRequested) {
            retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
          }
        }
      } finally {
        clearInterval(healthCheck);
        unsubscribeThread();
        unsubscribeRealtime();
        unsubscribeHost();
        wakeWaiter?.();
        wakeWaiter = null;
      }
    },
  });
}
