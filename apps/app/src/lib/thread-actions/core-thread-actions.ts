import { english, translateRussian, type Translate } from "@/lib/i18n";
import { useMemo } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import type { SnoozePreset } from "@pult/domain";
import {
  formatSnoozeWakeTime,
  listSnoozeMenuOptions,
  resolveSnoozePreset,
} from "@pult/shared-ui/lib/snooze-time";
import { formatScheduleTime } from "@pult/shared-ui/lib/schedule-time";
import { snoozePresetsAtom } from "@/lib/thread-snooze/snooze-presets";
import {
  snoozePickerRequestAtom,
  type SnoozePickerRequest,
} from "@/lib/thread-snooze/snooze-picker-request";
import {
  experimental_THREAD_ACTION_GROUPS as GROUPS,
  type PluginAppBuilder,
  type PluginThreadAction,
  type PluginThreadActionItemInput,
  type PluginThreadActionTarget,
} from "@pult/plugin-sdk";
import { definePluginApp } from "@/lib/plugin-app-definition";
import { copyToClipboard } from "@/lib/clipboard";
import { usePultContext } from "@/lib/plugin-pult-context";
import { useSidebarSplitLayout } from "@/lib/plugin-split-layout";
import { collectCoreContributionSlots } from "@/lib/core-contributions";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import { appToast } from "@/components/ui/app-toast";
import { showMutationErrorToast } from "@/lib/mutation-errors";
import { getThreadRoutePath } from "@/lib/route-paths";
import { restoreWithThreadArchiveFlight } from "@/components/thread/thread-archive-flight";

export function getThreadUrl(thread: PluginThreadActionTarget): string {
  return new URL(
    getThreadRoutePath({ projectId: thread.projectId, threadId: thread.id }),
    window.location.origin,
  ).toString();
}

interface SplitAvailability {
  available: boolean;
  focusedThreadId: string | null;
  otherPaneThreadIds: ReadonlySet<string>;
}

function useSplitAvailability(): SplitAvailability {
  const isCompact = useIsCompactViewport();
  const layout = useSidebarSplitLayout();
  const { threadId } = usePultContext();
  const panes = layout?.panes ?? [];
  const focusedPane = panes.find((pane) => pane.isFocused);
  const focusedThreadId =
    panes.length === 0 ? threadId : (focusedPane?.threadId ?? null);
  const otherPaneThreadIdsKey = panes
    .flatMap((pane) =>
      pane !== focusedPane && pane.threadId !== null ? [pane.threadId] : [],
    )
    .join("\n");
  return useMemo(
    () => ({
      available: !isCompact,
      focusedThreadId,
      otherPaneThreadIds: new Set(
        otherPaneThreadIdsKey === "" ? [] : otherPaneThreadIdsKey.split("\n"),
      ),
    }),
    [focusedThreadId, isCompact, otherPaneThreadIdsKey],
  );
}

function afterMenuCloses(run: () => void): void {
  window.setTimeout(run, 0);
}

const threadPlural = new Intl.PluralRules("ru");

function describeThreadCount(count: number, t: Translate): string {
  if (t === translateRussian) {
    const form = threadPlural.select(count);
    return `${count} ${form === "one" ? "тред" : form === "few" ? "треда" : "тредов"}`;
  }
  return count === 1 ? "1 thread" : `${count} threads`;
}

async function runForEach(
  threads: readonly PluginThreadActionTarget[],
  run: (thread: PluginThreadActionTarget) => Promise<unknown>,
  fallbackMessage: string,
): Promise<void> {
  const results = await Promise.allSettled(threads.map(run));
  const failure = results.find((result) => result.status === "rejected");
  if (failure !== undefined) {
    showMutationErrorToast({ error: failure.reason, fallbackMessage });
  }
}

type ParentNotifications = PluginThreadActionTarget["parentNotifications"];

const PARENT_NOTIFICATIONS_LABELS = {
  auto: "Auto",
  stuck: "When stuck",
  off: "Off",
} satisfies Record<ParentNotifications, string>;

function isParentNotifications(
  value: string | undefined,
): value is ParentNotifications {
  return (
    value !== undefined && Object.hasOwn(PARENT_NOTIFICATIONS_LABELS, value)
  );
}

const PARENT_NOTIFICATIONS_VALUES = Object.keys(
  PARENT_NOTIFICATIONS_LABELS,
).filter(isParentNotifications);

function parentNotificationsAction(
  threads: readonly PluginThreadActionTarget[],
  children: readonly PluginThreadActionTarget[],
  sdk: PluginThreadActionItemInput<unknown>["sdk"],
  t: Translate,
): PluginThreadAction | null {
  const [first] = children;
  if (first === undefined) return null;
  const shared = children.every(
    (thread) => thread.parentNotifications === first.parentNotifications,
  )
    ? first.parentNotifications
    : null;
  return {
    label: t("Notify parent"),
    detail:
      shared === null ? t("Mixed") : t(PARENT_NOTIFICATIONS_LABELS[shared]),
    icon: "Megaphone02",
    choices: {
      ...(children.length < threads.length
        ? {
            hint:
              t === translateRussian
                ? `Тредов с родительским тредом — ${children.length}`
                : `Applies to ${describeThreadCount(children.length, t)} with a parent`,
          }
        : {}),
      items: PARENT_NOTIFICATIONS_VALUES.map((parentNotifications) => ({
        id: parentNotifications,
        label: t(PARENT_NOTIFICATIONS_LABELS[parentNotifications]),
        selected: parentNotifications === shared,
      })),
    },
    run: async ({ value }) => {
      if (!isParentNotifications(value)) return;
      const parentNotifications = value;
      await runForEach(
        children.filter(
          (thread) => thread.parentNotifications !== parentNotifications,
        ),
        (thread) =>
          sdk.threads.update({
            threadId: thread.id,
            parentNotifications,
          }),
        children.length === 1
          ? t("Failed to change parent notifications.")
          : t("Failed to change parent notifications for some threads."),
      );
    },
  };
}

function childThreads(
  threads: readonly PluginThreadActionTarget[],
): PluginThreadActionTarget[] {
  return threads.filter((thread) => thread.parentThreadId !== null);
}

interface SnoozeMenuData {
  presets: readonly SnoozePreset[];
  requestPickTime(request: SnoozePickerRequest): void;
}

function useSnoozeMenuData(): SnoozeMenuData {
  const presets = useAtomValue(snoozePresetsAtom);
  const requestPickTime = useSetAtom(snoozePickerRequestAtom);
  return useMemo(() => ({ presets, requestPickTime }), [presets, requestPickTime]);
}

function snoozeTime(until: number) {
  return new Date(until).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const SNOOZE_PICK_TIME_CHOICE = "pick";
const SNOOZE_PRESET_CHOICE_PREFIX = "preset:";

function snoozableThreads(
  threads: readonly PluginThreadActionTarget[],
): PluginThreadActionTarget[] {
  return threads.filter(
    (thread) => thread.archivedAt === null && !thread.isHidden,
  );
}

async function snoozeThreads(
  threads: readonly PluginThreadActionTarget[],
  until: number,
  sdk: PluginThreadActionItemInput<unknown>["sdk"],
  t: Translate,
): Promise<void> {
  const results = await Promise.allSettled(
    threads.map((thread) => sdk.threads.snooze({ threadId: thread.id, until })),
  );
  const failure = results.find((result) => result.status === "rejected");
  if (failure !== undefined) {
    showMutationErrorToast({
      error: failure.reason,
      fallbackMessage:
        threads.length === 1
          ? t("Failed to snooze thread.")
          : t("Failed to snooze some threads."),
    });
    return;
  }
  appToast.success(
    t === translateRussian
      ? `Отложено до ${snoozeTime(until)}`
      : `Snoozed until ${formatScheduleTime(until, Date.now())}`,
  );
}

function snoozeAction(
  threads: readonly PluginThreadActionTarget[],
  data: SnoozeMenuData,
  sdk: PluginThreadActionItemInput<unknown>["sdk"],
  t: Translate,
): PluginThreadAction | null {
  const targets = snoozableThreads(threads);
  const [first] = targets;
  if (first === undefined) return null;
  if (targets.every((thread) => thread.snoozedUntil !== null)) {
    return {
      label: t("Unsnooze"),
      detail:
        targets.length === 1 && first.snoozedUntil !== null
          ? t === translateRussian
            ? `Отложено до ${snoozeTime(first.snoozedUntil)}`
            : `Snoozed until ${formatSnoozeWakeTime(first.snoozedUntil, Date.now())}`
          : undefined,
      icon: "ClockArrowUp",
      run: () =>
        runForEach(
          targets,
          (thread) => sdk.threads.unsnooze({ threadId: thread.id }),
          targets.length === 1
            ? t("Failed to unsnooze thread.")
            : t("Failed to unsnooze threads."),
        ),
    };
  }
  const options = listSnoozeMenuOptions(data.presets, Date.now());
  return {
    label: t("Snooze"),
    icon: "Clock",
    choices: {
      ...(targets.length < threads.length
        ? {
            hint:
              t === translateRussian
                ? `Можно отложить ${describeThreadCount(targets.length, t)}`
                : `Applies to ${describeThreadCount(targets.length, t)} that can be snoozed`,
          }
        : {}),
      items: [
        ...options.map((option) => ({
          id: option.id,
          label:
            t === translateRussian ? snoozeTime(option.until) : option.label,
        })),
        { id: SNOOZE_PICK_TIME_CHOICE, label: t("Pick a time…") },
      ],
    },
    run: async ({ value }) => {
      if (value === SNOOZE_PICK_TIME_CHOICE) {
        afterMenuCloses(() =>
          data.requestPickTime({
            threadCount: targets.length,
            snooze: (until) => snoozeThreads(targets, until, sdk, t),
          }),
        );
        return;
      }
      if (value === undefined || !value.startsWith(SNOOZE_PRESET_CHOICE_PREFIX)) {
        return;
      }
      const preset =
        data.presets[
          Number.parseInt(value.slice(SNOOZE_PRESET_CHOICE_PREFIX.length), 10)
        ];
      if (preset === undefined) return;
      await snoozeThreads(
        targets,
        resolveSnoozePreset(preset, Date.now()),
        sdk,
        t,
      );
    },
  };
}

function registerThreadActions(app: PluginAppBuilder, t: Translate) {
  app.slots.experimental_threadAction({
    id: "split",
    group: GROUPS.open,
    order: 10,
    title: t("Open in split"),
    icon: "Columns2",
    useData: useSplitAvailability,
    item: ({ thread, data, navigate }) =>
      !data.available || data.focusedThreadId === thread.id
        ? null
        : {
            label: data.otherPaneThreadIds.has(thread.id)
              ? t("Focus split")
              : t("Open in split"),
            icon: "Columns2",
            run: () => navigate.toThread(thread.id, { split: true }),
          },
  });
  app.slots.experimental_threadAction({
    id: "newThreadInEnvironment",
    group: GROUPS.open,
    order: 30,
    title: t("New thread in environment"),
    icon: "MessageSquarePlus",
    useData: useIsCompactViewport,
    item: ({ thread, data: isCompact, navigate }) => {
      const environment = thread.environment;
      if (!isCompact || environment === null || environment.path === null) {
        return null;
      }
      return {
        label: t("New thread in environment"),
        icon: "MessageSquarePlus",
        run: () =>
          navigate.toCompose({
            projectId: thread.projectId,
            environmentId: environment.id,
            placement: {
              sectionId: thread.sectionId,
              pinned: thread.pinnedAt !== null,
            },
            focusPrompt: true,
          }),
      };
    },
  });
  app.slots.experimental_threadAction({
    id: "handoff",
    group: GROUPS.open,
    order: 25,
    title: t("Continue in another agent"),
    icon: "ArrowTurnForward",
    item: ({ thread, threadRequests }) =>
      thread.archivedAt !== null || thread.isHidden
        ? null
        : {
            label: t("Continue in another agent…"),
            icon: "ArrowTurnForward",
            run: () =>
              afterMenuCloses(
                () => void threadRequests.requestHandoff(thread.id),
              ),
          },
  });
  app.slots.experimental_threadAction({
    id: "copyLink",
    group: GROUPS.open,
    order: 20,
    title: t("Copy link"),
    icon: "Copy",
    item: ({ thread }) => ({
      label: t("Copy link"),
      icon: "Copy",
      run: async () => {
        if (await copyToClipboard({ text: getThreadUrl(thread) })) {
          appToast.success(t("Thread link copied"));
        } else {
          appToast.error(t("Failed to copy thread link"));
        }
      },
    }),
  });
  app.slots.experimental_threadAction({
    id: "read",
    group: GROUPS.state,
    order: 30,
    title: t("Mark read / unread"),
    icon: "MailOpen",
    item: ({ thread, sdk }) => ({
      label: thread.isUnread ? t("Mark read") : t("Mark unread"),
      icon: thread.isUnread ? "MailOpen" : "Mail",
      run: async () => {
        try {
          if (thread.isUnread) {
            await sdk.threads.markRead({ threadId: thread.id });
          } else {
            await sdk.threads.markUnread({ threadId: thread.id });
          }
        } catch (error) {
          showMutationErrorToast({
            error,
            fallbackMessage: thread.isUnread
              ? t("Failed to mark thread read")
              : t("Failed to mark thread unread"),
          });
        }
      },
    }),
    experimental_bulkItem: ({ threads, sdk }) => {
      const anyUnread = threads.some((thread) => thread.isUnread);
      return {
        label: anyUnread ? t("Mark read") : t("Mark unread"),
        icon: anyUnread ? "MailOpen" : "Mail",
        run: () =>
          runForEach(
            threads,
            (thread) =>
              anyUnread
                ? sdk.threads.markRead({ threadId: thread.id })
                : sdk.threads.markUnread({ threadId: thread.id }),
            anyUnread
              ? t("Failed to mark threads read")
              : t("Failed to mark threads unread"),
          ),
      };
    },
  });
  app.slots.experimental_threadAction({
    id: "pin",
    group: GROUPS.state,
    order: 20,
    title: t("Pin"),
    icon: "Pin",
    item: ({ thread, sdk }) => {
      const isPinned = thread.pinnedAt !== null;
      if (thread.isHidden && !isPinned) return null;
      return {
        label: isPinned ? t("Unpin") : t("Pin"),
        icon: isPinned ? "PinOff" : "Pin",
        run: async () => {
          try {
            if (isPinned) {
              await sdk.threads.unpin({ threadId: thread.id });
            } else {
              await sdk.threads.pin({ threadId: thread.id });
            }
          } catch (error) {
            showMutationErrorToast({
              error,
              fallbackMessage: isPinned
                ? t("Failed to unpin thread.")
                : t("Failed to pin thread."),
            });
          }
        },
      };
    },
    experimental_bulkItem: ({ threads, sdk }) => {
      const allPinned = threads.every((thread) => thread.pinnedAt !== null);
      return {
        label: allPinned ? t("Unpin") : t("Pin"),
        icon: allPinned ? "PinOff" : "Pin",
        run: async () => {
          if (allPinned) {
            await runForEach(
              threads,
              (thread) => sdk.threads.unpin({ threadId: thread.id }),
              t("Failed to unpin threads."),
            );
            return;
          }
          try {
            for (const thread of threads
              .filter((candidate) => candidate.pinnedAt === null)
              .reverse()) {
              await sdk.threads.pin({ threadId: thread.id });
            }
          } catch (error) {
            showMutationErrorToast({
              error,
              fallbackMessage: t("Failed to pin threads."),
            });
          }
        },
      };
    },
  });
  app.slots.experimental_threadAction({
    id: "snooze",
    group: GROUPS.state,
    order: 40,
    title: t("Snooze"),
    icon: "Clock",
    useData: useSnoozeMenuData,
    item: ({ thread, data, sdk }) => snoozeAction([thread], data, sdk, t),
    experimental_bulkItem: ({ threads, data, sdk }) =>
      snoozeAction(threads, data, sdk, t),
  });
  app.slots.experimental_threadAction({
    id: "parentNotifications",
    group: GROUPS.state,
    order: 60,
    title: t("Notify parent"),
    icon: "Megaphone02",
    item: ({ thread, sdk }) =>
      parentNotificationsAction([thread], childThreads([thread]), sdk, t),
    experimental_bulkItem: ({ threads, sdk }) =>
      parentNotificationsAction(threads, childThreads(threads), sdk, t),
  });
  app.slots.experimental_threadAction({
    id: "rename",
    group: GROUPS.organize,
    order: 10,
    title: t("Rename"),
    icon: "Edit",
    item: ({ thread }) => ({
      label: t("Rename"),
      icon: "Edit",
      run: ({ requestRename }) => requestRename(thread.id),
    }),
  });
  app.slots.experimental_threadAction({
    id: "regenerateTitle",
    group: GROUPS.organize,
    order: 20,
    title: t("Regenerate title"),
    icon: "RotateCcw",
    item: ({ thread, sdk }) => ({
      label: t("Regenerate title"),
      icon: "RotateCcw",
      run: async () => {
        const toastId = appToast.loading(t("Regenerating title"));
        try {
          await sdk.threads.experimental_regenerateTitle({
            threadId: thread.id,
          });
          appToast.dismiss(toastId);
        } catch (error) {
          appToast.dismiss(toastId);
          showMutationErrorToast({
            error,
            fallbackMessage: t("Failed to regenerate title."),
          });
        }
      },
    }),
  });
  app.slots.experimental_threadAction({
    id: "archive",
    group: GROUPS.lifecycle,
    title: t("Archive"),
    icon: "Archive",
    item: ({ thread, sdk, threadRequests }) => {
      const isArchived = thread.archivedAt !== null;
      return {
        label: isArchived ? t("Unarchive") : t("Archive"),
        icon: isArchived ? "ArchiveRestore" : "Archive",
        run: async () => {
          if (!isArchived) {
            afterMenuCloses(
              () => void threadRequests.requestArchive([thread.id]),
            );
            return;
          }
          try {
            await restoreWithThreadArchiveFlight(thread.id, () =>
              sdk.threads.unarchive({ threadId: thread.id }),
            );
          } catch (error) {
            showMutationErrorToast({
              error,
              fallbackMessage: t("Failed to unarchive thread."),
            });
          }
        },
      };
    },
    experimental_bulkItem: ({ threads, sdk, threadRequests }) => {
      const active = threads.filter((thread) => thread.archivedAt === null);
      if (active.length > 0) {
        return {
          label:
            t === translateRussian
              ? `В архив (${active.length})`
              : `Archive ${describeThreadCount(active.length, t)}`,
          icon: "Archive",
          run: () =>
            afterMenuCloses(
              () =>
                void threadRequests.requestArchive(
                  active.map((thread) => thread.id),
                ),
            ),
        };
      }
      return {
        label:
          t === translateRussian
            ? `Из архива (${threads.length})`
            : `Unarchive ${describeThreadCount(threads.length, t)}`,
        icon: "ArchiveRestore",
        run: async () => {
          try {
            for (const thread of threads) {
              await sdk.threads.unarchive({ threadId: thread.id });
            }
          } catch (error) {
            showMutationErrorToast({
              error,
              fallbackMessage: t("Failed to unarchive threads."),
            });
          }
        },
      };
    },
  });
  app.slots.experimental_threadAction({
    id: "delete",
    group: GROUPS.lifecycle,
    title: t("Delete"),
    icon: "Trash2",
    item: ({ thread, threadRequests }) => ({
      label: t("Delete"),
      icon: "Trash2",
      variant: "destructive",
      run: () =>
        afterMenuCloses(() => void threadRequests.requestDelete([thread.id])),
    }),
    experimental_bulkItem: ({ threads, threadRequests }) => ({
      label: `${t(t("Delete"))} ${describeThreadCount(threads.length, t)}`,
      icon: "Trash2",
      variant: "destructive",
      run: () =>
        afterMenuCloses(
          () =>
            void threadRequests.requestDelete(
              threads.map((thread) => thread.id),
            ),
        ),
    }),
  });
}

function createThreadActions(t: Translate) {
  return collectCoreContributionSlots(
    definePluginApp((app) => registerThreadActions(app, t)),
    "threadActions",
  );
}

export const CORE_THREAD_ACTIONS = createThreadActions(english);
export const RUSSIAN_THREAD_ACTIONS = createThreadActions(translateRussian);
