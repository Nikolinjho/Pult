import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import {
  experimental_THREAD_ACTION_GROUPS,
  experimental_useRpcKeyedQuery,
  experimental_useRpcMutation,
  experimental_useUiPreference,
  useSettings,
  type PluginThreadActionDataInput,
  type PluginThreadActionRegistration,
} from "@pult/plugin-sdk/app";
import { pushNotificationsRpcContract } from "./contract.js";
import {
  NOTIFICATION_LEVEL_LABELS,
  notificationLevelSchema,
  ownNotificationLevelSchema,
  resolveThreadNotifications,
  UNSET_THREAD_NOTIFICATIONS,
  type NotificationDefaults,
  type NotificationLevel,
  type OwnNotificationLevel,
  type ThreadNotificationInputs,
  type ThreadNotifications,
} from "./preferences.js";

const levelLabelsRu: Record<OwnNotificationLevel, string> = {
  inherit: "По умолчанию",
  all: "Все события",
  "input-only": "Только запросы ответа",
  muted: "Выключены",
};

export interface ThreadNotificationsData {
  ru: boolean;
  levels: ReadonlyMap<string, ThreadNotificationInputs>;
  defaults: NotificationDefaults | null;
  error: string | null;
  unloadedThreadIds: ReadonlySet<string>;
  retry(): Promise<void>;
  setLevels(
    threadIds: readonly string[],
    level: OwnNotificationLevel,
  ): Promise<void>;
}

function parseDefaults(
  values: Record<string, string | number | boolean> | undefined,
): NotificationDefaults | null {
  const defaultLevel = notificationLevelSchema.safeParse(values?.defaultLevel);
  const childLevel = ownNotificationLevelSchema.safeParse(values?.childLevel);
  if (!defaultLevel.success || !childLevel.success) return null;
  return { defaultLevel: defaultLevel.data, childLevel: childLevel.data };
}

function selectNotificationRows(
  rows: Record<string, ThreadNotificationInputs>,
) {
  return {
    levels: Object.fromEntries(
      Object.entries(rows).filter(
        ([, value]) => value.own !== "inherit" || value.ancestorCap !== null,
      ),
    ),
    loaded: Object.fromEntries(Object.keys(rows).map((key) => [key, true])),
  };
}

function useThreadNotificationsData({
  threadIds,
}: PluginThreadActionDataInput): ThreadNotificationsData {
  const { mutate: saveLevel } = experimental_useRpcMutation({
    contract: pushNotificationsRpcContract,
    method: "threadNotifications.set",
    optimistic: ({ threadId, level }, cache) => {
      cache.updateKey("threadNotifications.keyed", threadId, (current) => ({
        ...current,
        own: level,
      }));
    },
  });
  const { values } = useSettings();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const query = experimental_useRpcKeyedQuery({
    contract: pushNotificationsRpcContract,
    method: "threadNotifications.keyed",
    keys: threadIds,
    select: selectNotificationRows,
  });
  const retry = query.refetch;
  const error = query.error?.message ?? null;
  const loaded = query.data?.loaded;
  const unloadedThreadIds = useMemo(
    () => new Set(threadIds.filter((id) => loaded?.[id] !== true)),
    [loaded, threadIds],
  );
  const levels = useMemo(
    () => new Map(Object.entries(query.data?.levels ?? {})),
    [query.data?.levels],
  );
  const setLevels = useCallback(
    async (threadIds: readonly string[], level: OwnNotificationLevel) => {
      try {
        await Promise.all(
          threadIds.map((threadId) => saveLevel({ threadId, level })),
        );
      } catch (error) {
        toast.error(
          ru
            ? "Не удалось изменить уведомления. Повтори попытку."
            : "Failed to update notifications. Try again.",
          {
            description: error instanceof Error ? error.message : undefined,
          },
        );
      }
    },
    [ru, saveLevel],
  );

  const defaults = useMemo(() => parseDefaults(values), [values]);

  return useMemo(
    () => ({
      ru,
      levels,
      defaults,
      setLevels,
      error,
      unloadedThreadIds,
      retry,
    }),
    [ru, defaults, levels, setLevels, error, unloadedThreadIds, retry],
  );
}

const LEVEL_ICONS: Record<NotificationLevel, string> = {
  all: "push-notifications/ringing",
  "input-only": "BellDot",
  muted: "push-notifications/off",
};

function capHint(row: ThreadNotifications, ru: boolean): string | undefined {
  if (row.source === "parent")
    return ru ? "Ограничены родительским тредом" : "Limited by a parent thread";
  if (row.source === "ancestor")
    return ru
      ? "Ограничены вышестоящим тредом"
      : "Limited by an ancestor thread";
  return undefined;
}

function notificationChoices(
  data: ThreadNotificationsData,
  unloaded: boolean,
  selected: OwnNotificationLevel | null,
) {
  const labels = data.ru ? levelLabelsRu : NOTIFICATION_LEVEL_LABELS;
  const items =
    unloaded && data.error !== null
      ? []
      : ownNotificationLevelSchema.options.map((id) => ({
          id,
          label: labels[id],
          selected: !unloaded && id === selected,
        }));
  return data.error === null
    ? items
    : [...items, { id: "retry", label: data.ru ? "Повторить" : "Retry" }];
}

function unloadedDetail(data: ThreadNotificationsData) {
  if (data.error !== null)
    return data.ru ? "Уведомления недоступны" : "Notifications unavailable";
  return data.ru ? "Загрузка…" : "Loading…";
}

export const notificationsThreadAction: PluginThreadActionRegistration<ThreadNotificationsData> =
  {
    id: "notifications",
    title: "Notifications",
    icon: "BellDot",
    group: experimental_THREAD_ACTION_GROUPS.state,
    order: 50,
    useData: useThreadNotificationsData,
    item: ({ thread, data }) => {
      if (thread.archivedAt !== null) return null;
      const stored = data.levels.get(thread.id) ?? UNSET_THREAD_NOTIFICATIONS;
      const resolved =
        data.defaults === null
          ? null
          : resolveThreadNotifications(
              stored,
              { parentThreadId: thread.parentThreadId },
              data.defaults,
            );
      const unavailable = data.unloadedThreadIds.has(thread.id);
      const labels = data.ru ? levelLabelsRu : NOTIFICATION_LEVEL_LABELS;
      const hint =
        data.error ??
        (resolved === null ? undefined : capHint(resolved, data.ru));
      return {
        label: data.ru ? "Уведомления" : "Notifications",
        ...(unavailable
          ? { detail: unloadedDetail(data) }
          : resolved === null
            ? {}
            : { detail: labels[resolved.effective] }),
        icon:
          unavailable || resolved === null
            ? "BellDot"
            : LEVEL_ICONS[resolved.effective],
        choices: {
          ...(hint === undefined ? {} : { hint }),
          items: notificationChoices(data, unavailable, stored.own),
        },
        run: async ({ value }) => {
          if (value === "retry") {
            await data.retry();
            return;
          }
          const level = ownNotificationLevelSchema.safeParse(value);
          if (!level.success) return;
          await data.setLevels([thread.id], level.data);
        },
      };
    },
    experimental_bulkItem: ({ threads, data }) => {
      const active = threads.filter((thread) => thread.archivedAt === null);
      const [first] = active;
      if (first === undefined) return null;
      const stored = active.map(
        (thread) => data.levels.get(thread.id) ?? UNSET_THREAD_NOTIFICATIONS,
      );
      const sharedOwn = stored.every((row) => row.own === stored[0]?.own)
        ? (stored[0]?.own ?? null)
        : null;
      const defaults = data.defaults;
      const resolved =
        defaults === null
          ? null
          : active.map((thread, index) =>
              resolveThreadNotifications(
                stored[index] ?? UNSET_THREAD_NOTIFICATIONS,
                { parentThreadId: thread.parentThreadId },
                defaults,
              ),
            );
      const sharedEffective =
        resolved !== null &&
        resolved.every((row) => row.effective === resolved[0]?.effective)
          ? (resolved[0]?.effective ?? null)
          : null;
      const unavailable = active.some((thread) =>
        data.unloadedThreadIds.has(thread.id),
      );
      const labels = data.ru ? levelLabelsRu : NOTIFICATION_LEVEL_LABELS;
      const capped = resolved?.some(
        (row) => capHint(row, data.ru) !== undefined,
      );
      const hint =
        data.error ??
        (capped
          ? data.ru
            ? "Уведомления части тредов ограничены родительским тредом"
            : "Some threads are limited by a parent thread"
          : undefined);
      return {
        label: data.ru ? "Уведомления" : "Notifications",
        ...(unavailable
          ? { detail: unloadedDetail(data) }
          : resolved === null
            ? {}
            : {
                detail:
                  sharedEffective === null
                    ? data.ru
                      ? "Разные уровни"
                      : "Mixed"
                    : labels[sharedEffective],
              }),
        icon:
          unavailable || sharedEffective === null
            ? "BellDot"
            : LEVEL_ICONS[sharedEffective],
        choices: {
          ...(hint === undefined ? {} : { hint }),
          items: notificationChoices(data, unavailable, sharedOwn),
        },
        run: async ({ value }) => {
          if (value === "retry") {
            await data.retry();
            return;
          }
          const level = ownNotificationLevelSchema.safeParse(value);
          if (!level.success) return;
          await data.setLevels(
            active.map((thread) => thread.id),
            level.data,
          );
        },
      };
    },
  };
