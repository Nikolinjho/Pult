import { openUsageDatabase } from "./usage-database.js";
import {
  createUsageHistoryStore,
  usageHistoryId,
} from "./usage-history-store.js";
import { compareAccounts, comparisonSchema } from "./usage-comparison.js";
import { createLimitNoticeStore } from "./limit-notice-store.js";
import {
  normalizeUsageMeasurement,
  selectUsageResources,
} from "./usage-normalization.js";
import { defineRpcContract, type PultPluginApi } from "@pult/plugin-sdk";
import { z } from "zod";
import { setTimeout as wait } from "node:timers/promises";
import {
  limitReachedChannel,
  limitRetryChannel,
  type LimitNotification,
} from "./limit-notification.js";
import {
  usageSnapshotSchema,
  usageSampleSchema,
  usageProviderSchema,
  usageWindowSchema,
  type ProviderUsage,
  type UsageMachine,
  type UsageProvider,
  type UsageSnapshot,
} from "./usage-schema.js";

import {
  usageListMethod,
  usageFetchMethod,
  type UsageResourceList,
  type UsageMeasurement,
  usageSourceRpcContract,
  type UsageResource as Resource,
} from "./usage-source-contract.js";

interface SourceResult {
  pluginId: string;
  label: string | null;
  resources: UsageResourceList["resources"];
  error: string | null;
}

const TINT_COLOR_PATTERN =
  /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([-+.%\w\s,/]*\)|[a-z]{3,20})$/iu;

export const providerUsageRpcContract = defineRpcContract({
  getUsage: {
    input: z.strictObject({
      force: z.boolean(),
      machineIds: z.nullable(z.array(z.string().check(z.minLength(1)))),
      providerIds: z.array(z.string().check(z.minLength(1))),
      maxAgeMs: z.number().check(z.int(), z.nonnegative()),
    }),
    output: usageSnapshotSchema,
    experimental_description:
      "List sources and accounts. Specify providerIds to collect measurements. Set force to true to request new measurements. Each window includes a historyId.",
  },
  getUsageHistory: {
    input: z.strictObject({
      historyId: z.string().check(z.regex(/^[a-f0-9]{64}$/u)),
    }),
    output: z.strictObject({ samples: z.array(usageSampleSchema) }),
    experimental_description:
      "Read up to 512 measurements from the last 14 days for one window. Use the historyId from getUsage. The oldest measurement comes first.",
  },
  compareUsage: {
    input: z.strictObject({
      machineId: z.string().check(z.minLength(1)),
      providerId: z.string().check(z.minLength(1)),
      comparison: comparisonSchema,
    }),
    output: z.strictObject({
      rows: z.array(
        z.strictObject({
          account: usageProviderSchema,
          quota: z.nullable(usageWindowSchema),
        }),
      ),
    }),
    experimental_description:
      "Compare accounts for one provider and period. The comparison excludes model quotas. Set highOnly to true to select accounts that use at least 80%.",
  },
});

export type UsageRequest = z.infer<
  typeof providerUsageRpcContract.getUsage.input
>;
function normalizedTint(
  tint: { light: string; dark: string } | undefined,
): { light: string; dark: string } | null {
  if (
    tint === undefined ||
    !TINT_COLOR_PATTERN.test(tint.light.trim()) ||
    !TINT_COLOR_PATTERN.test(tint.dark.trim())
  ) {
    return null;
  }
  return { light: tint.light.trim(), dark: tint.dark.trim() };
}

function normalizedUsage(
  measurement: UsageMeasurement,
  resourceKey: string,
): ProviderUsage {
  const { usage } = measurement;
  switch (usage.status) {
    case "ok":
      return {
        status: "ok",
        observedAt:
          measurement.observedAt !== null &&
          Number.isFinite(new Date(measurement.observedAt).getTime())
            ? measurement.observedAt
            : null,
        accountEmail: usage.accountEmail || null,
        planLabel: usage.planLabel || null,
        windows: usage.windows.map((window) => ({
          id: window.id,
          kind: window.kind ?? "custom",
          model: window.model,
          historyId: usageHistoryId(resourceKey, measurement, window),
          label: window.label,
          usedPercent: window.usedPercent,
          resetsAt: window.resetsAt || null,
          cost: window.cost ?? null,
        })),
      };
    case "not_installed":
      return { status: "not_installed" };
    case "unauthenticated":
      return { status: "unauthenticated" };
    case "expired":
      return { status: "expired" };
    case "error":
      return {
        status: "error",
        message: usage.message || "Usage could not be collected.",
      };
  }
}

type Provider = Awaited<
  ReturnType<PultPluginApi["sdk"]["providers"]["list"]>
>[number];

function normalizedProvider(
  provider: Pick<
    Provider,
    "id" | "displayName" | "logoUrl" | "icon" | "strings"
  >,
  usage: ProviderUsage | null,
): UsageProvider {
  return {
    id: provider.id,
    providerId: provider.id,
    accountLabel: null,
    displayName: provider.displayName,
    logoUrl: provider.logoUrl,
    icon: provider.icon ?? null,
    strings: { iconTint: normalizedTint(provider.strings?.iconTint) },
    signInHint:
      provider.strings?.signInHint ??
      "Sign in to " + provider.displayName + ", then reload usage.",
    expiredHint:
      provider.strings?.expiredHint ??
      "Your " +
        provider.displayName +
        " session expired. Sign in again, then reload usage.",
    usage,
  };
}

function resourceProvider(
  resource: UsageResourceList["resources"][number],
  usage: ProviderUsage | null,
  pluginId: string,
  providers: Provider[],
): UsageProvider {
  const metadata = providers.find(
    (provider) => provider.id === resource.providerId,
  );
  return {
    ...normalizedProvider(
      metadata ?? {
        id: resource.providerId,
        displayName: resource.providerId,
        logoUrl: null,
      },
      usage,
    ),
    ...(resource.scope.kind === "shared"
      ? {
          signInHint:
            "Sign in to this account in the source plugin’s settings, then reload usage.",
          expiredHint:
            "This account’s session expired. Sign in again in the source plugin’s settings, then reload usage.",
        }
      : {}),
    id: `${pluginId}:${resource.id}`,
    accountLabel:
      resource.scope.kind === "shared"
        ? usage?.status === "ok"
          ? (usage.accountEmail ?? resource.label)
          : resource.label
        : null,
  };
}

const notificationSteps = new Map([
  ["Every 10%", 10],
  ["Every 15%", 15],
  ["Every 20%", 20],
  ["80% and 100%", 80],
]);

export default function providerUsagePlugin(pult: PultPluginApi): void {
  const settings = pult.settings.define({
    notificationFrequency: {
      type: "select",
      label: "Limit notifications",
      description:
        "Show alerts near Provider usage when subscription windows reach these thresholds.",
      options: [...notificationSteps.keys(), "Off"],
      default: "Every 15%",
    },
  });
  const dueProviders = new Set<string>();
  const db = openUsageDatabase(pult.storage);
  const recordThreshold = createLimitNoticeStore(db);
  const history = createUsageHistoryStore(db);
  const blockedByThread = new Map<
    string,
    { id: number; attempt: number; at: number }
  >();
  const inventories = new Map<string, SourceResult>();
  const measurements = new Map<
    string,
    { value: UsageMeasurement; usage: ProviderUsage; loadedAt: number }
  >();
  const failures = new Map<string, string>();
  const pending = new Map<
    string,
    { force: boolean; promise: Promise<UsageMeasurement | null> }
  >();
  const keyOf = (
    pluginId: string,
    resource: UsageResourceList["resources"][number],
  ) =>
    JSON.stringify([
      pluginId,
      resource.id,
      resource.providerId,
      resource.scope.kind === "shared" ? null : resource.scope.hostId,
    ]);
  const isCurrent = (
    pluginId: string,
    resource: UsageResourceList["resources"][number],
  ) =>
    inventories
      .get(pluginId)
      ?.resources.some(
        (item) =>
          item.id === resource.id &&
          item.accountKey === resource.accountKey &&
          keyOf(pluginId, item) === keyOf(pluginId, resource),
      );
  const record = (key: string, usage: ProviderUsage | null) => {
    try {
      history.record(measurements.get(key)?.usage, usage);
    } catch (error) {
      pult.log.warn(`Usage history write failed: ${String(error)}`);
    }
  };
  const fetchResource = async (
    pluginId: string,
    resource: UsageResourceList["resources"][number],
    force: boolean,
  ): Promise<UsageMeasurement | null> => {
    const key = keyOf(pluginId, resource);
    const pendingKey = JSON.stringify([key, resource.accountKey]);
    const running = pending.get(pendingKey);
    if (running) {
      if (!force || running.force) return running.promise;
      await running.promise.catch(() => undefined);
      return fetchResource(pluginId, resource, force);
    }
    const promise = pult.sdk.plugins
      .callRpc({
        pluginId,
        method: usageFetchMethod,
        input: { resourceId: resource.id, refresh: force },
        outputSchema: usageSourceRpcContract[usageFetchMethod].output,
        signal: AbortSignal.timeout(45_000),
      })
      .then((raw) => {
        if (!isCurrent(pluginId, resource)) return null;
        const value = normalizeUsageMeasurement({
          ...raw,
          accountKey: raw.accountKey ?? resource.accountKey ?? null,
        });
        const previous = measurements.get(key);
        if (
          value.accountKey &&
          previous &&
          previous.value.accountKey !== value.accountKey
        )
          measurements.delete(key);
        if (value.usage.status === "error") {
          record(key, null);
          failures.set(
            key,
            value.usage.message || "Usage could not be refreshed.",
          );
          return value;
        }
        const usage = normalizedUsage(value, key);
        const cached = measurements.get(key);
        if (
          usage.status === "ok" &&
          cached?.usage.status === "ok" &&
          usage.observedAt !== null &&
          cached.usage.observedAt !== null &&
          (usage.observedAt < cached.usage.observedAt ||
            (failures.has(key) && usage.observedAt === cached.usage.observedAt))
        ) {
          return null;
        }
        record(key, usage);
        measurements.set(key, { value, usage, loadedAt: Date.now() });
        failures.delete(key);
        return value;
      })
      .finally(() => pending.delete(pendingKey));
    pending.set(pendingKey, { force, promise });
    return promise;
  };
  const knownAccounts = (providerId: string): Set<string> => {
    const accounts = new Set<string>();
    for (const source of inventories.values()) {
      for (const resource of source.resources) {
        if (resource.providerId !== providerId) continue;
        const key = keyOf(source.pluginId, resource);
        accounts.add(
          measurements.get(key)?.value.accountKey ?? resource.accountKey ?? key,
        );
      }
    }
    return accounts;
  };

  const publish = (
    account: string | null,
    threshold: number,
    notice: Omit<LimitNotification, "id" | "retryAt">,
    windowLabel = notice.windowLabel,
  ): number | null => {
    const entry = recordThreshold({
      ...notice,
      windowLabel,
      account,
      threshold,
      onlyAccount: knownAccounts(notice.providerId).size <= 1,
    });
    if (entry?.publish) {
      pult.realtime.publish(limitReachedChannel, {
        id: entry.id,
        retryAt: null,
        ...notice,
      });
    }
    return entry?.id ?? null;
  };

  const observeUsage = (
    resource: Pick<Resource, "accountKey" | "providerId">,
    resourceKey: string,
    measurement: UsageMeasurement,
    notificationFrequency: string,
  ) => {
    const step = notificationSteps.get(notificationFrequency);
    if (step === undefined || measurement.usage.status !== "ok") return;
    const account =
      measurement.accountKey ?? resource.accountKey ?? resourceKey;
    for (const window of measurement.usage.windows) {
      if (window.kind !== "five-hour" && window.kind !== "weekly") continue;
      const reset =
        window.resetsAt === null ? NaN : Date.parse(window.resetsAt);
      const resetsAt = Number.isFinite(reset) ? reset : null;
      if (resetsAt !== null && resetsAt <= Date.now()) continue;
      const usedPercent = Math.min(100, Math.floor(window.usedPercent));
      const threshold =
        usedPercent === 100 ? 100 : Math.floor(usedPercent / step) * step;
      publish(account, threshold, {
        providerId: resource.providerId,
        windowLabel: window.label,
        resetsAt,
        usedPercent,
        blocked: threshold === 100,
      });
    }
  };

  const readUsage = async (request: UsageRequest): Promise<UsageSnapshot> => {
    const hostId = request.machineIds?.find((id) => !id.startsWith("source:"));
    const [hosts, sources, providers, config, { notificationFrequency }] =
      await Promise.all([
        pult.sdk.hosts
          .list()
          .then((hosts) => hosts.filter((host) => host.type !== "ephemeral")),
        pult.sdk.plugins.experimental_discoverRpc({ method: usageListMethod }),
        pult.sdk.providers
          .list(
            hostId === undefined
              ? { capability: "usage" }
              : { capability: "usage", hostId },
          )
          .catch(() => []),
        pult.sdk.system.config().catch(() => null),
        settings.get(),
      ]);
    hosts.sort(
      (a, b) =>
        Number(b.id === config?.primaryHostId) -
        Number(a.id === config?.primaryHostId),
    );
    for (const id of inventories.keys())
      if (!sources.some((source) => source.pluginId === id))
        inventories.delete(id);
    for (let offset = 0; offset < sources.length; offset += 3) {
      await Promise.all(
        sources.slice(offset, offset + 3).map(async (source) => {
          try {
            const inventory = await pult.sdk.plugins.callRpc({
              pluginId: source.pluginId,
              method: usageListMethod,
              input: {},
              outputSchema: usageSourceRpcContract[usageListMethod].output,
              signal: AbortSignal.timeout(45_000),
            });
            inventories.set(source.pluginId, {
              pluginId: source.pluginId,
              label: inventory.label ?? null,
              resources: inventory.resources,
              error: null,
            });
          } catch {
            const previous = inventories.get(source.pluginId);
            inventories.set(source.pluginId, {
              pluginId: source.pluginId,
              label: previous?.label ?? null,
              resources: previous?.resources ?? [],
              error: "Usage resources could not be listed.",
            });
          }
        }),
      );
    }
    const keys = new Set(
      [...inventories.values()].flatMap((source) =>
        source.resources.map((resource) => {
          const key = keyOf(source.pluginId, resource);
          const cached = measurements.get(key);
          if (
            cached &&
            resource.accountKey &&
            resource.accountKey !== cached.value.accountKey
          ) {
            measurements.delete(key);
            failures.delete(key);
          }
          return key;
        }),
      ),
    );
    for (const key of [...measurements.keys(), ...failures.keys()])
      if (!keys.has(key)) {
        measurements.delete(key);
        failures.delete(key);
      }
    const selected = [...inventories.values()].flatMap((source) =>
      source.resources
        .filter((resource) => {
          const machineId =
            resource.scope.kind === "shared"
              ? `source:${source.pluginId}`
              : resource.scope.hostId;
          return (
            request.providerIds.includes(resource.providerId) &&
            (request.machineIds === null ||
              request.machineIds.includes(machineId)) &&
            (resource.scope.kind === "shared" ||
              hosts.some(
                (host) =>
                  resource.scope.kind === "host" &&
                  host.id === resource.scope.hostId &&
                  host.status === "connected",
              ))
          );
        })
        .map((resource) => ({ source, resource })),
    );
    for (let offset = 0; offset < selected.length; offset += 3) {
      await Promise.all(
        selected.slice(offset, offset + 3).map(async ({ source, resource }) => {
          const key = keyOf(source.pluginId, resource);
          const cached = measurements.get(key);
          if (
            !request.force &&
            cached &&
            Date.now() - cached.loadedAt < request.maxAgeMs
          )
            return;
          try {
            const measurement = await fetchResource(
              source.pluginId,
              resource,
              request.force,
            );
            if (measurement)
              observeUsage(resource, key, measurement, notificationFrequency);
          } catch {
            if (!isCurrent(source.pluginId, resource)) return;
            record(key, null);
            failures.set(key, "Usage could not be refreshed.");
          }
        }),
      );
    }
    const machines: UsageMachine[] = hosts.map((host) => ({
      id: host.id,
      displayName: host.name,
      status: host.status,
      providers: [],
      error: null,
    }));
    const candidates: Array<{
      source: SourceResult;
      resource: UsageResourceList["resources"][number];
      machineId: string;
    }> = [];
    for (const source of inventories.values()) {
      const hasShared =
        source.label !== null ||
        source.resources.some((resource) => resource.scope.kind === "shared");
      if (hasShared || (source.error !== null && source.resources.length === 0))
        machines.push({
          id: `source:${source.pluginId}`,
          displayName:
            source.label ??
            sources.find((item) => item.pluginId === source.pluginId)
              ?.displayName ??
            source.pluginId,
          status: "connected",
          providers: [],
          error: source.error,
        });
      for (const resource of source.resources) {
        const machineId =
          resource.scope.kind === "shared"
            ? `source:${source.pluginId}`
            : resource.scope.hostId;
        candidates.push({ source, resource, machineId });
      }
    }
    for (const machine of machines) {
      const visible = selectUsageResources(
        candidates.filter((candidate) => candidate.machineId === machine.id),
        ({ source, resource }) => ({
          ...resource,
          accountKey:
            measurements.get(keyOf(source.pluginId, resource))?.value
              .accountKey ?? resource.accountKey,
        }),
      );
      for (const { source, resource } of visible) {
        const key = keyOf(source.pluginId, resource);
        const cached = measurements.get(key);
        const provider = resourceProvider(
          resource,
          cached?.usage ?? null,
          source.pluginId,
          providers,
        );
        const error = failures.get(key) ?? source.error;
        if (error !== null) {
          if (provider.usage === null)
            provider.usage = { status: "error", message: error };
          else provider.refreshError = error;
        }
        machine.providers.push(provider);
      }
    }
    const providerOrder = new Map(
      providers.map((provider, index) => [provider.id, index]),
    );
    for (const machine of machines)
      machine.providers.sort(
        (a, b) =>
          (providerOrder.get(a.providerId) ?? Number.MAX_SAFE_INTEGER) -
          (providerOrder.get(b.providerId) ?? Number.MAX_SAFE_INTEGER),
      );
    return { machines };
  };
  pult.rpc.register(
    providerUsageRpcContract,
    {
      getUsage: readUsage,
      async getUsageHistory({ historyId }) {
        return { samples: history.samples(historyId) };
      },
      async compareUsage({ machineId, providerId, comparison }) {
        const { machines } = await readUsage({
          machineIds: [machineId],
          providerIds: [providerId],
          force: false,
          maxAgeMs: 60_000,
        });
        const accounts =
          machines
            .find((machine) => machine.id === machineId)
            ?.providers.filter(
              (provider) => provider.providerId === providerId,
            ) ?? [];
        return {
          rows: compareAccounts(accounts, comparison).map(
            ({ account, quota }) => ({ account, quota }),
          ),
        };
      },
    },
    { experimental_discoverable: true },
  );
  const markDirty = () => {
    for (const value of measurements.values()) value.loadedAt = 0;
  };
  pult.events.on("thread.active", ({ thread }) => {
    dueProviders.add(thread.providerId);
  });
  pult.events.on("thread.idle", ({ thread }) => {
    markDirty();
    dueProviders.add(thread.providerId);
  });
  pult.events.on("thread.failed", markDirty);

  pult.background.service("limit-notifications", {
    async start(signal) {
      while (!signal.aborted) {
        await wait(60_000, undefined, { signal }).catch(() => {});
        if (signal.aborted || !dueProviders.size) continue;
        const providerIds = [...dueProviders];
        dueProviders.clear();
        try {
          if ((await settings.get()).notificationFrequency === "Off") continue;
          await readUsage({
            force: false,
            machineIds: null,
            maxAgeMs: 60_000,
            providerIds,
          });
        } catch (error) {
          pult.log.warn(`Limit notification refresh failed: ${String(error)}`);
        }
      }
    },
  });

  pult.events.on("turn.failed", async (event) => {
    const limits = event.rateLimits;
    const subscription = limits?.kind === "subscription-window";
    if (limits && limits.kind !== "unknown" && !subscription) return;
    if (
      limits?.status !== "blocked" &&
      event.errorInfo?.category !== "rate-limit"
    )
      return;
    if ((await settings.get()).notificationFrequency === "Off") return;
    const providerId =
      limits?.providerId ??
      (await pult.sdk.threads.get({ threadId: event.threadId })).providerId;
    const windows = subscription
      ? limits.windows.filter((window) => window.status === "blocked")
      : [];
    const latest = windows.reduce<(typeof windows)[number] | null>(
      (current, window) =>
        current === null || (window.resetsAtMs ?? 0) > (current.resetsAtMs ?? 0)
          ? window
          : current,
      null,
    );
    const resetsAt = latest?.resetsAtMs ?? null;
    const reportedLabel = latest?.label ?? null;
    const windowLabel =
      providerId === "codex" && reportedLabel === "Current session"
        ? "Five-hour limit"
        : reportedLabel;
    const accounts = knownAccounts(providerId);
    const account = accounts.size === 1 ? ([...accounts][0] ?? null) : null;
    const identityLabel = windowLabel ?? latest?.providerKey ?? null;
    const id = publish(
      account,
      100,
      {
        providerId,
        windowLabel,
        resetsAt,
        usedPercent: latest === null ? null : 100,
        blocked: true,
      },
      identityLabel,
    );
    if (id === null) return;

    const at = Date.now();
    for (const [threadId, previous] of blockedByThread) {
      if (at - previous.at > 60_000) blockedByThread.delete(threadId);
    }
    blockedByThread.set(event.threadId, {
      id,
      attempt: event.attemptNumber + 1,
      at,
    });

    try {
      const rows = await pult.sdk.threads.queue.list({
        threadId: event.threadId,
      });
      for (const entry of rows) publishRetry(entry, entry.sendAt);
    } catch (error) {
      pult.log.warn(`Limit retry lookup failed: ${String(error)}`);
    }
  });

  function publishRetry(
    entry: {
      threadId: string;
      payload:
        | { kind: "inline" }
        | { kind: "retry"; attempt: number; reason: string };
    },
    retryAt: number | null,
  ) {
    const pending = blockedByThread.get(entry.threadId);
    if (
      !pending ||
      entry.payload.kind !== "retry" ||
      entry.payload.attempt !== pending.attempt ||
      entry.payload.reason !== "Rate limited"
    )
      return;
    pult.realtime.publish(limitRetryChannel, { id: pending.id, retryAt });
  }
  pult.events.on("message.queued", ({ entry }) =>
    publishRetry(entry, entry.sendAt),
  );
  pult.events.on("message.cancelled", ({ entry }) => publishRetry(entry, null));
  pult.events.on("message.dispatched", ({ entry }) =>
    publishRetry(entry, null),
  );
}
