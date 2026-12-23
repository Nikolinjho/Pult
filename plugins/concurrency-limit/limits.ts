import type { Usage } from "./usage.js";

export const MAX_LIMIT_VALUE = 10_000;

export interface HostLimitOverride {
  readonly hostId: string;
  readonly limit: number;
}

export interface LimitConfiguration {
  readonly globalLimit: number | null;
  readonly hostOverrides: readonly HostLimitOverride[];
}

export interface ResolvedHostLimit {
  readonly limit: number;
  readonly mode: "automatic" | "override";
}

export function parseLimitValue(raw: string): number | null {
  if (!/^\d+$/u.test(raw)) return null;
  const value = Number(raw);
  return value <= MAX_LIMIT_VALUE ? value : null;
}

const GIB = 1024 ** 3;
const RESERVED_MEMORY_BYTES = 8 * GIB;
const THREAD_MEMORY_BYTES = 2 * GIB;
const PUSH_MEMORY_BYTES = 8 * GIB;

export interface HostCapacity {
  readonly availableParallelism: number;
  readonly totalMemoryBytes: number | null;
}

export type PushLimitSetting = "auto" | "off" | number;

export interface HostPushLimit {
  readonly hostId: string;
  readonly limit: Exclude<PushLimitSetting, "auto">;
}

function memorySlots(totalMemoryBytes: number, bytesPerSlot: number): number {
  return Math.max(
    1,
    Math.floor((totalMemoryBytes - RESERVED_MEMORY_BYTES) / bytesPerSlot),
  );
}

export function automaticHostLimit(capacity: HostCapacity | null): number {
  if (capacity === null) return 1;
  if (capacity.totalMemoryBytes === null) return capacity.availableParallelism;
  return Math.min(
    capacity.availableParallelism,
    memorySlots(capacity.totalMemoryBytes, THREAD_MEMORY_BYTES),
  );
}

export function automaticPushLimit(capacity: HostCapacity | null): number {
  if (capacity === null || capacity.totalMemoryBytes === null) return 1;
  return memorySlots(capacity.totalMemoryBytes, PUSH_MEMORY_BYTES);
}

export function resolvePushLimit(
  pushLimits: readonly HostPushLimit[],
  hostId: string,
  capacity: HostCapacity | null,
): { setting: PushLimitSetting; automatic: number; effective: number | null } {
  const setting =
    pushLimits.find((candidate) => candidate.hostId === hostId)?.limit ??
    "auto";
  const automatic = automaticPushLimit(capacity);
  return {
    setting,
    automatic,
    effective:
      setting === "auto" ? automatic : setting === "off" ? null : setting,
  };
}

export function resolveHostLimit(
  configuration: LimitConfiguration,
  hostId: string,
  capacity: HostCapacity | null,
): ResolvedHostLimit {
  const override = configuration.hostOverrides.find(
    (candidate) => candidate.hostId === hostId,
  );
  return override === undefined
    ? {
        limit: automaticHostLimit(capacity),
        mode: "automatic",
      }
    : { limit: override.limit, mode: "override" };
}

export function summarizeUsage(
  view: {
    globalLimit: number | null;
    hosts: readonly { id: string; effectiveLimit: number }[];
  },
  usage: Usage,
) {
  const globalFull =
    view.globalLimit !== null && usage.runningCount >= view.globalLimit;
  const hosts = new Map<
    string,
    {
      runningCount: number;
      blockedBy: "global" | "host" | null;
      waiting: Usage["waiting"];
    }
  >();
  for (const host of view.hosts) {
    const runningCount = usage.runningByHost[host.id] ?? 0;
    hosts.set(host.id, {
      runningCount,
      blockedBy: globalFull
        ? "global"
        : runningCount >= host.effectiveLimit
          ? "host"
          : null,
      waiting: [],
    });
  }
  const unassigned: Usage["waiting"] = [];
  for (const thread of usage.waiting) {
    const host = thread.hostId === null ? undefined : hosts.get(thread.hostId);
    (host?.waiting ?? unassigned).push(thread);
  }
  return { hosts, unassigned, globalFull };
}

interface LimitConfigurationInput {
  globalLimit: number | null;
  hostOverrides: HostLimitOverride[];
}

export type LimitDraftCommit =
  | { readonly kind: "invalid" }
  | { readonly kind: "unchanged" }
  | {
      readonly kind: "changed";
      readonly configuration: LimitConfigurationInput;
    };

function parseLimitDraft(
  raw: string,
): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null };
  const value = parseLimitValue(trimmed);
  return value === null ? { ok: false } : { ok: true, value };
}

export function commitGlobalLimitDraft(
  configuration: LimitConfiguration,
  draft: string,
): LimitDraftCommit {
  const parsed = parseLimitDraft(draft);
  if (!parsed.ok) return { kind: "invalid" };
  if (parsed.value === configuration.globalLimit) return { kind: "unchanged" };
  return {
    kind: "changed",
    configuration: {
      globalLimit: parsed.value,
      hostOverrides: [...configuration.hostOverrides],
    },
  };
}

export function commitHostLimitDraft(
  configuration: LimitConfiguration,
  hostId: string,
  draft: string,
): LimitDraftCommit {
  const parsed = parseLimitDraft(draft);
  if (!parsed.ok) return { kind: "invalid" };
  const existing = configuration.hostOverrides.find(
    (override) => override.hostId === hostId,
  );
  if (parsed.value === (existing?.limit ?? null)) return { kind: "unchanged" };
  const hostOverrides = configuration.hostOverrides.filter(
    (override) => override.hostId !== hostId,
  );
  if (parsed.value !== null)
    hostOverrides.push({ hostId, limit: parsed.value });
  return {
    kind: "changed",
    configuration: { globalLimit: configuration.globalLimit, hostOverrides },
  };
}
