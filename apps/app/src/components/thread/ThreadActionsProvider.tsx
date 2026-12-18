import { useLanguage } from "@/lib/i18n";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { snoozePickerRequestAtom } from "@/lib/thread-snooze/snooze-picker-request";
import type { ExperimentalThreadRequests } from "@pult/plugin-sdk";
import { appToast } from "@/components/ui/app-toast";
import {
  closePanesForThreadsAtom,
  type ClosePanesForThreadsResult,
} from "@/lib/split-layout/atoms";
import { THREAD_UNDO_DURATION_MS, type Thread } from "@pult/domain";
import {
  useArchiveThreadAndChildren,
  useDeleteThread,
  useMarkThreadRead,
  useMarkThreadUnread,
  usePinThread,
  useUnarchiveThread,
  useUnpinThread,
  useUpdateThread,
} from "@/hooks/mutations/thread-state-mutations";
import { sdk } from "@/lib/sdk";
import { getPluginBoundSdk } from "@/lib/plugin-bound-sdk";
import { useSystemConfig } from "@/hooks/queries/system-queries";
import { useRouteState } from "@/hooks/useRouteState";
import { useDialogState } from "@pult/shared-ui/use-dialog-state";
import { showMutationErrorToast } from "@/lib/mutation-errors";
import { getThreadDisplayTitle } from "@/lib/thread-title";
import { useRenameController } from "@pult/shared-ui/inline-rename";
import { RenameControllerProvider } from "@/components/sidebar/SidebarInlineRename";
import type {
  ThreadDeleteDialogProps,
  ThreadDeleteDialogTarget,
} from "@/components/dialogs/ThreadDeleteDialog";
import type {
  ThreadArchiveDialogProps,
  ThreadArchiveDialogTarget,
} from "@/components/dialogs/ThreadArchiveDialog";
import type {
  ThreadHandoffDialogProps,
  ThreadHandoffDialogTarget,
} from "@/components/dialogs/ThreadHandoffDialog";
import { defineSplit } from "@/lib/define-split";
import { ThreadToastDescription } from "@/components/thread/ThreadToastDescription";
import { getThreadReadToggleAction } from "@pult/client-core";
import { getRootComposeRoutePath, getThreadRoutePath } from "@/lib/route-paths";
import { useRouteNavigate } from "@/components/ui/app-route-anchor";
import { lookupCachedThread, resolveThread } from "@/lib/cached-thread";
import {
  CORE_THREAD_ACTIONS,
  RUSSIAN_THREAD_ACTIONS,
} from "@/lib/thread-actions/core-thread-actions";
import { ThreadActionCollectors } from "@/lib/thread-actions/thread-action-registry";
import { planThreadSelection } from "@/lib/thread-selection-plan";
import type { ThreadCascadeAction } from "@pult/server-contract";
import { threadRequestsAtom } from "@/lib/thread-requests";
import {
  restoreWithThreadArchiveFlight,
  startThreadArchiveFlight,
} from "./thread-archive-flight";

export interface ThreadActionsContextValue {
  archiveEnvironmentThreads: (environmentId: string) => Promise<void>;
  requestArchive: (thread: Thread) => void;
  requestArchiveThreads: (threads: readonly Thread[]) => void;
  renameThreadAsync: (threadId: string, title: string) => Promise<void>;
  requestDelete: (thread: Thread) => void;
  requestDeleteThreads: (threads: readonly Thread[]) => void;
  unarchiveThread: (thread: Thread) => void;
  togglePin: (thread: Thread) => void;
  toggleRead: (thread: Thread) => void;
}

const ThreadActionsContext = createContext<ThreadActionsContextValue | null>(
  null,
);

export function useThreadActions(): ThreadActionsContextValue {
  const value = useContext(ThreadActionsContext);
  if (!value) {
    throw new Error(
      "useThreadActions must be used within a <ThreadActionsProvider>",
    );
  }
  return value;
}

interface ThreadActionsProviderProps {
  children: ReactNode;
}

interface ArchiveDialogRequest extends ThreadArchiveDialogTarget {
  roots: readonly Thread[];
}

interface DeleteDialogRequest extends ThreadDeleteDialogTarget {
  roots: readonly Thread[];
  cascadeThreadIdsByRootId: ReadonlyMap<string, readonly string[]>;
}

const ThreadDeleteDialog = defineSplit<
  ThreadDeleteDialogProps<DeleteDialogRequest>
>({
  id: "thread-delete-dialog",
  tier: "preload",
  load: () =>
    import("@/components/dialogs/ThreadDeleteDialog").then(
      (module) => module.ThreadDeleteDialog<DeleteDialogRequest>,
    ),
  loading: () => null,
  mountWhen: (props) => props.target !== null,
  keepMounted: true,
});

const ThreadHandoffDialog = defineSplit<ThreadHandoffDialogProps>({
  id: "thread-handoff-dialog",
  tier: "preload",
  load: () =>
    import("@/components/dialogs/ThreadHandoffDialog").then(
      (module) => module.ThreadHandoffDialog,
    ),
  loading: () => null,
  mountWhen: (props) => props.target !== null,
  keepMounted: true,
});

const ThreadSnoozeDialog = defineSplit<{ open: boolean }>({
  id: "thread-snooze-dialog",
  tier: "intent",
  load: () =>
    import("@/components/dialogs/ThreadSnoozeDialog").then(
      (module) => module.ThreadSnoozeDialog,
    ),
  loading: () => null,
  mountWhen: (props) => props.open,
  keepMounted: true,
});

const ThreadArchiveDialog = defineSplit<
  ThreadArchiveDialogProps<ArchiveDialogRequest>
>({
  id: "thread-archive-dialog",
  tier: "preload",
  load: () =>
    import("@/components/dialogs/ThreadArchiveDialog").then(
      (module) => module.ThreadArchiveDialog<ArchiveDialogRequest>,
    ),
  loading: () => null,
  mountWhen: (props) => props.target !== null,
  keepMounted: true,
});

function describeThreadCount(count: number): string {
  return count === 1 ? "1 thread" : `${count} threads`;
}

async function restoreArchivedThreads(
  flightThreadId: string | null,
  archivedThreadIds: readonly string[],
  unarchiveThread: (threadId: string) => Promise<unknown>,
): Promise<boolean> {
  try {
    await restoreWithThreadArchiveFlight(flightThreadId, async () => {
      for (const threadId of [...archivedThreadIds].reverse())
        await unarchiveThread(threadId);
    });
    return true;
  } catch (error) {
    showMutationErrorToast({
      error,
      fallbackMessage: "Failed to restore archived threads",
    });
    return false;
  }
}

interface DialogSettlement {
  resolve: () => void;
  open: boolean;
  performing: boolean;
}

function finishSettlement(settlement: DialogSettlement): void {
  if (!settlement.open && !settlement.performing) settlement.resolve();
}

interface DialogSettlements {
  begin: () => Promise<void>;
  closed: () => void;
  perform: (run: () => Promise<void>) => Promise<void>;
}

function createDialogSettlements(): DialogSettlements {
  let current: DialogSettlement | null = null;
  const close = (settlement: DialogSettlement | null) => {
    if (settlement === null) return;
    settlement.open = false;
    finishSettlement(settlement);
  };
  return {
    begin: () => {
      close(current);
      return new Promise<void>((resolve) => {
        current = { resolve, open: true, performing: false };
      });
    },
    closed: () => close(current),
    perform: async (run) => {
      const settlement = current;
      if (settlement === null) return run();
      settlement.performing = true;
      try {
        await run();
      } finally {
        settlement.performing = false;
        finishSettlement(settlement);
      }
    },
  };
}

function hasRunningWork(thread: Thread): boolean {
  return (
    thread.archivedAt === null &&
    (thread.status === "starting" ||
      thread.status === "active" ||
      thread.status === "stopping")
  );
}

export function ThreadActionsProvider({
  children,
}: ThreadActionsProviderProps) {
  const language = useLanguage();
  const confirmThreadArchive =
    useSystemConfig().data?.generalSettings.confirmThreadArchive ?? true;
  const snoozePickerOpen = useAtomValue(snoozePickerRequestAtom) !== null;
  const navigate = useRouteNavigate();
  const queryClient = useQueryClient();
  const location = useLocation();
  const viewedRoute = `${location.pathname}${location.search}${location.hash}`;
  const viewedRouteRef = useRef(viewedRoute);
  useEffect(() => {
    viewedRouteRef.current = viewedRoute;
  }, [viewedRoute]);
  const { threadId: viewedThreadId } = useRouteState();
  const viewedThreadIdRef = useRef(viewedThreadId);
  useEffect(() => {
    viewedThreadIdRef.current = viewedThreadId;
  }, [viewedThreadId]);
  const closePanesForThreads = useSetAtom(closePanesForThreadsAtom);
  const archiveThreadAndChildrenMutation = useArchiveThreadAndChildren();
  const unarchiveThreadMutation = useUnarchiveThread();
  const markThreadRead = useMarkThreadRead();
  const markThreadUnread = useMarkThreadUnread();
  const pinThread = usePinThread();
  const unpinThread = useUnpinThread();
  const deleteThread = useDeleteThread();
  const inlineRenameThread = useUpdateThread({ showErrorToast: false });
  const threadActionContextAbortRef = useRef<AbortController | null>(null);
  const { mutateAsync: archiveThreadAndChildrenMutateAsync } =
    archiveThreadAndChildrenMutation;
  const { mutate: unarchiveMutate } = unarchiveThreadMutation;
  const { mutate: markReadMutate } = markThreadRead;
  const { mutate: markUnreadMutate } = markThreadUnread;
  const { mutate: pinMutate } = pinThread;
  const { mutate: unpinMutate } = unpinThread;
  const { mutateAsync: deleteMutateAsync } = deleteThread;
  const { mutateAsync: inlineRenameMutateAsync } = inlineRenameThread;

  const renameController = useRenameController();
  const deleteDialog = useDialogState<DeleteDialogRequest>();
  const archiveDialog = useDialogState<ArchiveDialogRequest>();
  const handoffDialog = useDialogState<ThreadHandoffDialogTarget>();
  const [handoffSettlements] = useState(createDialogSettlements);
  const {
    onClose: onCloseHandoffDialog,
    onOpen: openHandoffDialog,
    onOpenChange: onHandoffDialogOpenChange,
  } = handoffDialog;
  const changeHandoffDialogOpen = useCallback(
    (open: boolean) => {
      onHandoffDialogOpenChange(open);
      if (!open) handoffSettlements.closed();
    },
    [handoffSettlements, onHandoffDialogOpenChange],
  );
  const finishHandoff = useCallback(
    (created: { id: string; projectId: string }) => {
      onCloseHandoffDialog();
      handoffSettlements.closed();
      navigate(
        getThreadRoutePath({
          projectId: created.projectId,
          threadId: created.id,
        }),
      );
    },
    [handoffSettlements, navigate, onCloseHandoffDialog],
  );
  const requestHandoffThread = useCallback(
    (thread: Thread) => {
      const settled = handoffSettlements.begin();
      openHandoffDialog({ thread });
      return settled;
    },
    [handoffSettlements, openHandoffDialog],
  );

  const [deleteSettlements] = useState(createDialogSettlements);
  const [archiveSettlements] = useState(createDialogSettlements);
  const {
    onClose: onCloseDeleteDialog,
    onOpen: openDeleteDialog,
    onOpenChange: onDeleteDialogOpenChange,
  } = deleteDialog;
  const {
    onClose: onCloseArchiveDialog,
    onOpen: openArchiveDialog,
    onOpenChange: onArchiveDialogOpenChange,
  } = archiveDialog;
  const closeDeleteDialog = useCallback(() => {
    onCloseDeleteDialog();
    deleteSettlements.closed();
  }, [deleteSettlements, onCloseDeleteDialog]);
  const closeArchiveDialog = useCallback(() => {
    onCloseArchiveDialog();
    archiveSettlements.closed();
  }, [archiveSettlements, onCloseArchiveDialog]);
  const changeDeleteDialogOpen = useCallback(
    (open: boolean) => {
      onDeleteDialogOpenChange(open);
      if (!open) deleteSettlements.closed();
    },
    [deleteSettlements, onDeleteDialogOpenChange],
  );
  const changeArchiveDialogOpen = useCallback(
    (open: boolean) => {
      onArchiveDialogOpenChange(open);
      if (!open) archiveSettlements.closed();
    },
    [archiveSettlements, onArchiveDialogOpenChange],
  );

  useEffect(() => {
    return () => {
      threadActionContextAbortRef.current?.abort();
      threadActionContextAbortRef.current = null;
    };
  }, []);

  const syncNavigationAfterClose = useCallback(
    (result: ClosePanesForThreadsResult, navigateAway: () => void) => {
      if (result.removedAny && result.focusedRoute !== null) {
        if (result.focusedRoute.threadId !== viewedThreadIdRef.current) {
          navigate(getThreadRoutePath(result.focusedRoute), { replace: true });
        }
        return;
      }
      navigateAway();
    },
    [navigate],
  );

  const renameThreadAsync = useCallback(
    async (threadId: string, title: string) => {
      await inlineRenameMutateAsync({ id: threadId, title });
    },
    [inlineRenameMutateAsync],
  );

  const { start: startRename } = renameController;
  const requestRename = useCallback(
    (thread: Thread) => {
      void startRename({
        kind: "thread",
        id: thread.id,
        name: getThreadDisplayTitle(thread),
        label: "Thread name",
        onSave: (title) => renameThreadAsync(thread.id, title),
        ownerKey: "thread-actions",
        presentation: "dialog",
      });
    },
    [renameThreadAsync, startRename],
  );

  const claimThreadActionContextAbortController =
    useCallback((): AbortController => {
      threadActionContextAbortRef.current?.abort();
      const controller = new AbortController();
      threadActionContextAbortRef.current = controller;
      return controller;
    }, []);

  const claimSelectionPlan = useCallback(
    async (threads: readonly Thread[], action: ThreadCascadeAction) => {
      const controller = claimThreadActionContextAbortController();
      try {
        const plan = await planThreadSelection({
          threads,
          action,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return null;
        if (threadActionContextAbortRef.current === controller) {
          threadActionContextAbortRef.current = null;
        }
        return plan;
      } catch (error) {
        if (controller.signal.aborted) return null;
        showMutationErrorToast({
          error,
          fallbackMessage: "Failed to check thread state",
        });
        return null;
      }
    },
    [claimThreadActionContextAbortController],
  );

  const performDeleteThreads = useCallback(
    async (request: DeleteDialogRequest) => {
      type Receipt = Awaited<ReturnType<typeof deleteMutateAsync>> & {
        threadId: string;
      };
      const undoBatches = new Set<() => Promise<void>>();
      const undo = { requested: false };
      const readyReceipts: { list: Receipt[] } = { list: [] };
      const deleteDialog = { closed: false };
      const presentReady = () => {
        const scheduled = readyReceipts.list;
        readyReceipts.list = [];
        const count = scheduled.reduce(
          (total, { threadId }) =>
            total +
            1 +
            (request.cascadeThreadIdsByRootId.get(threadId)?.length ?? 0),
          0,
        );
        const deleteAfter = Math.min(
          ...scheduled.map((row) => row.deleteAfter),
        );
        const duration = deleteAfter - Date.now();
        if (duration <= 0) return;
        const affectedIds = scheduled.flatMap(({ threadId }) => [
          threadId,
          ...(request.cascadeThreadIdsByRootId.get(threadId) ?? []),
        ]);
        const viewedId = viewedThreadIdRef.current;
        const previousRoute = viewedRouteRef.current;
        const displacedRoot = scheduled.find(
          ({ threadId }) =>
            threadId === viewedId ||
            (viewedId !== undefined &&
              request.cascadeThreadIdsByRootId
                .get(threadId)
                ?.includes(viewedId)),
        );
        const closed = closePanesForThreads(affectedIds);
        const destination = displacedRoot
          ? closed.focusedRoute
            ? getThreadRoutePath(closed.focusedRoute)
            : getRootComposeRoutePath()
          : null;
        if (destination !== null) {
          viewedRouteRef.current = destination;
          navigate(destination, { replace: true });
        }
        const pendingCancel = { receipts: scheduled };
        const cancellation = { pending: false };
        const cancelBatch = async () => {
          if (cancellation.pending || Date.now() >= deleteAfter) return;
          cancellation.pending = true;
          const results = await Promise.allSettled(
            pendingCancel.receipts.map(async ({ threadId, requestId }) =>
              sdk.threads.cancelDeletion({ threadId, requestId }),
            ),
          );
          cancellation.pending = false;
          const restoredViewed = pendingCancel.receipts.some(
            (receipt, index) =>
              receipt === displacedRoot &&
              results[index]?.status === "fulfilled",
          );
          if (
            restoredViewed &&
            destination !== null &&
            viewedRouteRef.current === destination
          ) {
            viewedRouteRef.current = previousRoute;
            navigate(previousRoute);
          }
          pendingCancel.receipts = pendingCancel.receipts.filter(
            (_, index) => results[index]?.status === "rejected",
          );
          const failure = results.find(
            (result) => result.status === "rejected",
          );
          if (failure) {
            showMutationErrorToast({
              error: failure.reason,
              fallbackMessage:
                "Undo failed for part of the selection. Try Undo again.",
            });
            return;
          }
          window.clearTimeout(expiry);
          appToast.dismiss(toastId);
          undoBatches.delete(cancelBatch);
        };
        const singleRoot =
          scheduled.length === 1
            ? request.roots.find(({ id }) => id === scheduled[0]?.threadId)
            : undefined;
        const toastId = appToast.success(
          singleRoot
            ? "Deletion scheduled"
            : `Deletion scheduled for ${describeThreadCount(count)}`,
          {
            description: singleRoot ? (
              <ThreadToastDescription
                threadCount={count}
                onOpenThread={null}
                threadTitle={getThreadDisplayTitle(singleRoot)}
              />
            ) : (
              "You can undo this before deletion begins."
            ),
            countdownUntil: deleteAfter,
            duration: THREAD_UNDO_DURATION_MS,
            action: {
              label: "Undo",
              onClick: (event) => {
                event.preventDefault();
                undo.requested = true;
                for (const cancel of undoBatches) void cancel();
              },
            },
          },
        );
        undoBatches.add(cancelBatch);
        const expiry = window.setTimeout(() => {
          undoBatches.delete(cancelBatch);
          appToast.dismiss(toastId);
        }, duration);
        if (undo.requested) void cancelBatch();
      };
      await Promise.allSettled(
        request.roots.map(async (root) => {
          const receipt = await deleteMutateAsync({
            id: root.id,
            childThreadsConfirmed: true,
          });
          if (!deleteDialog.closed) {
            closeDeleteDialog();
            deleteDialog.closed = true;
          }
          readyReceipts.list.push({ threadId: root.id, ...receipt });
          if (readyReceipts.list.length === 1) queueMicrotask(presentReady);
        }),
      );
    },
    [closeDeleteDialog, closePanesForThreads, deleteMutateAsync, navigate],
  );

  const planAndRequestDeleteThreads = useCallback(
    async (threads: readonly Thread[]) => {
      if (threads.length === 0) return;
      const plan = await claimSelectionPlan(threads, "delete");
      if (plan === null) return;
      const settled = deleteSettlements.begin();
      openDeleteDialog({
        threads,
        roots: plan.roots,
        cascadeThreadIdsByRootId: plan.cascadeThreadIdsByRootId,
        ...(plan.childThreadCount > 0
          ? { childThreadCount: plan.childThreadCount }
          : {}),
      });
      await settled;
    },
    [claimSelectionPlan, deleteSettlements, openDeleteDialog],
  );

  const requestDeleteThreads = useCallback(
    (threads: readonly Thread[]) => void planAndRequestDeleteThreads(threads),
    [planAndRequestDeleteThreads],
  );

  const requestDelete = useCallback(
    (thread: Thread) => requestDeleteThreads([thread]),
    [requestDeleteThreads],
  );

  const confirmDelete = useCallback(
    (target: DeleteDialogRequest) =>
      void deleteSettlements.perform(() => performDeleteThreads(target)),
    [deleteSettlements, performDeleteThreads],
  );

  const unarchiveThreadAction = useCallback(
    (thread: Thread) => {
      unarchiveMutate({ id: thread.id });
    },
    [unarchiveMutate],
  );

  const { mutateAsync: archiveEnvironmentMutateAsync } = useMutation({
    meta: { lifecycleOperation: "archive_thread", showErrorToast: false },
    mutationFn: (environmentId: string) =>
      getPluginBoundSdk(
        sdk,
        "thread-list",
        queryClient,
      ).environments.archiveThreads({ environmentId }),
  });

  const presentArchivedThreads = useCallback(
    (
      archivedThreadIds: readonly string[],
      toastId: string,
      singleThread: Thread | null,
    ) => {
      const browserSdk = getPluginBoundSdk(sdk, "thread-list", queryClient);
      const displacedThreadId = viewedThreadIdRef.current;
      const displaced =
        displacedThreadId !== undefined &&
        archivedThreadIds.includes(displacedThreadId);
      const closeResult = closePanesForThreads([...archivedThreadIds]);
      syncNavigationAfterClose(closeResult, () => {
        const viewed = viewedThreadIdRef.current;
        if (viewed && archivedThreadIds.includes(viewed))
          navigate(getRootComposeRoutePath());
      });
      const destination = displaced
        ? closeResult.focusedRoute !== null
          ? getThreadRoutePath(closeResult.focusedRoute)
          : getRootComposeRoutePath()
        : null;
      const previousRoute = viewedRouteRef.current;
      if (destination !== null) viewedRouteRef.current = destination;
      appToast.success(
        singleThread !== null || archivedThreadIds.length === 1
          ? "Thread archived"
          : "Threads archived",
        {
          description: singleThread ? (
            <ThreadToastDescription
              threadCount={archivedThreadIds.length}
              threadTitle={getThreadDisplayTitle(singleThread)}
              onOpenThread={() => {
                navigate(
                  getThreadRoutePath({
                    projectId: singleThread.projectId,
                    threadId: singleThread.id,
                  }),
                );
                appToast.dismiss(toastId);
              }}
            />
          ) : (
            `Archived ${describeThreadCount(archivedThreadIds.length)}`
          ),
          cancel: {
            label: "Undo",
            onClick: () => {
              void restoreArchivedThreads(
                singleThread?.id ?? null,
                archivedThreadIds,
                (threadId) => browserSdk.threads.unarchive({ threadId }),
              ).then((restored) => {
                if (!restored) return;
                if (
                  destination !== null &&
                  viewedRouteRef.current === destination
                )
                  navigate(previousRoute);
              });
            },
          },
          countdown: true,
          duration: THREAD_UNDO_DURATION_MS,
          id: toastId,
        },
      );
    },
    [queryClient, closePanesForThreads, syncNavigationAfterClose, navigate],
  );

  const archiveEnvironmentThreads = useCallback(
    async (environmentId: string) => {
      try {
        const response = await archiveEnvironmentMutateAsync(environmentId);
        if (response.archivedThreadIds.length === 0) return;
        presentArchivedThreads(
          response.archivedThreadIds,
          `environment-archived-${environmentId}`,
          null,
        );
      } catch (error) {
        showMutationErrorToast({
          error,
          fallbackMessage: "Failed to archive environment threads",
        });
        throw error;
      }
    },
    [archiveEnvironmentMutateAsync, presentArchivedThreads],
  );

  const performArchiveThreads = useCallback(
    async ({ threads, roots }: ArchiveDialogRequest) => {
      const singleThread = threads.length === 1 ? (threads[0] ?? null) : null;
      const flight = singleThread
        ? startThreadArchiveFlight(
            singleThread.id,
            "archive",
            getThreadDisplayTitle(singleThread),
          )
        : null;
      const results = await Promise.allSettled(
        roots.map((root) =>
          archiveThreadAndChildrenMutateAsync({ id: root.id }),
        ),
      );
      closeArchiveDialog();
      const failure = results.find((result) => result.status === "rejected");
      if (failure !== undefined) {
        showMutationErrorToast({
          error: failure.reason,
          fallbackMessage: "Failed to archive some threads",
          lifecycleOperation: "archive_thread",
        });
      }
      const archivedThreadIds = [
        ...new Set(
          results.flatMap((result) =>
            result.status === "fulfilled" ? result.value.archivedThreadIds : [],
          ),
        ),
      ];
      if (archivedThreadIds.length === 0) {
        flight?.cancel();
        return;
      }
      await flight?.finished;
      presentArchivedThreads(
        archivedThreadIds,
        singleThread
          ? `thread-archived-${singleThread.id}`
          : `threads-archived-${roots.map((root) => root.id).join("-")}`,
        singleThread,
      );
    },
    [
      archiveThreadAndChildrenMutateAsync,
      closeArchiveDialog,
      presentArchivedThreads,
    ],
  );

  const planAndArchiveThreads = useCallback(
    async (threads: readonly Thread[]) => {
      const active = threads.filter((thread) => thread.archivedAt === null);
      if (active.length === 0) return;
      const plan = await claimSelectionPlan(active, "archive");
      if (plan === null) return;
      const request: ArchiveDialogRequest = {
        threads: active,
        roots: plan.roots,
        childThreadCount: plan.childThreadCount,
        stopsRunningWork:
          active.some(hasRunningWork) ||
          [...plan.cascadeThreadIdsByRootId.values()].some((threadIds) =>
            threadIds.some((threadId) => {
              const thread = lookupCachedThread(queryClient, threadId);
              return thread !== null && hasRunningWork(thread);
            }),
          ),
      };
      if (confirmThreadArchive && plan.childThreadCount > 0) {
        const settled = archiveSettlements.begin();
        openArchiveDialog(request);
        await settled;
      } else {
        await performArchiveThreads(request);
      }
    },
    [
      archiveSettlements,
      claimSelectionPlan,
      confirmThreadArchive,
      openArchiveDialog,
      performArchiveThreads,
      queryClient,
    ],
  );

  const requestArchiveThreads = useCallback(
    (threads: readonly Thread[]) => void planAndArchiveThreads(threads),
    [planAndArchiveThreads],
  );

  const requestArchive = useCallback(
    (thread: Thread) => requestArchiveThreads([thread]),
    [requestArchiveThreads],
  );

  const confirmArchive = useCallback(
    (target: ArchiveDialogRequest) =>
      void archiveSettlements.perform(() => performArchiveThreads(target)),
    [archiveSettlements, performArchiveThreads],
  );

  const resolveRequestedThreads = useCallback(
    async (
      threadIds: readonly string[],
      fallbackMessage: string,
    ): Promise<Thread[] | null> => {
      try {
        return await Promise.all(
          [...new Set(threadIds)].map((threadId) =>
            resolveThread(queryClient, threadId),
          ),
        );
      } catch (error) {
        showMutationErrorToast({ error, fallbackMessage });
        return null;
      }
    },
    [queryClient],
  );

  const latestRequestFlows = useRef({
    planAndArchiveThreads,
    planAndRequestDeleteThreads,
    requestHandoffThread,
    resolveRequestedThreads,
  });
  useLayoutEffect(() => {
    latestRequestFlows.current = {
      planAndArchiveThreads,
      planAndRequestDeleteThreads,
      requestHandoffThread,
      resolveRequestedThreads,
    };
  });
  const [threadRequests] = useState<ExperimentalThreadRequests>(() => ({
    requestArchive: async (threadIds) => {
      const flows = latestRequestFlows.current;
      const threads = await flows.resolveRequestedThreads(
        threadIds,
        threadIds.length === 1
          ? "Failed to archive thread."
          : "Failed to archive threads.",
      );
      if (threads !== null) await flows.planAndArchiveThreads(threads);
    },
    requestDelete: async (threadIds) => {
      const flows = latestRequestFlows.current;
      const threads = await flows.resolveRequestedThreads(
        threadIds,
        threadIds.length === 1
          ? "Failed to delete thread."
          : "Failed to delete threads.",
      );
      if (threads !== null) await flows.planAndRequestDeleteThreads(threads);
    },
    requestHandoff: async (threadId) => {
      const flows = latestRequestFlows.current;
      const threads = await flows.resolveRequestedThreads(
        [threadId],
        "Failed to continue in another agent.",
      );
      const [thread] = threads ?? [];
      if (thread !== undefined) await flows.requestHandoffThread(thread);
    },
  }));
  const store = useStore();
  useLayoutEffect(() => {
    store.set(threadRequestsAtom, threadRequests);
    return () => {
      if (store.get(threadRequestsAtom) === threadRequests) {
        store.set(threadRequestsAtom, null);
      }
    };
  }, [store, threadRequests]);

  const toggleRead = useCallback(
    (thread: Thread) => {
      if (getThreadReadToggleAction(thread) === "mark_unread") {
        markUnreadMutate(
          { threadId: thread.id },
          {
            onError: (error) => {
              showMutationErrorToast({
                error,
                fallbackMessage: "Failed to mark thread unread",
              });
            },
          },
        );
        return;
      }
      markReadMutate(
        { threadId: thread.id },
        {
          onError: (error) => {
            showMutationErrorToast({
              error,
              fallbackMessage: "Failed to mark thread read",
            });
          },
        },
      );
    },
    [markReadMutate, markUnreadMutate],
  );

  const togglePin = useCallback(
    (thread: Thread) => {
      if (thread.pinnedAt !== null) {
        unpinMutate({ id: thread.id });
        return;
      }
      pinMutate({ id: thread.id });
    },
    [pinMutate, unpinMutate],
  );

  const value = useMemo<ThreadActionsContextValue>(
    () => ({
      archiveEnvironmentThreads,
      renameThreadAsync,
      requestArchive,
      requestArchiveThreads,
      requestDelete,
      requestDeleteThreads,
      unarchiveThread: unarchiveThreadAction,
      togglePin,
      toggleRead,
    }),
    [
      archiveEnvironmentThreads,
      renameThreadAsync,
      requestArchive,
      requestArchiveThreads,
      requestDelete,
      requestDeleteThreads,
      togglePin,
      toggleRead,
      unarchiveThreadAction,
    ],
  );

  const requestRenameById = (threadId: string) => {
    resolveThread(queryClient, threadId).then(
      (thread) => window.setTimeout(() => requestRename(thread), 0),
      (error: unknown) =>
        showMutationErrorToast({
          error,
          fallbackMessage: "Failed to rename thread.",
        }),
    );
  };

  return (
    <ThreadActionsContext.Provider value={value}>
      <ThreadActionCollectors
        coreRegistrations={
          language === "ru" ? RUSSIAN_THREAD_ACTIONS : CORE_THREAD_ACTIONS
        }
        requestRename={requestRenameById}
      />
      <RenameControllerProvider controller={renameController}>
        {children}
      </RenameControllerProvider>
      <ThreadDeleteDialog
        target={deleteDialog.target}
        pending={deleteThread.isPending}
        onOpenChange={changeDeleteDialogOpen}
        onDelete={confirmDelete}
      />
      <ThreadHandoffDialog
        target={handoffDialog.target}
        onOpenChange={changeHandoffDialogOpen}
        onCreated={finishHandoff}
      />
      <ThreadArchiveDialog
        target={archiveDialog.target}
        pending={archiveThreadAndChildrenMutation.isPending}
        onOpenChange={changeArchiveDialogOpen}
        onArchive={confirmArchive}
      />
      <ThreadSnoozeDialog open={snoozePickerOpen} />
    </ThreadActionsContext.Provider>
  );
}
