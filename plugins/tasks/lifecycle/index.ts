import {
  experimental_PultHttpError,
  type PultPluginApi,
  type PluginThreadSettledEvent,
} from "@pult/plugin-sdk";
import {
  invalidateComments,
  invalidateThreads,
  type TasksApiStore,
} from "../api";
import type { TaskThread, TaskThreadLiveStatus } from "../db";
import { createSystemComment } from "../delegate";
import { errorMessage } from "../shared/errors";

const TERMINAL_LIVE_STATUSES = new Set<TaskThreadLiveStatus>(["completed"]);

type SdkThread = Awaited<ReturnType<PultPluginApi["sdk"]["threads"]["get"]>>;

function liveStatusFromThread(thread: SdkThread): TaskThreadLiveStatus {
  if (thread.status === "error") return "failed";
  if (thread.deletedAt !== null) return "completed";

  switch (thread.status) {
    case "pending":
    case "starting":
      return "starting";
    case "active":
    case "stopping":
      return "working";
    case "idle":
      return "idle";
  }
}

async function liveStatusFromSettled(
  pult: PultPluginApi,
  store: TasksApiStore,
  event: PluginThreadSettledEvent,
): Promise<TaskThreadLiveStatus | null> {
  switch (event.outcome) {
    case "completed":
      return "idle";
    case "failed":
      return "failed";
    case "cancelled":
      return liveStatusAfterCancelledMessage(pult, store, event.thread);
    case "archived":
      return "idle";
    case "deleted":
      return "completed";
  }
}

async function liveStatusAfterCancelledMessage(
  pult: PultPluginApi,
  store: TasksApiStore,
  thread: SdkThread,
): Promise<TaskThreadLiveStatus | null> {
  if (thread.status !== "pending") return liveStatusFromThread(thread);
  if (store.tasks.listTaskThreadsByThreadId(thread.id).length === 0) {
    return null;
  }
  try {
    const queued = await pult.sdk.threads.queuedMessages.list({
      threadId: thread.id,
    });
    return queued.length === 0 ? "idle" : null;
  } catch (error) {
    pult.log.warn(
      `Could not list queued messages of task thread ${thread.id}: ${errorMessage(
        error,
      )}`,
    );
    return null;
  }
}

function trackedThreads(store: TasksApiStore): TaskThread[] {
  const tracked: TaskThread[] = [];
  for (const task of store.tasks.listTasks()) {
    for (const thread of store.tasks.listTaskThreads(task.id)) {
      tracked.push(thread);
    }
  }
  return tracked;
}

function statusCommentBody(
  thread: TaskThread,
  liveStatus: Extract<TaskThreadLiveStatus, "completed" | "failed">,
): string {
  const outcome =
    liveStatus === "completed" ? "completed — final message posted" : "failed";
  return `Thread "${thread.title}" ${outcome} · ${thread.threadId}`;
}

function transitionThread(
  pult: PultPluginApi,
  store: TasksApiStore,
  thread: TaskThread,
  liveStatus: TaskThreadLiveStatus,
): void {
  if (
    thread.liveStatus === liveStatus ||
    TERMINAL_LIVE_STATUSES.has(thread.liveStatus)
  ) {
    return;
  }

  store.transaction(() => {
    store.tasks.updateTaskThreadStatus(thread.id, liveStatus);
    if (liveStatus === "completed" || liveStatus === "failed") {
      createSystemComment(store.tasks, {
        taskId: thread.taskId,
        presetName: thread.presetName,
        threadId: thread.threadId,
        body: statusCommentBody(thread, liveStatus),
      });
    }
  });

  invalidateThreads(pult, thread.taskId);
  invalidateComments(pult, thread.taskId);
}

function transitionTrackedThread(
  pult: PultPluginApi,
  store: TasksApiStore,
  threadId: string,
  liveStatus: TaskThreadLiveStatus,
): void {
  for (const thread of store.tasks.listTaskThreadsByThreadId(threadId)) {
    transitionThread(pult, store, thread, liveStatus);
  }
}

async function reconcileTrackedThread(
  pult: PultPluginApi,
  store: TasksApiStore,
  trackedThread: TaskThread,
): Promise<void> {
  try {
    const thread = await pult.sdk.threads.get({
      threadId: trackedThread.threadId,
    });
    transitionThread(pult, store, trackedThread, liveStatusFromThread(thread));
  } catch (error) {
    if (
      error instanceof experimental_PultHttpError &&
      error.code === "thread_not_found"
    ) {
      transitionThread(pult, store, trackedThread, "completed");
      return;
    }
    pult.log.warn(
      `Could not reconcile task thread ${trackedThread.threadId}: ${errorMessage(
        error,
      )}`,
    );
  }
}

async function reconcileTrackedThreads(
  pult: PultPluginApi,
  store: TasksApiStore,
): Promise<void> {
  const nonTerminalThreads = trackedThreads(store).filter(
    (thread) => !TERMINAL_LIVE_STATUSES.has(thread.liveStatus),
  );

  for (const trackedThread of nonTerminalThreads) {
    await reconcileTrackedThread(pult, store, trackedThread);
  }
}

export async function registerLifecycle(
  pult: PultPluginApi,
  store: TasksApiStore,
): Promise<void> {
  pult.events.on("thread.created", ({ thread }) => {
    transitionTrackedThread(pult, store, thread.id, liveStatusFromThread(thread));
  });
  pult.events.on("thread.active", ({ thread }) => {
    transitionTrackedThread(pult, store, thread.id, "working");
  });
  pult.events.on("experimental_thread.settled", async (event) => {
    const liveStatus = await liveStatusFromSettled(pult, store, event);
    if (liveStatus === null) return;
    transitionTrackedThread(pult, store, event.thread.id, liveStatus);
  });

  await reconcileTrackedThreads(pult, store);
}
