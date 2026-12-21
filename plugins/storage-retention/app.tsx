import { toast } from "sonner";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  definePluginApp,
  experimental_Icon as PluginIcon,
  experimental_copyToClipboard,
  experimental_useUiPreference,
  usePultNavigate,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
  useSdk,
  type PluginNavPanelProps,
} from "@pult/plugin-sdk/app";
import { DatabaseRestoreIcon } from "./icons/database-restore.js";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isNonImeKey } from "@/lib/ime-keyboard";
import type {
  EntryCleanup,
  EntryCleanupInput,
  EntryCleanupStatus,
} from "./src/storage-types.js";
import { describeLeftoverCleanup } from "./src/leftover-cleanup.js";
import {
  needsForce,
  selectExternalWorktrees,
} from "./src/worktree-selection.js";
import type { storageRpc, State, Policy } from "./src/contract.js";
import {
  LARGE_FILE_MIN_BYTES,
  LARGE_FILE_NUDGE_MIN_BYTES,
} from "./src/rules.js";

type HostReport = import("./src/storage-types.js").HostStorageResponse;
type Hosts = import("./src/storage-types.js").HostStorageListResponse["hosts"];
type LargeFileTotals = NonNullable<HostReport["report"]>["archivedLargeFiles"];
type Machine = Awaited<
  ReturnType<ReturnType<typeof useSdk>["hosts"]["list"]>
>[number];
function useRussian() {
  return experimental_useUiPreference("appearance.language") === "ru";
}

const PANEL = "storage";
const ARCHIVE_PRESETS = [7, 14, 30, 60, 90, 180, 365];
const DELETE_PRESETS = [7, 30, 90, 180, 365];
function bytes(value: number) {
  if (value < 1024) return `${value} B`;
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4);
  return `${Number((value / 1024 ** index).toFixed(1))} ${["B", "KB", "MB", "GB", "TB"][index]}`;
}
function ago(timestamp: number, ru = false) {
  const minutes = Math.round((Date.now() - timestamp) / 60_000);
  if (ru) {
    if (minutes < 1) return "только что";
    if (minutes < 60) return minutes + " мин назад";
    const hours = Math.round(minutes / 60);
    return hours < 24
      ? hours + " ч назад"
      : Math.round(hours / 24) + " дн. назад";
  }
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
function duration(days: number) {
  if (days % 365 === 0) return days === 365 ? "1 year" : `${days / 365} years`;
  if (days % 7 === 0 && days <= 28)
    return days === 7 ? "1 week" : `${days / 7} weeks`;
  return days === 1 ? "1 day" : `${days} days`;
}
function plural(count: number, noun: string, nouns = `${noun}s`) {
  return `${count.toLocaleString()} ${count === 1 ? noun : nouns}`;
}
function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

type CleanupCompletion = {
  description: string;
  freedBytes: number | null;
  removedInstances: number | null;
};
type NotifySuccess = (
  title: string,
  result: string | CleanupCompletion,
) => void;

function freedSpace(size: number, ru: boolean) {
  return ru ? "Освобождено " + bytes(size) : bytes(size) + " freed";
}

function useStorageSuccessToast(): NotifySuccess {
  const ru = useRussian();
  const current = useRef<{
    id: string | number;
    lastAt: number;
    count: number;
    freedBytes: number | null;
    removedInstances: number | null;
    titles: Set<string>;
  } | null>(null);
  return useCallback(
    (title, result) => {
      const completion =
        typeof result === "string"
          ? { description: result, freedBytes: null, removedInstances: null }
          : result;
      const now = Date.now();
      const batch = current.current;
      if (batch === null || now - batch.lastAt >= 5000) {
        const next = {
          id: toast.success(title, {
            description: completion.description,
            duration: 5000,
            onDismiss: () => {
              if (current.current === next) current.current = null;
            },
            onAutoClose: () => {
              if (current.current === next) current.current = null;
            },
          }),
          lastAt: now,
          count: 1,
          freedBytes: completion.freedBytes,
          removedInstances: completion.removedInstances,
          titles: new Set([title]),
        };
        current.current = next;
        return;
      }
      batch.lastAt = now;
      batch.count++;
      batch.titles.add(title);
      batch.freedBytes =
        batch.freedBytes === null || completion.freedBytes === null
          ? null
          : batch.freedBytes + completion.freedBytes;
      batch.removedInstances =
        batch.removedInstances === null || completion.removedInstances === null
          ? null
          : batch.removedInstances + completion.removedInstances;
      toast.success(
        ru
          ? batch.removedInstances === null
            ? "Действий завершено · " + batch.count
            : "Удалено экземпляров · " + batch.removedInstances
          : batch.removedInstances === null
            ? `${plural(batch.count, "storage action")} completed`
            : `${plural(batch.removedInstances, "instance")} deleted`,
        {
          id: batch.id,
          duration: 5000,
          description: [
            ...(batch.removedInstances === null ? [...batch.titles] : []),
            ...(batch.freedBytes === null
              ? []
              : [freedSpace(batch.freedBytes, ru)]),
          ].join(" · "),
        },
      );
    },
    [ru],
  );
}

type ActionFeedback = {
  completed: string;
  failed: string;
  description: string;
  id?: string;
  background?: boolean;
};
function cleanupFeedback(
  ru: boolean,
  kind:
    | "development"
    | "orphans"
    | "worktrees"
    | "externalWorktrees"
    | "largeFileCleanup"
    | "archivedFileCleanup",
  hostId: string | null,
  description: string,
): ActionFeedback {
  const titles = ru
    ? ({
        development: [
          "Данные среды разработки удалены",
          "Не удалось удалить данные среды разработки",
        ],
        orphans: [
          "Файлы удалённых тредов очищены",
          "Не удалось очистить файлы удалённых тредов",
        ],
        worktrees: [
          "Очистка оставшихся рабочих копий завершена",
          "Не удалось очистить оставшиеся рабочие копии",
        ],
        externalWorktrees: [
          "Рабочие копии удалены",
          "Не удалось удалить рабочие копии",
        ],
        largeFileCleanup: [
          "Крупные файлы из архива удалены",
          "Не удалось удалить крупные файлы из архива",
        ],
        archivedFileCleanup: [
          "Файлы архивных тредов удалены",
          "Не удалось удалить файлы архивных тредов",
        ],
      } as const)
    : ({
        development: [
          "Development data deleted",
          "Couldn’t delete development data",
        ],
        orphans: ["Orphaned files deleted", "Couldn’t delete orphaned files"],
        worktrees: [
          "Leftover worktree cleanup finished",
          "Couldn’t clean up leftover worktrees",
        ],
        externalWorktrees: ["Worktrees removed", "Couldn’t remove worktrees"],
        largeFileCleanup: [
          "Large archived files deleted",
          "Couldn’t delete large archived files",
        ],
        archivedFileCleanup: [
          "Archived thread files deleted",
          "Couldn’t delete archived thread files",
        ],
      } as const);
  const [completed, failed] = titles[kind];
  return {
    completed,
    failed,
    description,
    background: true,
    id: `storage:${hostId ?? "all"}:${kind}`,
  };
}
type WaitForEntryCleanup = (
  id: string,
) => Promise<Extract<EntryCleanupStatus, { state: "completed" }>["result"]>;
type RequestScan = <T>(hostIds: string[], work: () => Promise<T>) => Promise<T>;
type StorageData = {
  request: number;
  state: State;
  hosts: Hosts;
  entryCleanups: EntryCleanup[];
  machines: Record<string, Machine>;
  primaryHostId: string | null;
};

function StoragePanel(props: PluginNavPanelProps) {
  const ru = useRussian();
  const rpc = useRpc<typeof storageRpc>();
  const sdk = useSdk();
  const notifySuccess = useStorageSuccessToast();
  const [data, setData] = useState<StorageData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const stateRevision = useRef(0);
  const refreshRevision = useRef(0);
  const updateState = useCallback((state: State) => {
    stateRevision.current++;
    setData((current) => (current === null ? null : { ...current, state }));
  }, []);
  const refresh = useCallback(async () => {
    const revision = stateRevision.current;
    const request = ++refreshRevision.current;
    try {
      const [state, reports, machines, config] = await Promise.all([
        rpc.call("state", null),
        rpc.call("hosts", null),
        sdk.hosts.list({ type: "persistent" }),
        sdk.system.config(),
      ]);
      if (request !== refreshRevision.current) return;
      setData((current) => ({
        state:
          revision === stateRevision.current || current === null
            ? state
            : current.state,
        request,
        hosts: reports.hosts,
        entryCleanups: reports.entryCleanups,
        machines: Object.fromEntries(machines.map((host) => [host.id, host])),
        primaryHostId: config.primaryHostId,
      }));
      setLoadError(null);
    } catch (error) {
      if (request === refreshRevision.current) setLoadError(message(error));
    }
  }, [rpc, sdk]);
  const previousScans = useRef(
    new Map<string, { scannedAt: number | undefined; status: string }>(),
  );
  const requestedScans = useRef(new Set<string>());
  const requestScan = useCallback<RequestScan>(async (hostIds, work) => {
    for (const id of hostIds) requestedScans.current.add(id);
    try {
      return await work();
    } catch (error) {
      for (const id of hostIds) requestedScans.current.delete(id);
      throw error;
    }
  }, []);
  const previousJobs = useRef(new Map<string, string>());
  const observedHosts = useRef(new Set<string>());
  const previousRemovals = useRef(new Map<string, Map<string, string>>());
  useEffect(() => {
    for (const host of data?.hosts ?? []) {
      const previousScan = previousScans.current.get(host.hostId);
      if (previousScan && requestedScans.current.has(host.hostId)) {
        const description = data?.machines[host.hostId]?.name ?? host.hostId;
        if (host.scan.state === "failed" && previousScan.status !== "failed") {
          requestedScans.current.delete(host.hostId);
          toast.error(
            ru ? "Не удалось просканировать хранилище" : "Storage scan failed",
            {
              description: `${description} · ${host.scan.message}`,
            },
          );
        } else if (
          host.scan.state === "idle" &&
          host.report &&
          previousScan.scannedAt !== host.report.scannedAt
        ) {
          requestedScans.current.delete(host.hostId);
          notifySuccess(
            ru ? "Хранилище проверено" : "Storage scan completed",
            description,
          );
        }
      }
      previousScans.current.set(host.hostId, {
        scannedAt: host.report?.scannedAt,
        status: host.scan.state,
      });
      const statuses = [
        { kind: "largeFileCleanup" as const, job: host.largeFileCleanup },
        { kind: "archivedFileCleanup" as const, job: host.archivedFileCleanup },
        ...host.maintenanceJobs.map((job) => ({
          kind: "maintenance" as const,
          job,
        })),
      ];
      for (const { kind, job } of statuses) {
        const key = `${host.hostId}:${"kind" in job ? job.kind : kind}`;
        const signature = JSON.stringify(job);
        const previous = previousJobs.current.get(key);
        if (
          observedHosts.current.has(host.hostId) &&
          previous !== signature &&
          job.state !== "idle"
        ) {
          const machine = data?.machines[host.hostId]?.name ?? host.hostId;
          const feedback = cleanupFeedback(
            ru,
            "kind" in job
              ? job.kind
              : kind === "largeFileCleanup"
                ? "largeFileCleanup"
                : "archivedFileCleanup",
            host.hostId,
            machine,
          );
          if (job.state === "failed")
            toast.error(feedback.failed, {
              id: feedback.id,
              description: `${machine} · ${job.message}`,
            });
          if (job.state === "completed")
            notifySuccess(feedback.completed, {
              description: `${machine} · ${
                "message" in job
                  ? `${job.message}${job.freedBytes ? ` · ${freedSpace(job.freedBytes, ru)}` : ""}`
                  : `${freedSpace(job.clearedBytes, ru)}`
              }`,
              freedBytes:
                "clearedBytes" in job
                  ? job.clearedBytes
                  : "freedBytes" in job
                    ? job.freedBytes
                    : null,
              removedInstances: null,
            });
        }
        previousJobs.current.set(key, signature);
      }
      const seen = previousRemovals.current.get(host.hostId);
      const next = new Map<string, string>();
      for (const removal of host.externalWorktreeRemovals) {
        const signature = JSON.stringify(removal);
        next.set(removal.path, signature);
        if (seen === undefined || seen.get(removal.path) === signature)
          continue;
        const id = worktreeRemovalToastId(host.hostId, removal.path);
        if (removal.state === "completed")
          notifySuccess(ru ? "Рабочая копия удалена" : "Worktree removed", {
            description: `${removal.path} · ${freedSpace(removal.removedBytes, ru)}`,
            freedBytes: removal.removedBytes,
            removedInstances: null,
          });
        else if (removal.state === "skipped" || removal.state === "failed")
          toast.error(
            ru
              ? "Не удалось удалить рабочую копию"
              : "Couldn’t remove worktree",
            {
              id,
              description: `${removal.path} · ${
                removal.state === "skipped"
                  ? EXTERNAL_WORKTREE_SKIP_REASONS[removal.reasons[0]!]
                  : removal.message
              }`,
            },
          );
      }
      previousRemovals.current.set(host.hostId, next);
      observedHosts.current.add(host.hostId);
    }
  }, [data, notifySuccess, ru]);
  const refreshPolicy = async () => {
    const revision = stateRevision.current;
    try {
      const state = await rpc.call("state", null);
      if (revision === stateRevision.current) updateState(state);
    } catch (error) {
      toast.error(
        ru
          ? "Не удалось обновить настройки очистки"
          : "Couldn’t refresh retention settings",
        {
          description: message(error),
        },
      );
    }
  };
  const entryWaiters = useRef(
    new Map<
      string,
      { after: number; settle: (status: EntryCleanupStatus | null) => void }
    >(),
  );
  const waitForEntryCleanup = useCallback<WaitForEntryCleanup>(
    (id) =>
      new Promise((resolve, reject) => {
        entryWaiters.current.set(id, {
          after: refreshRevision.current + 1,
          settle: (status) => {
            if (status === null)
              reject(
                new Error(
                  "Storage was restarted before this cleanup finished. Scan the machine to see what was removed",
                ),
              );
            else if (status.state === "failed")
              reject(new Error(status.message));
            else if (status.state === "completed") resolve(status.result);
          },
        });
        void refresh();
      }),
    [refresh],
  );
  useEffect(() => {
    if (data === null) return;
    for (const [id, waiter] of entryWaiters.current) {
      const entry = data.entryCleanups.find((cleanup) => cleanup.id === id);
      if (
        entry
          ? entry.status.state !== "completed" &&
            entry.status.state !== "failed"
          : data.request < waiter.after
      )
        continue;
      entryWaiters.current.delete(id);
      waiter.settle(entry?.status ?? null);
    }
  }, [data]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useRealtime("changed", () => {
    void refresh();
  });
  useRealtime("policy-changed", () => {
    void refreshPolicy();
  });
  const connection = useRealtimeConnectionState();
  const previousConnection = useRef(connection);
  useEffect(() => {
    const previous = previousConnection.current;
    previousConnection.current = connection;
    if (previous === "reconnecting" && connection === "connected")
      void refresh();
  }, [connection, refresh]);
  return (
    <StoragePage
      key={props.subPath}
      hostId={props.subPath || null}
      data={data}
      loadError={loadError}
      refresh={refresh}
      waitForEntryCleanup={waitForEntryCleanup}
      notifySuccess={notifySuccess}
      updateState={updateState}
      requestScan={requestScan}
    />
  );
}

function StoragePage({
  hostId,
  data,
  loadError,
  refresh,
  waitForEntryCleanup,
  updateState,
  notifySuccess,
  requestScan,
}: {
  hostId: string | null;
  data: StorageData | null;
  loadError: string | null;
  refresh: () => Promise<void>;
  waitForEntryCleanup: WaitForEntryCleanup;
  updateState: (state: State) => void;
  notifySuccess: NotifySuccess;
  requestScan: RequestScan;
}) {
  const rpc = useRpc<typeof storageRpc>();
  const navigate = usePultNavigate();
  const ru = useRussian();
  const state = data?.state ?? null;
  const hosts = data?.hosts ?? [];
  const machines = data?.machines ?? {};
  const primaryHostId = data?.primaryHostId ?? null;
  const detail = hosts.find((host) => host.hostId === hostId) ?? null;
  const [savingSetting, setSavingSetting] = useState(false);
  const settingSavePending = useRef(false);
  const pendingActions = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  function setPendingAction(id: string, active: boolean) {
    if (active) pendingActions.current.add(id);
    else pendingActions.current.delete(id);
    setPending(new Set(pendingActions.current));
  }
  const busyActions = new Set(pending);
  for (const host of hosts) {
    const jobs = [
      { kind: "largeFileCleanup", job: host.largeFileCleanup },
      { kind: "archivedFileCleanup", job: host.archivedFileCleanup },
      ...host.maintenanceJobs.flatMap((job) =>
        "kind" in job ? [{ kind: job.kind, job }] : [],
      ),
    ];
    for (const { kind, job } of jobs) {
      if (job.state === "queued" || job.state === "running") {
        busyActions.add(`storage:${host.hostId}:${kind}`);
        busyActions.add(`storage:all:${kind}`);
      }
    }
    for (const removal of host.externalWorktreeRemovals) {
      if (removal.state === "queued" || removal.state === "running")
        busyActions.add(worktreeRemovalToastId(host.hostId, removal.path));
    }
  }
  for (const { target, status } of data?.entryCleanups ?? []) {
    if (status.state !== "queued" && status.state !== "running") continue;
    busyActions.add(
      target.kind === "thread"
        ? `storage:thread:${target.threadId}`
        : developmentToastId(target.hostId, target.names),
    );
  }
  const cleanupBusy = (kind: string) =>
    busyActions.has(`storage:${hostId ?? "all"}:${kind}`);
  const [unusedForDays, setUnusedForDays] = useState<number | null>(7);
  const [expandedThreadsHostId, setExpandedThreadsHostId] = useState<
    string | null
  >(null);
  const policy = state?.policy ?? null;
  const [cleanup, setCleanupState] = useState<{
    key: string;
    title: string;
    detail: string;
    action: string;
    run: () => Promise<string | CleanupCompletion>;
    alternative?: {
      action: string;
      run: () => Promise<string | CleanupCompletion>;
    };
    feedback: ActionFeedback;
  } | null>(null);
  const cleanupTrigger = useRef<HTMLElement | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmationId = useId();
  function setCleanup(value: typeof cleanup) {
    if (value)
      cleanupTrigger.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    setCleanupState(value);
  }
  useEffect(() => {
    if (cleanup) cancelButton.current?.focus();
  }, [cleanup]);
  function cancelCleanup() {
    setCleanup(null);
    cleanupTrigger.current?.focus();
  }
  async function perform<T>(
    work: () => Promise<T>,
    feedback: ActionFeedback = {
      id: `scan:${hostId ?? "all"}`,
      background: true,

      completed: ru ? "Сканирование запущено" : "Storage scan started",
      failed: ru
        ? "Не удалось запустить сканирование"
        : "Couldn’t start storage scan",
      description: hostId
        ? (machines[hostId]?.name ?? hostId)
        : ru
          ? "Машины в сети"
          : "Online machines",
    },
    success?: (result: T) => string | CleanupCompletion,
  ) {
    const id = feedback.id ?? `scan:${hostId ?? "all"}`;
    if (pendingActions.current.has(id)) return;
    setPendingAction(id, true);
    try {
      const result = await work();
      if (!feedback.background)
        notifySuccess(
          feedback.completed,
          success?.(result) || feedback.description,
        );
      await refresh();
    } catch (error) {
      toast.error(feedback.failed, {
        id,
        description: `${feedback.description} · ${message(error)}`,
      });
    } finally {
      setPendingAction(id, false);
    }
  }
  async function runEntryCleanup(input: EntryCleanupInput) {
    const { id } = await rpc.call("startEntryCleanup", input);
    return waitForEntryCleanup(id);
  }
  async function removeDevelopment(input: {
    hostId: string;
    names: string[];
    stopRunning: boolean;
  }) {
    const result = await runEntryCleanup({ kind: "development", ...input });
    if (result.kind !== "development")
      throw new Error("Unexpected cleanup result");
    return result;
  }
  async function saveSetting<K extends keyof Policy>(key: K, value: Policy[K]) {
    if (state === null || settingSavePending.current) return;
    const previous = state;
    const next = { ...state, policy: { ...state.policy, [key]: value } };
    settingSavePending.current = true;
    setSavingSetting(true);
    updateState(next);
    const description = (
      ru
        ? {
            archiveAfterDays: "Архивировать неактивные треды",
            deleteAfterDays: "Удалять архивные треды",
            deleteStorageOnArchive: "Удалять файлы треда при архивации",
            deleteDevDataOnCheckoutRemoval:
              "Удалять данные среды разработки при удалении рабочей копии",
          }
        : {
            archiveAfterDays: "Archive inactive threads",
            deleteAfterDays: "Delete archived threads",
            deleteStorageOnArchive: "Delete thread storage on archive",
            deleteDevDataOnCheckoutRemoval:
              "Delete development data when its checkout is removed",
          }
    )[key];
    try {
      updateState(await rpc.call("configure", next.policy));
    } catch (error) {
      updateState(previous);
      toast.error(
        ru ? "Не удалось сохранить настройку" : "Couldn’t save setting",
        {
          description: `${description} · ${message(error)}`,
        },
      );
    } finally {
      settingSavePending.current = false;
      setSavingSetting(false);
    }
  }
  async function runRowAction(
    key: string,
    feedback: ActionFeedback,
    work: () => Promise<string | CleanupCompletion | null>,
  ) {
    const id = feedback.id ?? key;
    if (pendingActions.current.has(id)) return;
    setPendingAction(id, true);
    try {
      const description = await work();
      if (description !== null && !feedback.background)
        notifySuccess(feedback.completed, description || feedback.description);
      await refresh();
    } catch (error) {
      toast.error(feedback.failed, {
        id,
        description: `${feedback.description} · ${message(error)}`,
      });
    } finally {
      setPendingAction(id, false);
    }
  }
  const threadRetentionOn =
    state !== null &&
    (state.policy.archiveAfterDays !== null ||
      state.policy.deleteAfterDays !== null);
  const retentionOn =
    threadRetentionOn ||
    policy?.deleteStorageOnArchive ||
    policy?.deleteDevDataOnCheckoutRemoval;
  const report = detail?.report;
  const missingDev =
    report?.developerStorage?.entries.filter(
      (entry) => entry.sourcePathState === "missing" && !entry.current,
    ) ?? [];
  const externalBytes =
    report?.externalWorktrees.reduce(
      (total, worktree) => total + worktree.sizeBytes,
      0,
    ) ?? 0;
  const unusedWorktrees = report
    ? externalWorktreeSelection(report.externalWorktrees, unusedForDays)
    : null;
  const missingDevBytes = missingDev.reduce(
    (total, entry) => total + entry.sizeBytes,
    0,
  );
  const threadsExpanded = hostId !== null && expandedThreadsHostId === hostId;
  const scanning =
    detail?.scan.state === "scanning" || pending.has(`scan:${hostId}`);
  const scanningAll =
    pending.has("scan:all") ||
    hosts.some((host) => host.scan.state === "scanning");
  const machine = hostId ? machines[hostId] : undefined;
  const offline = hostId !== null && machine?.status !== "connected";
  const locked = offline;
  function devInstancesCleanup(target: string, count: number, size: number) {
    return {
      key: "dev-instances",
      feedback: cleanupFeedback(
        ru,
        "development",
        target,
        machines[target]?.name ?? target,
      ),
      action: ru ? "Удалить экземпляры" : "Remove instances",
      title: ru
        ? "Удалить среды разработки (" + count + " шт., " + bytes(size) + ")?"
        : `Remove ${plural(count, "development instance")} (${bytes(size)})?`,
      detail: ru
        ? "Серверы будут остановлены, а базы данных, журналы и файлы тредов для сред без рабочей копии будут удалены навсегда."
        : "Delete the databases, logs, and thread files of development instances whose source checkout no longer exists. Development servers still running from those checkouts are stopped first. This can’t be undone.",
      run: async () => {
        await rpc.call("startCleanup", { hostId: target, kind: "development" });
        return "Development storage cleanup started in the background.";
      },
    };
  }
  function largeFilesCleanup(target: string | null, totals: LargeFileTotals) {
    return {
      key: "large-files",
      feedback: cleanupFeedback(
        ru,
        "largeFileCleanup",
        target,
        target
          ? (machines[target]?.name ?? target)
          : ru
            ? "Все машины в сети"
            : "All online machines",
      ),
      action: ru ? "Удалить крупные файлы" : "Delete large files",
      title: ru
        ? "Удалить крупные файлы (" +
          totals.fileCount +
          " шт., " +
          bytes(totals.bytes) +
          ")?"
        : `Delete ${totals.fileCount.toLocaleString()} large ${totals.fileCount === 1 ? "file" : "files"} (${bytes(totals.bytes)})?`,
      detail: ru
        ? "Файлы размером от " +
          bytes(LARGE_FILE_MIN_BYTES) +
          " будут удалены навсегда. Тредов в архиве под очистку · " +
          totals.threadCount +
          ". Небольшие файлы, переписка и закреплённые треды сохранятся."
        : `Delete files of ${bytes(LARGE_FILE_MIN_BYTES)} or more from ${plural(totals.threadCount, "archived thread")}. Smaller files and conversation history will be kept. Pinned threads are skipped. This can’t be undone.`,
      run: async () => {
        await rpc.call("startClearLargeFiles", { hostId: target });
        return "Large-file cleanup started in the background.";
      },
    };
  }
  const scannable = hosts.filter(
    (host) =>
      machines[host.hostId]?.status === "connected" &&
      host.scan.state !== "scanning",
  );
  const archivedLargeFiles = hosts.reduce<LargeFileTotals>(
    (totals, host) =>
      host.report && machines[host.hostId]?.status === "connected"
        ? {
            threadCount:
              totals.threadCount + host.report.archivedLargeFiles.threadCount,
            fileCount:
              totals.fileCount + host.report.archivedLargeFiles.fileCount,
            bytes: totals.bytes + host.report.archivedLargeFiles.bytes,
          }
        : totals,
    { threadCount: 0, fileCount: 0, bytes: 0 },
  );
  const suggestions =
    archivedLargeFiles.bytes >= LARGE_FILE_NUDGE_MIN_BYTES
      ? [
          {
            title: ru
              ? "Освободи " +
                bytes(archivedLargeFiles.bytes) +
                " в архивных тредах"
              : `Free up ${bytes(archivedLargeFiles.bytes)} from archived threads`,
            description: ru
              ? "Крупных файлов · " +
                archivedLargeFiles.fileCount +
                ". При удалении сохранятся небольшие файлы и переписка."
              : `${plural(archivedLargeFiles.fileCount, "file")} of ${bytes(LARGE_FILE_MIN_BYTES)} or more sit in the thread storage of ${plural(archivedLargeFiles.threadCount, "archived thread")}. Deleting them keeps smaller files like reports, and conversation history isn’t affected.`,
            action: ru ? "Удалить крупные файлы" : "Delete large files",
            cleanup: largeFilesCleanup(null, archivedLargeFiles),
          },
        ]
      : [];
  const cleanupAlternative = cleanup?.alternative;
  const cleanupConfirmation = cleanup && (
    <div
      role="region"
      aria-label={ru ? "Подтверждение очистки" : "Confirm cleanup"}
      onKeyDown={(event) => {
        if (isNonImeKey(event, "Escape") && !cancelButton.current?.disabled) {
          event.preventDefault();
          event.stopPropagation();
          cancelCleanup();
        }
      }}
      className="flex flex-col gap-3 rounded-lg bg-surface-destructive p-3 wrap-anywhere"
    >
      <div id={confirmationId} className="flex flex-col gap-1">
        <p className="text-sm font-medium text-destructive-text">
          {cleanup.title}
        </p>
        <p className="text-xs leading-snug text-subtle-foreground">
          {cleanup.key === "archived-files" && report
            ? ru
              ? "Будет удалено " +
                bytes(report.archivedFiles.bytes) +
                ". Тредов в архиве под очистку · " +
                report.archivedFiles.threadCount +
                ". Переписка и загруженные вложения сохранятся. Закреплённые и запущенные треды не затронуты. Отменить удаление нельзя."
              : `Delete ${bytes(report.archivedFiles.bytes)} of stored files from ${plural(report.archivedFiles.threadCount, "archived thread")} on this machine. Conversations and uploaded attachments are kept. Pinned and running threads are skipped. This can’t be undone.`
            : cleanup.detail}
        </p>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          ref={cancelButton}
          aria-describedby={confirmationId}
          disabled={pending.has(cleanup.feedback.id ?? "")}
          onClick={cancelCleanup}
        >
          {ru ? "Отмена" : "Cancel"}
        </Button>
        {cleanupAlternative && (
          <Button
            variant="outline"
            size="sm"
            className="h-auto min-h-8 max-w-full whitespace-normal"
            disabled={offline || busyActions.has(cleanup.feedback.id ?? "")}
            onClick={() =>
              void perform(
                async () => {
                  const done = await cleanupAlternative.run();
                  setCleanupState((current) =>
                    current === cleanup ? null : current,
                  );
                  return done;
                },
                cleanup.feedback,
                (done) => done,
              )
            }
          >
            {cleanupAlternative.action}
          </Button>
        )}
        <Button
          variant="destructive"
          size="sm"
          className="h-auto min-h-8 max-w-full whitespace-normal"
          disabled={offline || busyActions.has(cleanup.feedback.id ?? "")}
          onClick={() =>
            void perform(
              async () => {
                const done = await cleanup.run();
                setCleanupState((current) =>
                  current === cleanup ? null : current,
                );
                return done;
              },
              cleanup.feedback,
              (done) => done,
            )
          }
        >
          {busyActions.has(cleanup.feedback.id ?? "") && (
            <Icon name="Spinner" className="animate-spin" />
          )}
          {cleanup.action}
        </Button>
      </div>
    </div>
  );
  const scanNotice = scanning && (
    <p role="status" className="text-xs leading-snug text-subtle-foreground">
      {ru
        ? "Сканируем в фоне. Для больших папок может понадобиться несколько минут."
        : "Scanning in the background. Large directories may take a few minutes."}
    </p>
  );
  const storageInfo = (
    <aside
      aria-label={ru ? "Что хранится в треде?" : "What is thread storage?"}
      className="flex items-start gap-3 rounded-lg bg-muted/40 px-4 py-3"
    >
      <Icon
        name="Info"
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
      />
      <div className="min-w-0 space-y-1">
        <h2 className="text-sm font-medium">
          {ru ? "Что хранится в треде?" : "What is thread storage?"}
        </h2>
        <p className="text-xs leading-snug text-subtle-foreground">
          {ru
            ? "Здесь агент хранит планы, отчёты и временные файлы вне репозитория. При очистке они удаляются навсегда. Переписка и загруженные вложения хранятся отдельно."
            : "A place for your agent to keep things that don’t belong in the repo, like plans, reports, and scratch files you don’t want to commit. Clearing it removes those files for good. Your conversation history and uploaded attachments are kept separately."}
        </p>
      </div>
    </aside>
  );
  return (
    <div className="h-full w-full overflow-y-auto">
      <div
        className={cn(
          "mx-auto w-full max-w-3xl px-4 pb-10 pt-4 md:px-5 md:pt-5",
          hostId ? "space-y-6" : "space-y-10",
        )}
      >
        {hostId && state && (
          <header className="space-y-3">
            <button
              className="inline-flex items-center gap-1.5 text-xs leading-snug text-subtle-foreground hover:text-foreground"
              onClick={() => navigate.toPluginPanel(PANEL)}
            >
              <Icon name="ArrowLeft" className="size-4" />
              {ru ? "Все машины" : "All machines"}
            </button>
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <h1 className="min-w-0 break-words text-base font-semibold">
                    {machine?.name ?? "Machine storage"}
                  </h1>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {hostId === primaryHostId && (
                      <Pill>{ru ? "сервер" : "server"}</Pill>
                    )}
                    {machine && <MachineStatus machine={machine} />}
                  </div>
                </div>
                <p className="mt-0.5 text-xs leading-snug text-subtle-foreground">
                  {ru
                    ? "Проверь файлы и освободи место на этой машине."
                    : "Review stored files and free up space on this machine."}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={scanning || offline || !detail}
                onClick={() =>
                  void perform(() =>
                    requestScan([hostId], () =>
                      rpc.call("scanHost", { hostId }),
                    ),
                  )
                }
              >
                <Icon
                  name="RotateCcw"
                  className={scanning ? "animate-spin" : ""}
                />
                {scanning
                  ? ru
                    ? "Сканируем…"
                    : "Scanning…"
                  : report
                    ? ru
                      ? "Сканировать снова"
                      : "Rescan machine"
                    : ru
                      ? "Сканировать"
                      : "Scan machine"}
              </Button>
            </div>
          </header>
        )}
        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-surface-destructive px-4 py-3 text-sm text-destructive-text wrap-anywhere"
          >
            <p>{loadError}</p>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              {ru ? "Повторить" : "Try again"}
            </Button>
          </div>
        )}
        {!state ? (
          !loadError && (
            <DelayedLoading>
              <StorageSkeleton detail={hostId !== null} />
            </DelayedLoading>
          )
        ) : hostId ? (
          <div className="space-y-6">
            {storageInfo}
            {offline && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg bg-muted/40 px-3 py-2.5 text-xs leading-snug text-subtle-foreground"
              >
                <Icon name="CloudOff" className="mt-px size-3.5 shrink-0" />
                <p>
                  {ru
                    ? "Машина не в сети. Сканирование и очистка станут доступны после подключения."
                    : "This machine is offline. Scanning and cleanup are available once it reconnects."}
                </p>
              </div>
            )}
            {detail?.scan.state === "failed" && (
              <p
                role="alert"
                className="wrap-anywhere text-sm text-destructive-text"
              >
                {ru
                  ? "Сканирование не удалось. Повтори попытку. "
                  : "Scan failed. Try scanning again. "}
                {detail.scan.message}
              </p>
            )}
            {!report ? (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-6 py-12 text-center">
                <PluginIcon
                  name="DatabaseRestore"
                  className="size-8 text-muted-foreground"
                />
                <h2 className="text-base font-medium">
                  {scanning
                    ? ru
                      ? "Сканируем машину"
                      : "Scanning this machine"
                    : ru
                      ? "Узнай, что занимает место"
                      : "See what’s taking up space"}
                </h2>
                {scanning ? (
                  scanNotice
                ) : (
                  <p className="max-w-sm text-xs leading-snug text-subtle-foreground">
                    {ru
                      ? "Сканирование покажет, сколько места занимают файлы тредов и что можно удалить. Все файлы сохранятся."
                      : "Scan this machine to measure thread files and find storage you can clean up. Nothing is removed during a scan."}
                  </p>
                )}
              </div>
            ) : (
              <>
                <section
                  className="space-y-4 rounded-lg border border-border bg-card px-4 py-3.5"
                  aria-label={ru ? "Занятое место" : "Storage breakdown"}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-medium">
                      {report.developerStorage
                        ? ru
                          ? "Всего"
                          : "Total"
                        : ru
                          ? "Файлы тредов"
                          : "Thread storage"}
                    </p>
                    <p className="text-base font-semibold tabular-nums">
                      {bytes(
                        categories(report).reduce(
                          (total, category) => total + category.value,
                          0,
                        ),
                      )}
                    </p>
                  </div>
                  <StorageBreakdown report={report} />
                  <div className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
                    {report.disk && (
                      <p className="tabular-nums">
                        {ru
                          ? "Свободно " +
                            bytes(report.disk.freeBytes) +
                            " из " +
                            bytes(report.disk.totalBytes)
                          : "Disk space: " +
                            bytes(report.disk.freeBytes) +
                            " free of " +
                            bytes(report.disk.totalBytes)}
                      </p>
                    )}
                    <p title={new Date(report.scannedAt).toLocaleString()}>
                      {ru ? "Проверено " : "Scanned "}
                      {ago(report.scannedAt, ru)}
                    </p>
                    {scanNotice}
                  </div>
                </section>
                <ProjectWorktrees report={report} />
                <section className="space-y-3">
                  <SectionHeading title={ru ? "Очистка" : "Clean up"} />
                  <div className="divide-y divide-border rounded-lg border border-border bg-card">
                    <CleanupRow
                      title={
                        ru
                          ? "Все файлы архивных тредов"
                          : "All files in archived threads"
                      }
                      size={report.archivedFiles.bytes}
                      description={
                        ru
                          ? "Удалить файлы любого размера во всех архивных тредах, кроме закреплённых и запущенных. Переписка и загруженные вложения сохранятся."
                          : `Clear stored files of any size from ${plural(report.archivedFiles.threadCount, "archived thread")}. Pinned and running threads are skipped. Conversations and uploaded attachments are kept.`
                      }
                      action={
                        ru ? "Очистить файлы архива" : "Clear archived files"
                      }
                      busy={cleanupBusy("archivedFileCleanup")}
                      disabled={
                        locked || report.archivedFiles.threadCount === 0
                      }
                      onAction={() =>
                        setCleanup({
                          key: "archived-files",
                          feedback: cleanupFeedback(
                            ru,
                            "archivedFileCleanup",
                            report.hostId,
                            machine?.name ?? report.hostId,
                          ),
                          title: ru
                            ? "Удалить все файлы архивных тредов?"
                            : "Clear all archived thread files?",
                          action: ru
                            ? "Очистить файлы архива"
                            : "Clear archived files",
                          detail: `Delete ${bytes(report.archivedFiles.bytes)} of stored files from ${plural(report.archivedFiles.threadCount, "archived thread")} on this machine. This includes small files. Conversations and uploaded attachments will be kept. Pinned and running threads are skipped. This can’t be undone.`,
                          run: async () => {
                            await rpc.call("startClearArchivedFiles", {
                              hostId: report.hostId,
                            });
                            return "Archived-file cleanup started in the background.";
                          },
                        })
                      }
                    >
                      {cleanup?.key === "archived-files" && cleanupConfirmation}
                    </CleanupRow>
                    <CleanupRow
                      title={
                        ru
                          ? "Крупные файлы архивных тредов"
                          : "Large files in archived threads"
                      }
                      size={report.archivedLargeFiles.bytes}
                      description={
                        ru
                          ? "Файлов размером от " +
                            bytes(LARGE_FILE_MIN_BYTES) +
                            " · " +
                            report.archivedLargeFiles.fileCount +
                            ". Небольшие файлы и переписка сохранятся."
                          : report.archivedLargeFiles.fileCount
                            ? `${plural(report.archivedLargeFiles.fileCount, "file")} of ${bytes(LARGE_FILE_MIN_BYTES)} or more across ${plural(report.archivedLargeFiles.threadCount, "archived thread")}. Smaller files and conversation history are kept.`
                            : `No files of ${bytes(LARGE_FILE_MIN_BYTES)} or more in archived threads.`
                      }
                      action={
                        ru ? "Удалить крупные файлы" : "Delete large files"
                      }
                      busy={cleanupBusy("largeFileCleanup")}
                      disabled={
                        locked || report.archivedLargeFiles.fileCount === 0
                      }
                      onAction={() =>
                        setCleanup(
                          largeFilesCleanup(
                            report.hostId,
                            report.archivedLargeFiles,
                          ),
                        )
                      }
                    >
                      {cleanup?.key === "large-files" && cleanupConfirmation}
                    </CleanupRow>
                    <CleanupRow
                      title={ru ? "Файлы удалённых тредов" : "Orphaned storage"}
                      size={report.orphanBytes}
                      description={
                        ru
                          ? "После удаления треда Pult автоматически удаляет оставшиеся файлы во время простоя."
                          : "Files left behind by deleted threads. Pult cleans these up automatically while idle."
                      }
                      action={ru ? "Удалить остатки" : "Remove orphans"}
                      busy={cleanupBusy("orphans")}
                      disabled={locked || report.orphanCount === 0}
                      onAction={() =>
                        setCleanup({
                          key: "orphans",
                          feedback: cleanupFeedback(
                            ru,
                            "orphans",
                            report.hostId,
                            machine?.name ?? report.hostId,
                          ),
                          action: ru ? "Удалить остатки" : "Remove orphans",
                          title: ru
                            ? "Удалить файлы на " +
                              bytes(report.orphanBytes) +
                              "?"
                            : `Remove ${bytes(report.orphanBytes)} of orphaned storage?`,
                          detail: ru
                            ? "Папки удалённых тредов будут удалены навсегда. Остальные треды и их файлы сохранятся."
                            : "Delete folders no longer attached to a thread. Existing threads and their files will be kept. This can’t be undone.",
                          run: async () => {
                            await rpc.call("startCleanup", {
                              kind: "orphans",
                              hostId: report.hostId,
                            });
                            return "Orphan cleanup started in the background.";
                          },
                        })
                      }
                    >
                      {cleanup?.key === "orphans" && cleanupConfirmation}
                    </CleanupRow>
                    <CleanupRow
                      title={
                        ru ? "Оставшиеся рабочие копии" : "Leftover worktrees"
                      }
                      size={report.leftoverWorktreeBytes}
                      description={
                        ru
                          ? "Pult повторяет удаление рабочих копий архивных тредов. После прерывания очистки Pult удаляет копию, когда в ней нет запущенных процессов и несохранённых изменений."
                          : "Checkouts of archived threads that Pult hasn’t removed yet. Pult keeps retrying, and removes interrupted ones once nothing is running in them and they have no uncommitted changes."
                      }
                      action={ru ? "Очистить" : "Clean up"}
                      busy={cleanupBusy("worktrees")}
                      disabled={locked || report.leftoverWorktrees.length === 0}
                      onAction={() => {
                        const changed = report.leftoverWorktrees.filter(
                          (worktree) =>
                            worktree.cleanup.state === "uncommittedChanges",
                        );
                        const start = (includeUncommitted: boolean) =>
                          rpc
                            .call("startCleanup", {
                              kind: "worktrees",
                              hostId: report.hostId,
                              includeUncommitted,
                            })
                            .then(() => "Checkout cleanup started.");
                        const feedback = cleanupFeedback(
                          ru,
                          "worktrees",
                          report.hostId,
                          machine?.name ?? report.hostId,
                        );
                        if (changed.length === 0) {
                          void perform(() => start(false), feedback);
                          return;
                        }
                        const total = report.leftoverWorktrees.length;
                        setCleanup({
                          key: "leftover-worktrees",
                          feedback,
                          action: ru
                            ? "Удалить все (" + total + ")"
                            : changed.length === total
                              ? `Remove ${plural(total, "checkout")}`
                              : `Remove all ${total}`,
                          title: ru
                            ? "Удалить оставшиеся рабочие копии (" +
                              total +
                              " шт., " +
                              bytes(report.leftoverWorktreeBytes) +
                              ")?"
                            : `Remove ${plural(total, "leftover checkout")} (${bytes(report.leftoverWorktreeBytes)})?`,
                          detail: ru
                            ? "Копий с несохранёнными изменениями · " +
                              changed.length +
                              ". Эти изменения будут потеряны. Ветки сохранятся. Отменить удаление нельзя."
                            : `${changed.length === total ? (total === 1 ? "It has" : "They all have") : `${changed.length} of them ${changed.length === 1 ? "has" : "have"}`} uncommitted changes, which are lost if removed. Their branches are kept. This can’t be undone.`,
                          ...(changed.length < total && {
                            alternative: {
                              action: ru
                                ? "Сохранить копии с изменениями (" +
                                  changed.length +
                                  ")"
                                : `Keep the ${changed.length} with changes`,
                              run: () => start(false),
                            },
                          }),
                          run: () => start(true),
                        });
                      }}
                    >
                      {cleanup?.key === "leftover-worktrees" &&
                        cleanupConfirmation}
                      {report.leftoverWorktrees.length > 0 && (
                        <details className="text-xs text-muted-foreground">
                          <summary className="cursor-pointer">
                            {ru
                              ? "Ожидают удаления · " +
                                report.leftoverWorktrees.length
                              : plural(
                                  report.leftoverWorktrees.length,
                                  "checkout",
                                ) + " awaiting removal"}
                          </summary>
                          <div className="mt-2 space-y-2">
                            {report.leftoverWorktrees.map((worktree) => (
                              <div
                                key={worktree.environmentId}
                                className="space-y-1 border-l border-border pl-3"
                              >
                                <p className="break-all">{worktree.path}</p>
                                <p className="mt-1 text-muted-foreground">
                                  {bytes(worktree.sizeBytes)} ·{" "}
                                  {describeLeftoverCleanup(worktree.cleanup)}
                                </p>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </CleanupRow>
                    <CleanupRow
                      title={
                        ru
                          ? "Рабочие копии, созданные вне Pult"
                          : "Worktrees created outside Pult"
                      }
                      size={externalBytes}
                      description={
                        ru
                          ? "Это рабочие копии Git, которые созданы вне Pult. При удалении копий ветки сохранятся."
                          : "Git worktrees of your projects that Pult didn’t create, such as ones agents added with git worktree add. Removing them keeps their branches."
                      }
                      action={ru ? "Удалить рабочие копии" : "Remove worktrees"}
                      busy={cleanupBusy("externalWorktrees")}
                      disabled={
                        locked ||
                        unusedWorktrees === null ||
                        unusedWorktrees.selected.length === 0
                      }
                      onAction={() => {
                        if (unusedWorktrees === null) return;
                        const { selected, forced } = unusedWorktrees;
                        const start = (force: boolean) =>
                          rpc
                            .call("startCleanup", {
                              kind: "externalWorktrees",
                              hostId: report.hostId,
                              paths: (force
                                ? selected
                                : selected.filter(
                                    (worktree) => !needsForce(worktree),
                                  )
                              ).map((worktree) => worktree.path),
                              force,
                            })
                            .then(() => "Worktree removal started.");
                        const safeCount = selected.length - forced.length;
                        setCleanup({
                          key: "external-worktrees",
                          feedback: cleanupFeedback(
                            ru,
                            "externalWorktrees",
                            report.hostId,
                            machine?.name ?? report.hostId,
                          ),
                          action: ru
                            ? (forced.length ? "Удалить все " : "Удалить ") +
                              selected.length
                            : forced.length === 0
                              ? `Remove ${plural(selected.length, "worktree")}`
                              : `Remove all ${selected.length}`,
                          title: ru
                            ? "Удалить рабочие копии (" +
                              selected.length +
                              " шт., " +
                              bytes(unusedWorktrees.bytes) +
                              ")?"
                            : `Remove ${plural(selected.length, "worktree")}${unusedForDays === null ? "" : ` not used in ${duration(unusedForDays)}`} (${bytes(unusedWorktrees.bytes)})?`,
                          detail: ru
                            ? "Pult удалит и игнорируемые файлы, в том числе зависимости и локальные настройки. Ветки и коммиты в ветках сохранятся." +
                              (forced.length
                                ? " У " +
                                  forced.length +
                                  " копий есть несохранённые изменения, блокировка или коммиты вне веток. При удалении эта работа будет потеряна."
                                : "") +
                              " Убедись, что агенты закончили работу. Отменить удаление нельзя."
                            : [
                                "Delete these checkouts, including ignored files such as dependencies, build output, and local env files. Branches and commits on branches stay in the repository.",
                                forced.length > 0 &&
                                  `${forced.length === selected.length ? (selected.length === 1 ? "It has" : "They all have") : `${forced.length} of them ${forced.length === 1 ? "has" : "have"}`} uncommitted changes, a lock, or commits on no branch; that work is lost if removed.`,
                                "Make sure no agent is still working in them. This can’t be undone.",
                              ]
                                .filter(Boolean)
                                .join(" "),
                          ...(forced.length > 0 &&
                            safeCount > 0 && {
                              alternative: {
                                action: ru
                                  ? "Удалить без принуждения (" +
                                    safeCount +
                                    ")"
                                  : `Keep the ${forced.length} with changes`,
                                run: () => start(false),
                              },
                            }),
                          run: () => start(forced.length > 0),
                        });
                      }}
                    >
                      {cleanup?.key === "external-worktrees" &&
                        cleanupConfirmation}
                      {report.externalWorktrees.length > 0 &&
                        unusedWorktrees && (
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span>{ru ? "Без активности" : "Not used in"}</span>
                            <Select
                              value={
                                unusedForDays === null
                                  ? "any"
                                  : String(unusedForDays)
                              }
                              onValueChange={(next) => {
                                setUnusedForDays(
                                  next === "any" ? null : Number(next),
                                );
                                setCleanup(null);
                              }}
                            >
                              <SelectTrigger
                                aria-label={
                                  ru ? "Без активности" : "Not used in"
                                }
                                className="h-7 w-32"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {UNUSED_FOR_OPTIONS.map((days) => (
                                  <SelectItem key={days} value={String(days)}>
                                    {ru ? days + " дн." : duration(days)}
                                  </SelectItem>
                                ))}
                                <SelectItem value="any">
                                  {ru ? "Любой срок" : "Any time"}
                                </SelectItem>
                              </SelectContent>
                            </Select>
                            <span>
                              {ru
                                ? "Копий · " + unusedWorktrees.selected.length
                                : plural(
                                    unusedWorktrees.selected.length,
                                    "worktree",
                                  )}{" "}
                              · {bytes(unusedWorktrees.bytes)}
                              {unusedWorktrees.forced.length > 0 &&
                                (ru
                                  ? " · Требуют принудительного удаления · " +
                                    unusedWorktrees.forced.length
                                  : " · Require forced removal · " +
                                    unusedWorktrees.forced.length)}
                              {unusedWorktrees.total >
                                unusedWorktrees.selected.length && (
                                <span className="block">
                                  {ru
                                    ? "За один раз можно удалить первые 500 из " +
                                      unusedWorktrees.total +
                                      "."
                                    : "Only the first 500 of " +
                                      unusedWorktrees.total +
                                      " can be removed at once."}
                                </span>
                              )}
                            </span>
                          </div>
                        )}
                      {report.externalWorktrees.length > 0 && (
                        <ExternalWorktrees
                          worktrees={report.externalWorktrees}
                          projectNames={
                            new Map(
                              report.projectWorktrees.map((project) => [
                                project.projectId,
                                project.projectName,
                              ]),
                            )
                          }
                          isRemoving={(path) =>
                            busyActions.has(
                              worktreeRemovalToastId(report.hostId, path),
                            )
                          }
                          rowDisabled={
                            locked ||
                            busyActions.has(
                              `storage:${report.hostId}:externalWorktrees`,
                            )
                          }
                          confirmationKey={cleanup?.key ?? null}
                          confirmation={cleanupConfirmation}
                          onRemove={(worktree, label) => {
                            const feedback = {
                              completed: ru
                                ? "Рабочая копия удалена"
                                : "Worktree removed",
                              failed: ru
                                ? "Не удалось удалить рабочую копию"
                                : "Couldn’t remove worktree",
                              description: worktree.path,
                              id: worktreeRemovalToastId(
                                report.hostId,
                                worktree.path,
                              ),
                              background: true,
                            };
                            const start = (force: boolean) =>
                              rpc.call("startRemoveExternalWorktree", {
                                hostId: report.hostId,
                                path: worktree.path,
                                force,
                              });
                            void runRowAction(
                              `worktree:${worktree.path}`,
                              feedback,
                              async () => {
                                const result = await start(false);
                                if (result.state === "started")
                                  return worktree.path;
                                const forceable = result.reasons.filter(
                                  (reason) =>
                                    reason === "locked" ||
                                    reason === "uncommittedChanges" ||
                                    reason === "unsavedCommits",
                                );
                                if (forceable.length !== result.reasons.length)
                                  throw new Error(
                                    EXTERNAL_WORKTREE_SKIP_REASONS[
                                      result.reasons[0]!
                                    ],
                                  );
                                setCleanup({
                                  key: `external-worktree:${worktree.path}`,
                                  feedback,
                                  action: ru
                                    ? "Всё равно удалить"
                                    : "Remove anyway",
                                  title: ru
                                    ? "Всё равно удалить «" +
                                      label +
                                      "» (" +
                                      bytes(worktree.sizeBytes) +
                                      ")?"
                                    : `Remove “${label}” anyway (${bytes(worktree.sizeBytes)})?`,
                                  detail: [
                                    ...forceable.map((reason) =>
                                      ru
                                        ? {
                                            locked:
                                              "Копия заблокирована. Возможно, её использует агент или другая программа.",
                                            uncommittedChanges:
                                              "Несохранённые изменения и неотслеживаемые файлы будут потеряны.",
                                            unsavedCommits:
                                              "Коммиты вне веток и тегов станут недоступны. Git удалит их при очистке.",
                                          }[reason]
                                        : EXTERNAL_WORKTREE_FORCE_WARNINGS[
                                            reason
                                          ],
                                    ),
                                    ru
                                      ? "Рабочая копия и игнорируемые файлы будут удалены навсегда. Ветка сохранится."
                                      : "The checkout is deleted, including ignored files. Its branch is kept. This can’t be undone.",
                                  ].join(" "),
                                  run: async () => {
                                    const forced = await start(true);
                                    if (forced.state === "skipped")
                                      throw new Error(
                                        EXTERNAL_WORKTREE_SKIP_REASONS[
                                          forced.reasons[0]!
                                        ],
                                      );
                                    return worktree.path;
                                  },
                                });
                                return null;
                              },
                            );
                          }}
                        />
                      )}
                    </CleanupRow>
                    {report.developerStorage && (
                      <CleanupRow
                        title={
                          ru
                            ? "Среды разработки без рабочей копии"
                            : "Development instances without a checkout"
                        }
                        size={missingDevBytes}
                        description={
                          ru
                            ? "Сред в ~/.pult-dev без рабочей копии · " +
                              missingDev.length +
                              ". Перед удалением Pult остановит их серверы."
                            : `${plural(missingDev.length, "development instance")} in ~/.pult-dev whose source checkout no longer exists. Servers still running from them are stopped before removal.`
                        }
                        action={ru ? "Удалить экземпляры" : "Remove instances"}
                        busy={cleanupBusy("development")}
                        disabled={locked || missingDev.length === 0}
                        onAction={() =>
                          setCleanup(
                            devInstancesCleanup(
                              report.hostId,
                              missingDev.length,
                              missingDevBytes,
                            ),
                          )
                        }
                      >
                        {cleanup?.key === "dev-instances" &&
                          cleanupConfirmation}
                      </CleanupRow>
                    )}
                  </div>
                </section>
                <section className="space-y-3">
                  <SectionHeading
                    title={
                      ru
                        ? "Треды, которые занимают больше всего места"
                        : "Threads using the most storage"
                    }
                    description={
                      ru
                        ? "Очистка навсегда удалит все файлы остановленного треда. История переписки сохранится."
                        : "Clear files permanently removes a stopped thread’s stored files, including small files. Conversation history is kept."
                    }
                  />
                  <div className="divide-y divide-border rounded-lg border border-border bg-card">
                    {report.largestThreads.length === 0 && (
                      <p className="p-6 text-center text-xs leading-snug text-subtle-foreground">
                        {ru
                          ? "При последнем сканировании файлы тредов не найдены."
                          : "No thread files found in the last scan."}
                      </p>
                    )}
                    {(threadsExpanded
                      ? report.largestThreads
                      : report.largestThreads.slice(0, PREVIEW_COUNT)
                    ).map((thread) => {
                      return (
                        <div
                          key={thread.threadId}
                          className="flex items-start justify-between gap-3 px-4 py-2.5"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <ThreadTitle
                              title={thread.title}
                              pills={[
                                ...(thread.hidden ? ["hidden"] : []),
                                ...(thread.pinned ? ["pinned"] : []),
                                ...(thread.running
                                  ? ["running"]
                                  : thread.archivedAt !== null
                                    ? ["archived"]
                                    : []),
                              ]}
                              onOpen={() => navigate.toThread(thread.threadId)}
                            />
                            {thread.heldWorkspace && (
                              <p className="text-xs leading-snug text-muted-foreground">
                                {heldWorkspaceExplanation(thread.heldWorkspace)}
                              </p>
                            )}
                          </div>
                          <div className="flex h-5 shrink-0 items-center gap-2">
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {bytes(thread.sizeBytes)}
                            </span>
                            <RowActionButton
                              busy={busyActions.has(
                                `storage:thread:${thread.threadId}`,
                              )}
                              label={ru ? "Очистить файлы" : "Clear files"}
                              target={thread.title}
                              disabled={
                                locked ||
                                thread.running ||
                                thread.heldWorkspace !== null
                              }
                              onClick={() =>
                                void runRowAction(
                                  thread.threadId,
                                  {
                                    id: `storage:thread:${thread.threadId}`,

                                    completed: ru
                                      ? "Файлы треда удалены"
                                      : "Thread files deleted",
                                    failed: ru
                                      ? "Не удалось удалить файлы треда"
                                      : "Couldn’t delete thread files",
                                    description: thread.title,
                                  },
                                  async () => {
                                    await runEntryCleanup({
                                      kind: "thread",
                                      threadId: thread.threadId,
                                    });
                                    return thread.title;
                                  },
                                )
                              }
                            />
                          </div>
                        </div>
                      );
                    })}
                    {report.largestThreads.length > PREVIEW_COUNT && (
                      <div className="px-4 py-2.5">
                        <ShowMoreToggle
                          expanded={threadsExpanded}
                          total={report.largestThreads.length}
                          onToggle={() =>
                            setExpandedThreadsHostId(
                              threadsExpanded ? null : hostId,
                            )
                          }
                        />
                      </div>
                    )}
                  </div>
                </section>
                {report.developerStorage && (
                  <DeveloperStorage
                    storage={report.developerStorage}
                    onSelectionChange={() => {
                      if (cleanup?.key.startsWith("dev-")) setCleanup(null);
                    }}
                    isRemoving={(name) =>
                      busyActions.has(developmentToastId(report.hostId, [name]))
                    }
                    rowDisabled={locked}
                    confirmationKey={cleanup?.key ?? null}
                    confirmation={cleanupConfirmation}
                    onRemoveSelected={(entries, key) => {
                      const size = entries.reduce(
                        (total, entry) => total + entry.sizeBytes,
                        0,
                      );
                      const running = entries.filter(
                        (entry) => entry.running,
                      ).length;
                      setCleanup({
                        key,
                        feedback: {
                          id: developmentToastId(
                            report.hostId,
                            entries.map((entry) => entry.name),
                          ),

                          completed: ru
                            ? "Данные среды разработки удалены"
                            : "Development data deleted",
                          failed: ru
                            ? "Не удалось удалить данные среды разработки"
                            : "Couldn’t delete development data",
                          description: ru
                            ? "Сред разработки · " + entries.length
                            : plural(entries.length, "development instance"),
                        },
                        action: ru ? "Удалить экземпляры" : "Remove instances",
                        title: ru
                          ? "Удалить выбранные среды разработки (" +
                            entries.length +
                            " шт., " +
                            bytes(size) +
                            ")?"
                          : `Remove ${plural(entries.length, "development instance")} (${bytes(size)})?`,
                        detail: ru
                          ? "Базы данных, журналы и файлы тредов будут удалены навсегда. Рабочие копии сохранятся." +
                            (running
                              ? " Сначала Pult остановит серверы (" +
                                running +
                                ")."
                              : "")
                          : `Delete their databases, logs, and thread files. Source checkouts are kept.${running > 0 ? ` ${plural(running, "dev server")} running at the last scan ${running === 1 ? "is" : "are"} stopped first.` : ""} This can’t be undone.`,
                        run: async () => {
                          let removedCount = 0;
                          let removedBytes = 0;
                          for (
                            let offset = 0;
                            offset < entries.length;
                            offset += 500
                          ) {
                            const result = await removeDevelopment({
                              hostId: report.hostId,
                              names: entries
                                .slice(offset, offset + 500)
                                .map((entry) => entry.name),
                              stopRunning: true,
                            });
                            removedCount += result.removedCount;
                            removedBytes += result.removedBytes;
                          }

                          return {
                            description: ru
                              ? "Удалено экземпляров · " +
                                removedCount +
                                " · " +
                                freedSpace(removedBytes, ru)
                              : `${plural(removedCount, "instance")} removed · ${freedSpace(removedBytes, ru)}`,
                            freedBytes: removedBytes,
                            removedInstances: removedCount,
                          };
                        },
                      });
                    }}
                    onRemove={(entry, label) =>
                      void runRowAction(
                        `dev:${entry.name}`,
                        {
                          id: developmentToastId(report.hostId, [entry.name]),

                          completed: ru
                            ? "Данные среды разработки удалены"
                            : "Development data deleted",
                          failed: ru
                            ? "Не удалось удалить данные среды разработки"
                            : "Couldn’t delete development data",
                          description: `${report.developerStorage!.path}/${entry.name}`,
                        },
                        async () => {
                          const result = await removeDevelopment({
                            hostId: report.hostId,
                            names: [entry.name],
                            stopRunning: false,
                          });
                          if (result.running.length > 0)
                            setCleanup({
                              key: `dev-instance:${entry.name}`,
                              feedback: {
                                id: developmentToastId(report.hostId, [
                                  entry.name,
                                ]),

                                completed: ru
                                  ? "Данные среды разработки удалены"
                                  : "Development data deleted",
                                failed: ru
                                  ? "Не удалось удалить данные среды разработки"
                                  : "Couldn’t delete development data",
                                description: `${report.developerStorage!.path}/${entry.name}`,
                              },
                              action: ru
                                ? "Остановить и удалить"
                                : "Stop and remove",
                              title: ru
                                ? "Остановить и удалить «" +
                                  label +
                                  "» (" +
                                  bytes(entry.sizeBytes) +
                                  ")?"
                                : `Stop and remove “${label}” (${bytes(entry.sizeBytes)})?`,
                              detail: ru
                                ? "Pult остановит сервер и навсегда удалит его базу данных, журналы и файлы тредов. Рабочая копия сохранится."
                                : "Its dev server is running. Pult will stop it, then delete its database, logs, and thread files. The source checkout is kept. This can’t be undone.",
                              run: async () => {
                                const stopped = await removeDevelopment({
                                  hostId: report.hostId,
                                  names: [entry.name],
                                  stopRunning: true,
                                });

                                return {
                                  description: `${report.developerStorage!.path}/${entry.name} · ${freedSpace(stopped.removedBytes, ru)}`,
                                  freedBytes: stopped.removedBytes,
                                  removedInstances: stopped.removedCount,
                                };
                              },
                            });
                          else
                            return {
                              description: `${report.developerStorage!.path}/${entry.name} · ${freedSpace(result.removedBytes, ru)}`,
                              freedBytes: result.removedBytes,
                              removedInstances: result.removedCount,
                            };
                          return null;
                        },
                      )
                    }
                  />
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {suggestions.map((suggestion) => (
              <div
                key={suggestion.cleanup.key}
                className="space-y-3 rounded-lg border border-border bg-muted/40 px-4 py-3"
              >
                <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                  <Icon
                    name="Clean"
                    className="hidden size-4 shrink-0 text-subtle-foreground sm:block"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-normal">{suggestion.title}</p>
                    <p className="mt-0.5 text-xs leading-snug text-subtle-foreground">
                      {suggestion.description}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={
                      archivedLargeFiles.fileCount === 0 ||
                      cleanupBusy("largeFileCleanup")
                    }
                    aria-busy={cleanupBusy("largeFileCleanup")}
                    onClick={() => setCleanup(suggestion.cleanup)}
                  >
                    {cleanupBusy("largeFileCleanup") && (
                      <Icon name="Spinner" className="animate-spin" />
                    )}
                    {suggestion.action}
                  </Button>
                </div>
                {cleanup?.key === suggestion.cleanup.key && cleanupConfirmation}
              </div>
            ))}
            <section className="space-y-3">
              <SectionHeading
                title={ru ? "Хранилище машин" : "Machine storage"}
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={scannable.length === 0 || scanningAll}
                    onClick={() =>
                      void perform(() =>
                        requestScan(
                          scannable.map((host) => host.hostId),
                          () => rpc.call("scanAll", null),
                        ),
                      )
                    }
                  >
                    <Icon
                      name="RotateCcw"
                      className={scanningAll ? "animate-spin" : ""}
                    />
                    {scanningAll
                      ? ru
                        ? "Сканируем…"
                        : "Scanning…"
                      : ru
                        ? "Сканировать все"
                        : "Scan all"}
                  </Button>
                }
              />
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {hosts.length === 0 && (
                  <div className="space-y-2 p-6 text-center">
                    <p className="text-sm font-normal">
                      {ru
                        ? "Нет подключённых машин"
                        : "No machines connected yet"}
                    </p>
                    <p className="text-xs leading-snug text-subtle-foreground">
                      {ru
                        ? "Добавь постоянную машину в разделе «Машины» в настройках."
                        : "Add a persistent machine in Settings → Machines to inspect its storage."}
                    </p>
                  </div>
                )}
                {hosts.map((host) => (
                  <MachineRow
                    key={host.hostId}
                    pendingScan={
                      pending.has(`scan:${host.hostId}`) ||
                      pending.has("scan:all")
                    }
                    host={host}
                    machine={machines[host.hostId]}
                    server={host.hostId === primaryHostId}
                    onOpen={() =>
                      navigate.toPluginPanel(PANEL, { subPath: host.hostId })
                    }
                    onScan={() =>
                      void perform(
                        () =>
                          requestScan([host.hostId], () =>
                            rpc.call("scanHost", { hostId: host.hostId }),
                          ),
                        {
                          id: `scan:${host.hostId}`,
                          background: true,

                          completed: ru
                            ? "Сканирование запущено"
                            : "Storage scan started",
                          failed: ru
                            ? "Не удалось запустить сканирование"
                            : "Couldn’t start storage scan",
                          description:
                            machines[host.hostId]?.name ?? host.hostId,
                        },
                      )
                    }
                  />
                ))}
              </div>
            </section>
            <section className="space-y-3">
              <SectionHeading
                title={ru ? "Автоматическая очистка" : "Automatic retention"}
                description={
                  ru
                    ? "Архивируй или удаляй неактивные треды во всех проектах. Изменения сохраняются автоматически."
                    : "Archive or delete inactive threads across all projects. Changes save automatically."
                }
                badge={
                  retentionOn
                    ? ru
                      ? "Проверка каждый час"
                      : "Checks hourly"
                    : ru
                      ? "Выключено"
                      : "Off"
                }
              />
              <div
                role="note"
                className="flex items-start gap-2 rounded-lg bg-muted/40 px-3 py-2.5 text-xs leading-snug text-subtle-foreground"
              >
                <Icon name="Pin" className="mt-px size-3.5 shrink-0" />
                <p>
                  <span className="text-foreground">
                    {ru
                      ? "Pult не архивирует и не удаляет закреплённые треды."
                      : "Pinned threads are never archived or deleted."}
                  </span>{" "}
                  {ru
                    ? "Чтобы сохранить треды автоматизаций, закрепи их."
                    : "Automation targets aren’t protected on their own, so pin the ones you want to keep."}
                </p>
              </div>
              {policy && (
                <div className="divide-y divide-border rounded-lg border border-border bg-card">
                  <RetentionField
                    label={
                      ru
                        ? "Архивировать неактивные треды"
                        : "Archive inactive threads"
                    }
                    description={
                      ru
                        ? "Срок с последнего действия в треде."
                        : "After this long with no activity."
                    }
                    presets={ARCHIVE_PRESETS}
                    value={policy.archiveAfterDays}
                    disabled={savingSetting}
                    onChange={(value) =>
                      void saveSetting("archiveAfterDays", value)
                    }
                  />
                  <RetentionField
                    label={
                      ru ? "Удалять архивные треды" : "Delete archived threads"
                    }
                    description={
                      ru
                        ? "По истечении этого срока в архиве тред удаляется навсегда."
                        : "Permanently, after this long in the archive."
                    }
                    presets={DELETE_PRESETS}
                    value={policy.deleteAfterDays}
                    disabled={savingSetting}
                    onChange={(value) =>
                      void saveSetting("deleteAfterDays", value)
                    }
                  />
                  <label className="flex items-center justify-between gap-4 px-4 py-3">
                    <span>
                      <span className="block text-sm font-medium">
                        {ru
                          ? "Удалять файлы треда при архивации"
                          : "Delete thread storage on archive"}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {ru
                          ? "Файлы будут удалены навсегда, в том числе из уже архивированных тредов. Переписка и загруженные вложения сохранятся. Закреплённые треды останутся без изменений."
                          : "Permanently remove files after archiving, including threads that are already archived. Conversations and uploaded attachments are kept. Pinned threads are skipped."}
                      </span>
                    </span>
                    <Switch
                      aria-label={
                        ru
                          ? "Удалять файлы треда при архивации"
                          : "Delete thread storage on archive"
                      }
                      checked={policy.deleteStorageOnArchive}
                      disabled={savingSetting}
                      onCheckedChange={(checked) =>
                        void saveSetting("deleteStorageOnArchive", checked)
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-4 px-4 py-3">
                    <span>
                      <span className="block text-sm font-medium">
                        {ru
                          ? "Удалять данные среды разработки при удалении рабочей копии"
                          : "Delete development data when its checkout is removed"}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {ru
                          ? "После проверки Pult остановит серверы и удалит папки в ~/.pult-dev, у которых нет рабочей копии. Проверка проходит каждый час и затрагивает существующие данные."
                          : "After scans, remove ~/.pult-dev folders with missing checkouts and stop their servers. Checks run hourly, including for existing development data."}
                      </span>
                    </span>
                    <Switch
                      aria-label={
                        ru
                          ? "Удалять данные среды разработки при удалении рабочей копии"
                          : "Delete development data when its checkout is removed"
                      }
                      checked={policy.deleteDevDataOnCheckoutRemoval}
                      disabled={savingSetting}
                      onCheckedChange={(checked) =>
                        void saveSetting(
                          "deleteDevDataOnCheckoutRemoval",
                          checked,
                        )
                      }
                    />
                  </label>
                  {(state.lastRun || threadRetentionOn) && (
                    <div className="px-4 py-2.5">
                      <p className="text-xs text-muted-foreground">
                        {state.lastRun
                          ? ru
                            ? "Последняя проверка · " +
                              ago(state.lastRun.ranAt, true) +
                              " · В архиве " +
                              state.lastRun.archivedCount +
                              " · Удалено " +
                              state.lastRun.deletedCount +
                              (state.lastRun.failedCount
                                ? " · Ошибок " + state.lastRun.failedCount
                                : "")
                            : `Last checked ${ago(state.lastRun.ranAt)} · ${state.lastRun.archivedCount} archived · ${state.lastRun.deletedCount} deleted${state.lastRun.failedCount ? ` · ${state.lastRun.failedCount} failed` : ""}`
                          : ru
                            ? "Первая проверка пройдёт в течение часа."
                            : "The first check runs within the hour."}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function StorageSkeleton({ detail }: { detail: boolean }) {
  const ru = useRussian();
  const rows = (count: number) => (
    <div className="divide-y divide-border rounded-lg border border-border bg-card">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="space-y-2 px-4 py-3.5">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3 w-56" />
        </div>
      ))}
    </div>
  );
  return (
    <div
      role="status"
      aria-label={ru ? "Загружаем данные хранилища" : "Loading storage"}
      className="space-y-10"
    >
      {detail ? (
        <>
          <div className="space-y-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-3 w-72 max-w-full" />
          </div>
          <div className="space-y-4 rounded-lg border border-border bg-card px-4 py-3.5">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-1.5 w-full" />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-8" />
              ))}
            </div>
          </div>
          {rows(2)}
        </>
      ) : (
        <>
          <div className="space-y-3">
            <Skeleton className="h-4 w-32" />
            {rows(3)}
          </div>
          <div className="space-y-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-12 w-full rounded-lg" />
            {rows(2)}
          </div>
        </>
      )}
    </div>
  );
}

function Pill({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-2xs leading-none text-subtle-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

function ThreadTitle({
  title,
  pills,
  onOpen,
}: {
  title: string;
  pills: string[];
  onOpen: () => void;
}) {
  return (
    <button
      className="group min-w-0 break-words text-left text-sm font-normal"
      title={title}
      onClick={onOpen}
    >
      <span className="group-hover:underline">{title}</span>
      {pills.map((pill) => (
        <Fragment key={pill}>
          {" "}
          <Pill className="inline-block whitespace-nowrap align-middle">
            {pill}
          </Pill>
        </Fragment>
      ))}
    </button>
  );
}

function SectionHeading({
  title,
  description,
  badge,
  action,
}: {
  title: string;
  description?: string;
  badge?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          {badge && <Pill>{badge}</Pill>}
        </div>
        {description && (
          <p className="mt-0.5 text-xs leading-snug text-subtle-foreground">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

function CleanupRow({
  title,
  size,
  description,
  action,
  disabled,
  busy,
  onAction,
  children,
}: {
  title: string;
  size: number;
  description: string;
  action: string;
  disabled: boolean;
  busy: boolean;
  onAction: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-3 px-4 py-3.5">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-normal">
            {title}
            {size > 0 && " "}
            <StorageSize value={size} />
          </p>
          <p className="mt-0.5 text-xs leading-snug text-subtle-foreground">
            {description}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || busy}
          aria-busy={busy}
          onClick={onAction}
        >
          {busy && <Icon name="Spinner" className="animate-spin" />}
          {action}
        </Button>
      </div>
      {children}
    </div>
  );
}

function StorageSize({ value }: { value: number }) {
  if (value === 0) return null;
  return (
    <span className="inline-flex whitespace-nowrap rounded-md bg-muted/50 px-1.5 py-0.5 text-xs font-normal tabular-nums text-muted-foreground">
      {bytes(value)}
    </span>
  );
}

function MachineStatus({ machine }: { machine: Machine }) {
  const ru = useRussian();
  const online = machine.status === "connected";
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-subtle-foreground">
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          online ? "bg-success" : "border border-muted-foreground",
        )}
      />
      {ru
        ? online
          ? "В сети"
          : machine.lastSeenAt
            ? "Не в сети · " + ago(machine.lastSeenAt, true)
            : "Не в сети"
        : online
          ? "Online"
          : machine.lastSeenAt
            ? `Offline · last seen ${ago(machine.lastSeenAt)}`
            : "Offline"}
    </span>
  );
}

function MachineRow({
  host,
  machine,
  server,
  onOpen,
  onScan,
  pendingScan,
}: {
  host: Hosts[number];
  machine: Machine | undefined;
  server: boolean;
  onOpen: () => void;
  onScan: () => void;
  pendingScan: boolean;
}) {
  const ru = useRussian();
  const report = host.report;
  const scanning = pendingScan || host.scan.state === "scanning";
  const name = machine?.name ?? host.hostId;
  const scanState = ru
    ? scanning
      ? "сканируем…"
      : host.scan.state === "failed"
        ? "ошибка сканирования"
        : report
          ? "проверено " + ago(report.scannedAt, true)
          : "нет замеров"
    : scanning
      ? "scanning…"
      : host.scan.state === "failed"
        ? "scan failed"
        : report
          ? `scanned ${ago(report.scannedAt)}`
          : "not scanned";
  const usage = report
    ? ru
      ? [
          "Треды · " +
            report.threadsWithStorageCount +
            " · " +
            bytes(threadStorageBytes(report)),
          ...(report.developerStorage
            ? [
                "Среды разработки · " +
                  report.developerStorage.entries.length +
                  " · " +
                  bytes(report.developerStorage.sizeBytes),
              ]
            : []),
          ...(report.disk ? ["Свободно " + bytes(report.disk.freeBytes)] : []),
        ]
      : [
          `${bytes(threadStorageBytes(report))} in ${plural(report.threadsWithStorageCount, "thread")}`,
          ...(report.developerStorage
            ? [
                `${bytes(report.developerStorage.sizeBytes)} in ${plural(report.developerStorage.entries.length, "dev instance")}`,
              ]
            : []),
          ...(report.disk ? [`${bytes(report.disk.freeBytes)} free`] : []),
        ]
    : [];
  return (
    <div
      className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest("button") !== null
        )
          return;
        onOpen();
      }}
    >
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <Icon
            name="Laptop"
            className="size-3.5 shrink-0 text-subtle-foreground"
          />
          <button
            className="min-w-0 wrap-anywhere rounded-sm text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onOpen}
          >
            {name}
          </button>
          {server && <Pill>{ru ? "сервер" : "server"}</Pill>}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-subtle-foreground">
          {machine && <MachineStatus machine={machine} />}
          <span aria-hidden>·</span>
          <span>{scanState}</span>
        </span>
        {usage.length > 0 && (
          <span className="block text-xs tabular-nums text-subtle-foreground">
            {usage.map((item, index) => (
              <span key={item}>
                <span>
                  {item}
                  {index < usage.length - 1 && "\u00a0·"}
                </span>
                {index < usage.length - 1 && " "}
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="-my-1 flex shrink-0 items-center gap-1">
        {report && (
          <span className="mr-1 text-sm font-medium tabular-nums">
            {bytes(
              threadStorageBytes(report) +
                (report.developerStorage?.sizeBytes ?? 0),
            )}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={
            ru
              ? (report ? "Повторить сканирование · " : "Сканировать · ") + name
              : `${report ? "Rescan" : "Scan"} ${name}`
          }
          disabled={scanning || machine?.status !== "connected"}
          onClick={onScan}
        >
          <Icon
            name="RotateCcw"
            className={cn("size-4", scanning && "animate-spin")}
          />
        </Button>
        <Icon
          name="ChevronRight"
          className="size-4 shrink-0 text-muted-foreground"
        />
      </span>
    </div>
  );
}

function RetentionField({
  label,
  description,
  presets,
  value,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  presets: number[];
  value: number | null;
  disabled: boolean;
  onChange: (value: number | null) => void;
}) {
  const ru = useRussian();
  const options =
    value === null || presets.includes(value)
      ? presets
      : [...presets, value].sort((a, b) => a - b);
  return (
    <div className="flex flex-col items-start justify-between gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-normal">{label}</p>
        <p className="mt-0.5 text-xs leading-snug text-subtle-foreground">
          {description}
        </p>
      </div>
      <Select
        disabled={disabled}
        value={value === null ? "never" : String(value)}
        onValueChange={(next) =>
          onChange(next === "never" ? null : Number(next))
        }
      >
        <SelectTrigger aria-label={label} className="h-8 w-40 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          <SelectItem value="never">{ru ? "Никогда" : "Never"}</SelectItem>
          {options.map((days) => (
            <SelectItem key={days} value={String(days)}>
              {ru ? "Через " + days + " дн." : "After " + duration(days)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
function ProjectWorktrees({
  report,
}: {
  report: NonNullable<HostReport["report"]>;
}) {
  const ru = useRussian();
  return (
    <section className="space-y-3">
      <SectionHeading
        title={ru ? "Рабочие копии по проектам" : "Worktrees by project"}
        description={
          ru
            ? "Pult отдельно считает свои рабочие копии и копии, добавленные в те же репозитории другими способами. В таблице есть и проекты без рабочих копий. Размер файлов тредов в неё не входит."
            : "Pult worktrees are the managed checkouts Pult tracks. Other worktrees were added to the same repositories outside Pult, for example by agents running git worktree add. Projects with a source here are included even when they have no worktrees. These counts are separate from thread files."
        }
      />
      <div
        role="region"
        aria-label={ru ? "Рабочие копии по проектам" : "Worktrees by project"}
        tabIndex={report.projectWorktrees.length ? 0 : undefined}
        className="overflow-x-auto rounded-lg border border-border bg-card px-4 py-2 focus-visible:ring-2 focus-visible:ring-ring"
      >
        {report.projectWorktrees.length === 0 ? (
          <p className="py-3 text-xs text-muted-foreground">
            {ru
              ? "На этой машине нет проектов с исходниками или рабочими копиями Pult."
              : "No projects with sources or managed worktrees on this machine."}
          </p>
        ) : (
          <table className="w-full text-xs">
            <caption className="sr-only">
              {ru
                ? "Число рабочих копий по проектам на этой машине"
                : "Project worktree counts on this machine"}
            </caption>
            <thead>
              <tr className="text-muted-foreground">
                <th
                  scope="col"
                  className="w-full py-2 text-left align-bottom font-normal"
                >
                  {ru ? "Проект" : "Project"}
                </th>
                <th
                  scope="col"
                  className="py-2 pl-3 text-right align-bottom font-normal sm:whitespace-nowrap sm:pl-6"
                >
                  {ru ? "Копии Pult" : "Pult worktrees"}
                </th>
                <th
                  scope="col"
                  className="py-2 pl-3 text-right align-bottom font-normal sm:whitespace-nowrap sm:pl-6"
                >
                  {ru ? "Другие копии" : "Other worktrees"}
                </th>
                <th
                  scope="col"
                  className="py-2 pl-3 text-right align-bottom font-normal sm:whitespace-nowrap sm:pl-6"
                >
                  {ru ? "Ожидают очистки" : "Awaiting cleanup"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {report.projectWorktrees.map((project) => (
                <tr key={project.projectId}>
                  <th
                    scope="row"
                    className="py-3 text-left align-top font-normal break-words"
                  >
                    {project.projectName}
                  </th>
                  <td className="whitespace-nowrap py-3 pl-3 text-right align-top font-normal tabular-nums sm:pl-6">
                    {project.worktreeCount.toLocaleString()}
                  </td>
                  <td className="whitespace-nowrap py-3 pl-3 text-right align-top font-normal tabular-nums sm:pl-6">
                    {project.externalCount.toLocaleString()}
                    {project.externalBytes > 0 && (
                      <span className="block text-muted-foreground">
                        {bytes(project.externalBytes)}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap py-3 pl-3 text-right align-top tabular-nums text-muted-foreground sm:pl-6">
                    {project.cleanupPendingCount.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

type ExternalWorktree = NonNullable<
  HostReport["report"]
>["externalWorktrees"][number];

function developmentToastId(hostId: string, names: string[]) {
  return `storage:${hostId}:dev:${JSON.stringify([...names].sort())}`;
}

function worktreeRemovalToastId(hostId: string, worktreePath: string) {
  return `storage:${hostId}:worktree:${worktreePath}`;
}

const EXTERNAL_WORKTREE_SKIP_REASONS = {
  notWorktree: "It is no longer a worktree of this repository",
  locked: "The worktree is locked",
  uncommittedChanges: "The worktree has uncommitted changes",
  unsavedCommits: "The worktree has commits that are not on any branch",
  inUseByPult: "A Pult environment now uses this worktree",
} as const;

const EXTERNAL_WORKTREE_FORCE_WARNINGS = {
  locked:
    "It is locked, which usually means a tool or agent still relies on it.",
  uncommittedChanges: "Its uncommitted and untracked changes are deleted.",
  unsavedCommits:
    "Its commits that aren’t on any branch or tag become unreachable, and git deletes them in a later cleanup.",
} as const;

function externalWorktreeWarnings(worktree: ExternalWorktree) {
  return [
    ...(worktree.changedFileCount
      ? [plural(worktree.changedFileCount, "uncommitted change")]
      : []),
    ...(worktree.unsavedCommitCount
      ? [`${plural(worktree.unsavedCommitCount, "commit")} on no branch`]
      : []),
  ];
}

function ExternalWorktrees({
  worktrees,
  projectNames,
  rowDisabled,
  isRemoving,
  confirmationKey,
  confirmation,
  onRemove,
}: {
  worktrees: ExternalWorktree[];
  projectNames: ReadonlyMap<string, string>;
  rowDisabled: boolean;
  isRemoving: (key: string) => boolean;
  confirmationKey: string | null;
  confirmation: ReactNode;
  onRemove: (worktree: ExternalWorktree, label: string) => void;
}) {
  const ru = useRussian();
  const navigate = usePultNavigate();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const groups = new Map<string, ExternalWorktree[]>();
  for (const worktree of worktrees)
    groups.set(worktree.repositoryPath, [
      ...(groups.get(worktree.repositoryPath) ?? []),
      worktree,
    ]);
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">
        {ru
          ? "Найдено рабочих копий · " + worktrees.length
          : plural(worktrees.length, "worktree") + " found"}
      </summary>
      <div className="mt-3 space-y-4">
        {[...groups].map(([repositoryPath, group]) => (
          <div key={repositoryPath} className="space-y-2">
            <h3 className="break-all">
              <span className="font-medium text-foreground">
                {projectNames.get(group[0]!.projectId) ?? "Unknown project"}
              </span>{" "}
              · {repositoryPath}{" "}
              <span className="tabular-nums">({group.length})</span>
            </h3>
            {(expanded.has(repositoryPath)
              ? group
              : group.slice(0, PREVIEW_COUNT)
            ).map((worktree) => {
              const label =
                worktree.branch ??
                worktree.path.split(/[\\/]/).filter(Boolean).at(-1) ??
                worktree.path;
              const thread = worktree.threads[0];
              const warnings = externalWorktreeWarnings(worktree);
              return (
                <div
                  key={worktree.path}
                  className="space-y-3 border-l border-border pl-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="wrap-anywhere text-sm text-foreground">
                        {label}
                        {worktree.locked && (
                          <>
                            {" "}
                            <Pill className="inline-block align-middle">
                              {ru ? "защищена" : "locked"}
                            </Pill>
                          </>
                        )}
                      </p>
                      <p className="break-all">{worktree.path}</p>
                      {worktree.origin === "removedEnvironment" && (
                        <p>
                          Left over from a Pult environment that was removed
                        </p>
                      )}
                      {warnings.length > 0 && (
                        <p className="text-foreground">
                          {warnings.join(" · ")}
                        </p>
                      )}
                      {(worktree.lastUsedAt !== null || thread) && (
                        <p>
                          {worktree.lastUsedAt !== null &&
                            `Last used ${ago(worktree.lastUsedAt)}`}
                          {worktree.lastUsedAt !== null && thread && " · "}
                          {thread && (
                            <button
                              className="hover:text-foreground hover:underline"
                              onClick={() => navigate.toThread(thread.threadId)}
                            >
                              {thread.title}
                              {thread.archived && " (archived)"}
                            </button>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="flex h-5 shrink-0 items-center gap-2">
                      <span className="tabular-nums">
                        {bytes(worktree.sizeBytes)}
                      </span>
                      <RowActionButton
                        busy={isRemoving(worktree.path)}
                        label={ru ? "Удалить рабочую копию" : "Remove worktree"}
                        target={label}
                        disabled={rowDisabled}
                        onClick={() => onRemove(worktree, label)}
                      />
                    </div>
                  </div>
                  {confirmationKey === `external-worktree:${worktree.path}` &&
                    confirmation}
                </div>
              );
            })}
            {group.length > PREVIEW_COUNT && (
              <ShowMoreToggle
                expanded={expanded.has(repositoryPath)}
                total={group.length}
                onToggle={() =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (!next.delete(repositoryPath)) next.add(repositoryPath);
                    return next;
                  })
                }
              />
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

function RowActionButton({
  label,
  target,
  busy,
  disabled,
  onClick,
}: {
  label: string;
  target: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="-my-1.5 size-7 text-destructive-text hover:text-destructive-text"
            aria-label={`${label}: ${target}`}
            disabled={disabled || busy}
            aria-busy={busy}
            onClick={onClick}
          >
            <Icon
              name={busy ? "Spinner" : "Trash2"}
              className={cn("size-4", busy && "animate-spin")}
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

type DeveloperEntry = NonNullable<
  NonNullable<HostReport["report"]>["developerStorage"]
>["entries"][number];

function developerEntryLabel(entry: DeveloperEntry) {
  const parts = entry.sourcePath?.split(/[\\/]/).filter(Boolean);
  if (parts?.length)
    return parts.at(-1) === "pult" ? (parts.at(-2) ?? "pult") : parts.at(-1)!;
  return (
    entry.name.match(/thr_[a-zA-Z0-9]+(?:-\d+)?/)?.[0] ??
    entry.name.replace(/-[a-f0-9]{12}$/, "")
  );
}

const PREVIEW_COUNT = 5;
const UNUSED_FOR_OPTIONS = [7, 14, 30, 90];
function heldWorkspaceExplanation(held: {
  path: string;
  threadTitles: string[];
}) {
  const folder = held.path.split(/[\\/]/).filter(Boolean).at(-1) ?? held.path;
  const [first] = held.threadTitles;
  const users =
    first === undefined
      ? "an environment"
      : held.threadTitles.length === 1
        ? `“${first}”`
        : `“${first}” and ${plural(held.threadTitles.length - 1, "other thread")}`;
  return `Can’t be cleared: its ${folder} checkout is still used by ${users}. Archive or move that work first.`;
}
function externalWorktreeSelection(
  worktrees: ExternalWorktree[],
  unusedForDays: number | null,
) {
  const matches = selectExternalWorktrees(worktrees, unusedForDays, Date.now());
  const selected = matches.slice(0, 500);
  return {
    selected,
    total: matches.length,
    forced: selected.filter(needsForce),
    bytes: selected.reduce((total, worktree) => total + worktree.sizeBytes, 0),
  };
}

function ShowMoreToggle({
  expanded,
  total,
  onToggle,
  className,
}: {
  expanded: boolean;
  total: number;
  onToggle: () => void;
  className?: string;
}) {
  const ru = useRussian();
  return (
    <button
      className={cn(
        "block rounded-sm text-left text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      aria-expanded={expanded}
      onClick={onToggle}
    >
      {ru
        ? expanded
          ? "Свернуть"
          : "Показать ещё " + (total - PREVIEW_COUNT)
        : expanded
          ? "Show fewer"
          : `Show ${(total - PREVIEW_COUNT).toLocaleString()} more`}
    </button>
  );
}

function developmentSelectionKey(group: string, entries: DeveloperEntry[]) {
  return (
    "dev-" +
    JSON.stringify([
      group,
      entries.map((entry) => [entry.name, entry.running, entry.sizeBytes]),
    ])
  );
}

function DeveloperStorage({
  storage,
  onSelectionChange,
  rowDisabled,
  isRemoving,
  confirmationKey,
  confirmation,
  onRemove,
  onRemoveSelected,
}: {
  storage: NonNullable<NonNullable<HostReport["report"]>["developerStorage"]>;
  onSelectionChange: () => void;
  rowDisabled: boolean;
  isRemoving: (key: string) => boolean;
  confirmationKey: string | null;
  confirmation: ReactNode;
  onRemove: (entry: DeveloperEntry, label: string) => void;
  onRemoveSelected: (entries: DeveloperEntry[], key: string) => void;
}) {
  const ru = useRussian();
  const navigate = usePultNavigate();
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [filter, setFilter] = useState("all");
  const [copyStatus, setCopyStatus] = useState<{
    text: string;
    failed: boolean;
    path?: string;
  } | null>(null);
  const missing = storage.entries.filter(
    (entry) => entry.sourcePathState === "missing",
  );
  const unlinked = storage.entries.filter(
    (entry) => entry.sourcePath !== null && entry.threads.length === 0,
  );
  const unresolved = storage.entries.filter(
    (entry) => entry.sourcePath === null,
  );
  const archived = storage.entries.filter(
    (entry) =>
      entry.threads.length > 0 &&
      entry.threads.every((thread) => thread.archived),
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const selectedEntries = storage.entries.filter(
    (entry) => !entry.current && selected.has(entry.name),
  );
  const selectionKey = developmentSelectionKey("selected", selectedEntries);
  const setSelection = (entries: DeveloperEntry[], checked: boolean) => {
    onSelectionChange();
    setSelected((current) => {
      const next = new Set(current);
      for (const entry of entries)
        if (checked && !entry.current) next.add(entry.name);
        else next.delete(entry.name);
      return next;
    });
  };
  const selectable = (entries: DeveloperEntry[]) =>
    entries.filter((entry) => !entry.current);
  const filtered =
    filter === "missing"
      ? missing
      : filter === "archived"
        ? archived
        : filter === "unlinked"
          ? unlinked
          : filter === "unresolved"
            ? unresolved
            : storage.entries;
  const groups = [
    {
      title: ru ? "Архивные треды" : "Archived threads",
      description: ru
        ? "Все связанные треды в архиве"
        : "Every linked thread is archived",
      entries: filtered.filter(
        (entry) =>
          entry.threads.length > 0 &&
          entry.threads.every((thread) => thread.archived),
      ),
    },
    {
      title: ru ? "Связанные треды" : "Linked threads",
      description: null,
      entries: filtered.filter((entry) =>
        entry.threads.some((thread) => !thread.archived),
      ),
    },
    {
      title: ru ? "Другие экземпляры" : "Other instances",
      description: ru
        ? "У этой копии Pult нет связанного треда"
        : "No matching thread in this Pult",
      entries: filtered.filter(
        (entry) => entry.sourcePath !== null && entry.threads.length === 0,
      ),
    },
    {
      title: ru ? "Неизвестные источники" : "Unidentified sources",
      description: ru
        ? "Не удалось найти исходную рабочую копию"
        : "Source checkout could not be determined",
      entries: filtered.filter((entry) => entry.sourcePath === null),
    },
  ];
  const toggleGroup = (title: string) =>
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (!next.delete(title)) next.add(title);
      return next;
    });
  const copyPath = async (value: string, label: string) => {
    if (
      await experimental_copyToClipboard({ text: value }).catch(() => false)
    ) {
      setCopyStatus({
        text: ru ? "Путь скопирован" : `${label} copied`,
        failed: false,
      });
    } else {
      setCopyStatus({
        text: ru
          ? "Не удалось скопировать путь. Скопируй его вручную."
          : "Could not copy " +
            label.toLowerCase() +
            ". Copy the path manually.",
        failed: true,
        path: value,
      });
    }
  };
  return (
    <section className="space-y-3">
      <SectionHeading
        title={
          ru ? "Хранилище сред разработки Pult" : "Pult development storage"
        }
        description={
          ru
            ? "Базы данных, журналы и файлы тредов локальных сред разработки в ~/.pult-dev."
            : "Databases, logs, and thread files from local development instances in ~/.pult-dev."
        }
      />
      <div className="space-y-3 rounded-lg border border-border bg-card px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-base font-medium tabular-nums">
            {bytes(storage.sizeBytes)}
          </p>
          <Select
            value={filter}
            onValueChange={(value) => {
              onSelectionChange();
              setFilter(value);
              setExpandedGroups(new Set());
              setCopyStatus(null);
            }}
          >
            <SelectTrigger
              aria-label={
                ru ? "Фильтр сред разработки" : "Filter development storage"
              }
              className="h-8 w-56 max-w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">
                {ru ? "Все записи" : "All entries"} ({storage.entries.length})
              </SelectItem>
              <SelectItem value="missing">
                {ru ? "Нет рабочей копии" : "Missing checkouts"} (
                {missing.length})
              </SelectItem>
              <SelectItem value="archived">
                {ru ? "Только архивные треды" : "Archived threads only"} (
                {archived.length})
              </SelectItem>
              <SelectItem value="unlinked">
                {ru ? "Другие экземпляры" : "Other instances"} (
                {unlinked.length})
              </SelectItem>
              <SelectItem value="unresolved">
                {ru ? "Неизвестный источник" : "Unidentified source"} (
                {unresolved.length})
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        {selectedEntries.length > 0 && (
          <div className="space-y-3">
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted/50 px-3 py-2"
            >
              <p className="text-xs tabular-nums">
                {ru
                  ? "Выбрано · " + selectedEntries.length
                  : plural(selectedEntries.length, "instance") +
                    " selected"}{" "}
                ·{" "}
                {bytes(
                  selectedEntries.reduce(
                    (total, entry) => total + entry.sizeBytes,
                    0,
                  ),
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onSelectionChange();
                    setSelected(new Set());
                  }}
                >
                  {ru ? "Снять выделение" : "Clear selection"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={rowDisabled}
                  onClick={() =>
                    onRemoveSelected(selectedEntries, selectionKey)
                  }
                >
                  {ru ? "Удалить выбранные" : "Remove selected"}
                </Button>
              </div>
            </div>
            {confirmationKey === selectionKey && confirmation}
          </div>
        )}
        <div className="divide-y divide-border border-t border-border">
          {groups
            .filter((group) => group.entries.length > 0)
            .map((group) => {
              const available = selectable(group.entries);
              const groupKey = developmentSelectionKey(group.title, available);
              return (
                <div key={group.title} className="py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <Checkbox
                      aria-label={
                        ru
                          ? "Выбрать все · " + group.title
                          : `Select all ${group.title.toLowerCase()}`
                      }
                      checked={
                        available.length > 0 &&
                        available.every((entry) => selected.has(entry.name))
                          ? true
                          : available.some((entry) => selected.has(entry.name))
                            ? "indeterminate"
                            : false
                      }
                      onCheckedChange={(checked) =>
                        setSelection(available, checked === true)
                      }
                      disabled={available.length === 0}
                    />
                    <h3 className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
                      {group.title}{" "}
                      <span className="font-normal tabular-nums text-muted-foreground">
                        ({group.entries.length.toLocaleString()})
                      </span>
                      {group.description && (
                        <span className="font-normal text-subtle-foreground">
                          {" "}
                          · {group.description}
                        </span>
                      )}
                    </h3>
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      aria-label={
                        ru
                          ? "Удалить все · " + group.title
                          : `Remove all ${group.title.toLowerCase()}`
                      }
                      disabled={rowDisabled || available.length === 0}
                      onClick={() => onRemoveSelected(available, groupKey)}
                    >
                      {ru ? "Удалить все" : "Remove all"}
                    </Button>
                  </div>
                  {confirmationKey === groupKey && (
                    <div className="mt-2">{confirmation}</div>
                  )}
                  <div className="mt-2 space-y-3">
                    {(expandedGroups.has(group.title)
                      ? group.entries
                      : group.entries.slice(0, PREVIEW_COUNT)
                    ).map((entry) => {
                      const primary = entry.threads[0];
                      const label =
                        primary?.title ?? developerEntryLabel(entry);
                      return (
                        <div key={entry.name} className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <Checkbox
                              className="mt-0.5"
                              aria-label={
                                ru ? "Выбрать · " + label : `Select ${label}`
                              }
                              disabled={entry.current}
                              checked={
                                !entry.current && selected.has(entry.name)
                              }
                              onCheckedChange={(checked) =>
                                setSelection([entry], checked === true)
                              }
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              {primary ? (
                                <ThreadTitle
                                  title={primary.title}
                                  pills={primary.archived ? ["archived"] : []}
                                  onOpen={() =>
                                    navigate.toThread(primary.threadId)
                                  }
                                />
                              ) : (
                                <p className="wrap-anywhere text-sm">{label}</p>
                              )}
                              {entry.threads.length > 1 && (
                                <p className="text-xs text-muted-foreground">
                                  Also linked to{" "}
                                  {plural(
                                    entry.threads.length - 1,
                                    "other thread",
                                  )}
                                </p>
                              )}
                              {entry.sourcePathState === "missing" && (
                                <p className="text-xs text-muted-foreground">
                                  {ru
                                    ? "Рабочая копия удалена"
                                    : "Checkout no longer exists"}
                                </p>
                              )}
                              {entry.sourcePath !== null &&
                                entry.sourcePathState === "unknown" && (
                                  <p className="text-xs text-muted-foreground">
                                    {ru
                                      ? "Не удалось проверить наличие рабочей копии"
                                      : "Could not check whether the checkout exists"}
                                  </p>
                                )}
                              {entry.current ? (
                                <p className="text-xs text-muted-foreground">
                                  {ru
                                    ? "Pult запущен из этой среды"
                                    : "This Pult is running from this instance"}
                                </p>
                              ) : (
                                entry.running &&
                                entry.sourcePathState !== "missing" && (
                                  <p className="text-xs text-muted-foreground">
                                    {ru
                                      ? "При последнем сканировании сервер работал"
                                      : "Dev server running at last scan"}
                                  </p>
                                )
                              )}
                            </div>
                            <div className="flex h-5 shrink-0 items-center gap-2">
                              <span className="text-xs font-normal tabular-nums text-muted-foreground">
                                {bytes(entry.sizeBytes)}
                              </span>
                              <RowActionButton
                                busy={isRemoving(entry.name)}
                                label={
                                  ru ? "Удалить экземпляр" : "Remove instance"
                                }
                                target={label}
                                disabled={rowDisabled || entry.current}
                                onClick={() => onRemove(entry, label)}
                              />
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="-my-1.5 size-7"
                                    aria-label={
                                      ru
                                        ? "Действия · " + label
                                        : `Actions for ${label}`
                                    }
                                  >
                                    <Icon
                                      name="MoreHorizontal"
                                      className="size-4"
                                    />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {entry.threads.map((thread) => (
                                    <DropdownMenuItem
                                      key={thread.threadId}
                                      onSelect={() =>
                                        navigate.toThread(thread.threadId)
                                      }
                                    >
                                      {ru ? "Открыть тред" : "Open thread"}
                                      {entry.threads.length > 1
                                        ? `: ${thread.title}`
                                        : ""}
                                    </DropdownMenuItem>
                                  ))}
                                  {entry.threads.length > 0 && (
                                    <DropdownMenuSeparator />
                                  )}
                                  {entry.sourcePath !== null && (
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        void copyPath(
                                          entry.sourcePath!,
                                          "Source checkout path",
                                        )
                                      }
                                    >
                                      {ru
                                        ? "Скопировать путь к рабочей копии"
                                        : "Copy source checkout path"}
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      void copyPath(
                                        `${storage.path}/${entry.name}`,
                                        "Dev data path",
                                      )
                                    }
                                  >
                                    {ru
                                      ? "Скопировать путь к данным среды"
                                      : "Copy dev data path"}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>
                          {confirmationKey === `dev-instance:${entry.name}` &&
                            confirmation}
                        </div>
                      );
                    })}
                  </div>
                  {group.entries.length > PREVIEW_COUNT && (
                    <ShowMoreToggle
                      className="mt-3"
                      expanded={expandedGroups.has(group.title)}
                      total={group.entries.length}
                      onToggle={() => toggleGroup(group.title)}
                    />
                  )}
                </div>
              );
            })}
        </div>
        {filtered.length === 0 && (
          <p className="py-4 text-xs text-muted-foreground">
            {ru
              ? "В этой категории нет записей."
              : "No entries in this category."}
          </p>
        )}
        {copyStatus && (
          <p
            role={copyStatus.failed ? "alert" : "status"}
            className={cn(
              "text-xs",
              copyStatus.failed
                ? "text-destructive-text"
                : "text-muted-foreground",
            )}
          >
            {copyStatus.text}
            {copyStatus.path && (
              <code className="block select-all wrap-anywhere">
                {copyStatus.path}
              </code>
            )}
          </p>
        )}
      </div>
    </section>
  );
}

function threadStorageBytes(report: NonNullable<HostReport["report"]>) {
  return (
    report.activeThreadBytes + report.archivedThreadBytes + report.orphanBytes
  );
}
function categories(report: NonNullable<HostReport["report"]>, ru = false) {
  const threads = report.developerStorage ? " threads" : "";
  return [
    {
      label: ru ? "Активные треды" : `Active${threads}`,
      value: report.activeThreadBytes,
      count: report.threadsWithStorageCount - report.archivedThreadCount,
    },
    {
      label: ru ? "Архивные треды" : `Archived${threads}`,
      value: report.archivedThreadBytes,
      count: report.archivedThreadCount,
    },
    ...(report.orphanBytes > 0
      ? [
          {
            label: ru ? "Файлы удалённых тредов" : "Orphaned",
            value: report.orphanBytes,
            count: report.orphanCount,
          },
        ]
      : []),
    ...(report.developerStorage
      ? [
          {
            label: ru ? "Разработка Pult" : "Pult development",
            value: report.developerStorage.sizeBytes,
            count: report.developerStorage.entries.length,
          },
        ]
      : []),
  ];
}

function StorageBreakdown({
  report,
}: {
  report: NonNullable<HostReport["report"]>;
}) {
  const ru = useRussian();
  return (
    <table className="w-full text-xs">
      <caption className="sr-only">
        {ru ? "Занятое место по категориям" : "Storage by category"}
      </caption>
      <thead>
        <tr className="text-muted-foreground">
          <th scope="col" className="pb-2 text-left font-normal">
            {ru ? "Категория" : "Category"}
          </th>
          <th scope="col" className="pb-2 pl-3 text-right font-normal">
            {ru ? "Количество" : "Count"}
          </th>
          <th scope="col" className="pb-2 pl-3 text-right font-normal">
            {ru ? "Размер" : "Size"}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {categories(report, ru).map((category) => (
          <tr key={category.label}>
            <th scope="row" className="py-2 text-left font-normal">
              {category.label}
            </th>
            <td className="py-2 pl-3 text-right tabular-nums text-muted-foreground">
              {category.count.toLocaleString()}
            </td>
            <td className="whitespace-nowrap py-2 pl-3 text-right tabular-nums">
              {bytes(category.value)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default definePluginApp((app) => {
  app.experimental_icons.register({
    name: "DatabaseRestore",
    component: DatabaseRestoreIcon,
  });
  app.slots.navPanel({
    id: PANEL,
    title: "Storage & retention",
    icon: "DatabaseRestore",
    path: PANEL,
    component: StoragePanel,
  });
});
