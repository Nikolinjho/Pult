import {
  normalizeUsageMeasurement,
  selectUsageResources,
} from "./usage-normalization.js";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod/mini";
import { setTimeout as wait } from "node:timers/promises";
import {
  limitReachedChannel,
  limitRetryChannel,
  type LimitNotification,
} from "./limit-notification.js";
import {
  usageSnapshotSchema,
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
  usage: Resource["usage"] | undefined,
): ProviderUsage | null {
  if (usage === undefined) return null;
  switch (usage.status) {
    case "ok":
      return {
        status: "ok",
        accountEmail: usage.accountEmail || null,
        planLabel: usage.planLabel || null,
        windows: usage.windows.map((window) => ({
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
  ReturnType<BbPluginApi["sdk"]["providers"]["list"]>
>[number];

function normalizedProvider(
  provider: Pick<
    Provider,
    "id" | "displayName" | "logoUrl" | "icon" | "strings"
  >,
  usage: Resource["usage"] | undefined,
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
    usage: normalizedUsage(usage),
  };
}

function resourceProvider(
  resource: UsageResourceList["resources"][number],
  measurement: UsageMeasurement | undefined,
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
      measurement?.usage,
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
        ? (measurement?.usage.accountEmail ?? resource.label)
        : null,
  };
}

export default function providerUsagePlugin(bb: BbPluginApi): void {
  const settings = bb.settings.define({
    notificationFrequency: {
      type: "select",
      label: "Limit notifications",
      description:
        "Show alerts near Provider usage when subscription windows reach these thresholds.",
      options: ["80% and 100%", "Every 20%", "Off"],
      default: "80% and 100%",
    },
  });
  const dueProviders = new Set<string>();
  const observed = new Map<
    string,
    { id: number; threshold: number; at: number }
  >();
  const blockedByThread = new Map<
    string,
    { id: number; attempt: number; at: number }
  >();
  let nextNoticeId = 0;
  const inventories = new Map<string, SourceResult>();
  const measurements = new Map<
    string,
    { value: UsageMeasurement; loadedAt: number }
  >();
  const failures = new Map<string, string>();
  const pending = new Map<
    string,
    { force: boolean; promise: Promise<UsageMeasurement> }
  >();
  const keyOf = (pluginId: string, resourceId: string) =>
    JSON.stringify([pluginId, resourceId]);
  const fetchResource = async (
    pluginId: string,
    resourceId: string,
    force: boolean,
  ): Promise<UsageMeasurement> => {
    const key = keyOf(pluginId, resourceId);
    const running = pending.get(key);
    if (running) {
      if (!force || running.force) return running.promise;
      await running.promise.catch(() => undefined);
      return fetchResource(pluginId, resourceId, force);
    }
    const promise = bb.sdk.plugins
      .callRpc({
        pluginId,
        method: usageFetchMethod,
        input: { resourceId, refresh: force },
        outputSchema: usageSourceRpcContract[usageFetchMethod].output,
        signal: AbortSignal.timeout(45_000),
      })
      .then((raw) => {
        const value = normalizeUsageMeasurement(raw);
        if (value.usage.status === "error") {
          failures.set(
            key,
            value.usage.message || "Usage could not be refreshed.",
          );
          return value;
        }
        measurements.set(key, { value, loadedAt: Date.now() });
        failures.delete(key);
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, { force, promise });
    return promise;
  };
  const publish = (
    identity: string,
    threshold: number,
    notice: Omit<LimitNotification, "id" | "retryAt">,
  ): number => {
    const now = Date.now();
    for (const [key, value] of observed) {
      if (now - value.at > 8 * 24 * 60 * 60_000) observed.delete(key);
    }
    const previous = observed.get(identity);
    if (previous && previous.threshold >= threshold) return previous.id;
    const id = ++nextNoticeId;
    observed.set(identity, { id, threshold, at: now });
    bb.realtime.publish(limitReachedChannel, { id, retryAt: null, ...notice });
    return id;
  };

  const knownAccounts = (providerId: string): Set<string> => {
    const accounts = new Set<string>();
    for (const source of inventories.values()) {
      for (const resource of source.resources) {
        if (resource.providerId !== providerId) continue;
        const key = keyOf(source.pluginId, resource.id);
        accounts.add(
          measurements.get(key)?.value.accountKey ?? resource.accountKey ?? key,
        );
      }
    }
    return accounts;
  };

  const limitIdentity = (
    providerId: string,
    account: string | null,
    label: string | null,
    reset: number | null,
  ): string =>
    JSON.stringify([
      providerId,
      account,
      label
        ?.toLowerCase()
        .replace(/\s*[·–—]\s*/gu, " ")
        .replace(/\s+limit$/u, "") ?? null,
      reset,
    ]);

  const observeUsage = (
    resource: Pick<Resource, "accountKey" | "providerId">,
    resourceKey: string,
    measurement: UsageMeasurement,
    notificationFrequency: string,
  ) => {
    if (notificationFrequency === "Off" || measurement.usage.status !== "ok")
      return;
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
        notificationFrequency === "Every 20%"
          ? Math.floor(usedPercent / 20) * 20
          : usedPercent >= 100
            ? 100
            : usedPercent >= 80
              ? 80
              : 0;
      const reportedWithoutAccount = limitIdentity(
        resource.providerId,
        null,
        window.label,
        resetsAt,
      );
      const identity =
        resetsAt !== null &&
        observed.has(reportedWithoutAccount) &&
        knownAccounts(resource.providerId).size === 1
          ? reportedWithoutAccount
          : limitIdentity(resource.providerId, account, window.label, resetsAt);
      if (threshold === 0) {
        if (resetsAt === null && usedPercent < 20) observed.delete(identity);
        continue;
      }
      publish(identity, threshold, {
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
        bb.sdk.hosts
          .list()
          .then((hosts) => hosts.filter((host) => host.type !== "ephemeral")),
        bb.sdk.plugins.experimental_discoverRpc({ method: usageListMethod }),
        bb.sdk.providers
          .list(
            hostId === undefined
              ? { capability: "usage" }
              : { capability: "usage", hostId },
          )
          .catch(() => []),
        bb.sdk.system.config().catch(() => null),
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
            const inventory = await bb.sdk.plugins.callRpc({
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
        source.resources.map((resource) => keyOf(source.pluginId, resource.id)),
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
          const key = keyOf(source.pluginId, resource.id);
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
              resource.id,
              request.force,
            );
            observeUsage(resource, key, measurement, notificationFrequency);
          } catch {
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
          accountKey: measurements.has(keyOf(source.pluginId, resource.id))
            ? measurements.get(keyOf(source.pluginId, resource.id))!.value
                .accountKey
            : resource.accountKey,
        }),
      );
      for (const { source, resource } of visible) {
        const key = keyOf(source.pluginId, resource.id);
        const cached = measurements.get(key);
        const provider = resourceProvider(
          resource,
          cached?.value,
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
  bb.rpc.register(providerUsageRpcContract, { getUsage: readUsage });
  const markDirty = () => {
    for (const value of measurements.values()) value.loadedAt = 0;
  };
  bb.events.on("thread.active", ({ thread }) => {
    dueProviders.add(thread.providerId);
  });
  bb.events.on("thread.idle", ({ thread }) => {
    markDirty();
    dueProviders.add(thread.providerId);
  });
  bb.events.on("thread.failed", markDirty);

  bb.background.service("limit-notifications", {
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
          bb.log.warn(`Limit notification refresh failed: ${String(error)}`);
        }
      }
    },
  });

  bb.events.on("turn.failed", async (event) => {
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
      (await bb.sdk.threads.get({ threadId: event.threadId })).providerId;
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
    const resetKey = resetsAt ?? Math.floor(Date.now() / (15 * 60_000));
    const withoutAccount = limitIdentity(
      providerId,
      null,
      identityLabel,
      resetKey,
    );
    const identity = observed.has(withoutAccount)
      ? withoutAccount
      : limitIdentity(providerId, account, identityLabel, resetKey);
    const id = publish(identity, 100, {
      providerId,
      windowLabel,
      resetsAt,
      usedPercent: latest === null ? null : 100,
      blocked: true,
    });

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
      const rows = await bb.sdk.threads.queue.list({
        threadId: event.threadId,
      });
      for (const entry of rows) publishRetry(entry, entry.sendAt);
    } catch (error) {
      bb.log.warn(`Limit retry lookup failed: ${String(error)}`);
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
    bb.realtime.publish(limitRetryChannel, { id: pending.id, retryAt });
  }
  bb.events.on("message.queued", ({ entry }) =>
    publishRetry(entry, entry.sendAt),
  );
  bb.events.on("message.cancelled", ({ entry }) => publishRetry(entry, null));
  bb.events.on("message.dispatched", ({ entry }) => publishRetry(entry, null));
}
