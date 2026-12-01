import {
  events,
  getEnvironment,
  getThread,
  getStoredTurnStartedSequence,
} from "@pult/db";
import { and, desc, eq, isNull, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { ApiError } from "../../errors.js";
import type { LoggedPendingInteractionWorkSessionDeps } from "../../types.js";
import { deferAfterResponse } from "../lib/response-deferral.js";
import {
  getActiveTurnId,
  parseStoredTurnRequestEvent,
} from "./thread-events.js";
import { resolvePermissionEscalation } from "./thread-runtime-config.js";
import { knownThreadProjectFolders } from "./thread-project-context-state.js";
import { sendThreadMessage } from "./thread-send.js";
import {
  itemContextTexts,
  listThreadWorkspaceFolders,
} from "./thread-workspace-folders.js";
import type { ThreadEventItem } from "@pult/domain";

const pendingByDatabase = new WeakMap<
  object,
  Map<string, { dirty: boolean }>
>();

async function refreshThreadProjectContext(
  deps: LoggedPendingInteractionWorkSessionDeps,
  threadId: string,
): Promise<void> {
  const thread = getThread(deps.db, threadId);
  const turnId = getActiveTurnId(deps, threadId);
  if (
    thread === null ||
    thread.archivedAt !== null ||
    thread.deletedAt !== null ||
    thread.status !== "active" ||
    turnId === null ||
    thread.environmentId === null
  )
    return;
  const environment = getEnvironment(deps.db, thread.environmentId);
  if (
    environment === null ||
    environment.status !== "ready" ||
    environment.path === null
  )
    return;
  const known = knownThreadProjectFolders(deps.db, threadId);
  const folders = await listThreadWorkspaceFolders(deps, threadId);
  const added = folders.filter((folder) => !known.has(folder.path));
  if (added.length === 0 || getActiveTurnId(deps, threadId) !== turnId) return;
  const requestFields = {
    data: events.data,
    sequence: events.sequence,
    threadId: events.threadId,
  };
  const requestFilter = and(
    eq(events.threadId, threadId),
    eq(events.type, "client/turn/requested"),
    sql`COALESCE(json_extract(${events.data}, '$.systemMessageKind'), '') <> 'project-context-updated'`,
  );
  const accepted = alias(events, "project_context_accepted");
  const acceptedRequest = deps.db
    .select(requestFields)
    .from(accepted)
    .innerJoin(
      events,
      and(
        eq(events.threadId, accepted.threadId),
        sql`json_extract(${events.data}, '$.requestId') = json_extract(${accepted.data}, '$.clientRequestId')`,
      ),
    )
    .where(
      and(
        requestFilter,
        eq(accepted.threadId, threadId),
        isNull(accepted.parentToolCallId),
        eq(accepted.type, "turn/input/accepted"),
        isNull(accepted.itemKind),
      ),
    )
    .orderBy(desc(accepted.sequence))
    .limit(1)
    .get();
  const request =
    acceptedRequest ??
    deps.db
      .select(requestFields)
      .from(events)
      .where(
        and(
          requestFilter,
          lte(
            events.sequence,
            getStoredTurnStartedSequence(deps.db, { threadId, turnId }) ?? 0,
          ),
        ),
      )
      .orderBy(desc(events.sequence))
      .limit(1)
      .get();
  const permissionEscalation = resolvePermissionEscalation({
    initiator:
      request === undefined
        ? "system"
        : parseStoredTurnRequestEvent({
            ...request,
            type: "client/turn/requested",
          }).initiator,
  });
  try {
    await sendThreadMessage(deps, {
      thread,
      environment,
      trigger: "auto-dispatch",
      originPluginId: null,
      permissionEscalation,
      systemNotice: { kind: "project-context-updated", subject: null },
      beforeAppendInTransaction: ({ tx }) => {
        const current = getThread(tx, threadId);
        if (
          current?.status !== "active" ||
          current.environmentId !== environment.id ||
          getActiveTurnId({ db: tx }, threadId) !== turnId
        ) {
          throw new ApiError(
            409,
            "thread_not_active",
            "The turn ended before project context could be delivered",
          );
        }
      },
      payload: {
        mode: "steer",
        input: [
          {
            type: "text",
            mentions: [],
            text: [
              "[pult system]",
              "The current work identified additional project context:",
              ...added.map((folder) => `- ${folder.name}: ${folder.path}`),
              "Continue the current task using the project instructions included with this update. Apply each project's rules to its own files.",
            ].join("\n"),
          },
        ],
      },
    });
  } catch (error) {
    if (error instanceof ApiError && error.body.code === "thread_not_active")
      return;
    throw error;
  }
}

export function requestThreadProjectContextRefresh(
  deps: LoggedPendingInteractionWorkSessionDeps,
  threadId: string,
  item: ThreadEventItem,
): void {
  if (itemContextTexts(item).length === 0) return;
  let pending = pendingByDatabase.get(deps.db);
  if (pending === undefined) {
    pending = new Map();
    pendingByDatabase.set(deps.db, pending);
  }
  const existing = pending.get(threadId);
  if (existing !== undefined) {
    existing.dirty = true;
    return;
  }
  const state = { dirty: true };
  pending.set(threadId, state);
  const queue = pending;
  deferAfterResponse({
    config: deps.config,
    logger: deps.logger,
    name: "Project context refresh",
    context: { threadId },
    work: async () => {
      try {
        while (state.dirty) {
          state.dirty = false;
          await refreshThreadProjectContext(deps, threadId);
        }
      } finally {
        queue.delete(threadId);
      }
    },
  });
}
