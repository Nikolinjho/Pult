import {
  getStoredThreadEventAtSequence,
  getThreadFileStepOutcome,
  hasStoredTurnCompleted,
  listOverlappingThreadFileTurns,
  listRootTurnsStarted,
  listStoredTurnInputAcceptedRowsByClientRequestIds,
  listThreadFileSteps,
  type DbConnection,
  type ThreadFileStepRow,
} from "@pult/db";
import { clientTurnRequestIdSchema, type Thread } from "@pult/domain";
import type {
  RestoreThreadFilesRequest,
  RestoreThreadFilesResponse,
  ThreadFileStepsResponse,
} from "@pult/server-contract";
import { ApiError } from "../../errors.js";
import type { WorkSessionDeps } from "../../types.js";
import { callHostOnlineRpcForWork } from "../hosts/online-rpc.js";

const RESTORE_TIMEOUT_MS = 120_000;
const CONFLICT_CODES = new Set([
  "folder_busy",
  "not_git_repository",
  "snapshot_unavailable",
]);

type TurnFilesState = ThreadFileStepsResponse["turns"][number]["state"];

interface TurnState {
  restore: ThreadFileStepRow | null;
  state: Exclude<TurnFilesState, "unavailable">;
}

const restoreTails = new WeakMap<DbConnection, Map<string, Promise<unknown>>>();

async function runThreadRestoreExclusive<T>(
  db: DbConnection,
  threadId: string,
  work: () => Promise<T>,
): Promise<T> {
  const tails = restoreTails.get(db) ?? new Map<string, Promise<unknown>>();
  restoreTails.set(db, tails);
  const previous = tails.get(threadId) ?? Promise.resolve();
  const result = previous.then(work);
  const tail = result.catch(() => undefined);
  tails.set(threadId, tail);
  try {
    return await result;
  } finally {
    if (tails.get(threadId) === tail) tails.delete(threadId);
  }
}

function snapshotUnavailable(): ApiError {
  return new ApiError(
    409,
    "snapshot_unavailable",
    "Pult has no file snapshot for this turn or for a later turn in the thread",
  );
}

function listFinishedRootTurns(
  db: DbConnection,
  args: { recorded: ReadonlyMap<string, unknown>; threadId: string },
): { isWorking: boolean; turnIds: string[] } {
  const turnIds = listRootTurnsStarted(db, { threadId: args.threadId }).map(
    (turn) => turn.turnId,
  );
  const last = turnIds.at(-1);
  const isWorking =
    last !== undefined &&
    !args.recorded.has(last) &&
    !hasStoredTurnCompleted(db, { threadId: args.threadId, turnId: last });
  return { isWorking, turnIds: isWorking ? turnIds.slice(0, -1) : turnIds };
}

function resolveTurnId(
  db: DbConnection,
  args: { threadId: string; sequence: number },
): string {
  const event = getStoredThreadEventAtSequence(db, args);
  if (event?.turnId) return event.turnId;
  if (event?.type === "client/turn/requested") {
    const payload: unknown = JSON.parse(event.data);
    const requestId = clientTurnRequestIdSchema.safeParse(
      typeof payload === "object" && payload !== null && "requestId" in payload
        ? payload.requestId
        : null,
    );
    const accepted = requestId.success
      ? listStoredTurnInputAcceptedRowsByClientRequestIds(db, {
          threadId: args.threadId,
          clientRequestIds: [requestId.data],
          afterSequence: args.sequence,
        })[0]
      : undefined;
    if (accepted?.turnId) return accepted.turnId;
  }
  throw new ApiError(
    400,
    "invalid_request",
    `No turn at sequence ${args.sequence} in this thread`,
  );
}

function findUndoableRestore(
  db: DbConnection,
  threadId: string,
  steps: readonly ThreadFileStepRow[],
): ThreadFileStepRow | null {
  const last = steps.at(-1);
  if (last?.kind !== "restore") return null;
  const newerTurns = listRootTurnsStarted(db, {
    threadId,
    afterSequence: last.sequence,
  });
  return newerTurns.length === 0 ? last : null;
}

function resolveTurnStates(
  steps: readonly ThreadFileStepRow[],
): Map<string, TurnState> {
  let states = new Map<string, TurnState>();
  let beforeRestore: Map<string, TurnState> | null = null;
  for (const step of steps) {
    if (step.kind === "turn") {
      states.set(step.turnId, { restore: null, state: "available" });
    } else if (step.kind === "undo") {
      states = beforeRestore ?? states;
      beforeRestore = null;
    } else {
      beforeRestore = states;
      let reached = false;
      states = new Map(
        [...states].map(([turnId, state]) => {
          if (turnId === step.turnId) {
            reached = true;
            return [turnId, { restore: step, state: "restored" }];
          }
          return [
            turnId,
            reached ? { restore: null, state: "covered" } : state,
          ];
        }),
      );
    }
  }
  return states;
}

export function readThreadFileSteps(
  db: DbConnection,
  threadId: string,
): ThreadFileStepsResponse {
  const steps = listThreadFileSteps(db, { threadId });
  if (steps.length === 0) return { turns: [] };
  const states = resolveTurnStates(steps);
  const changedFiles = new Map(
    steps
      .filter((step) => step.kind === "turn")
      .map((step) => [step.turnId, step.changedFiles]),
  );
  const undoable = findUndoableRestore(db, threadId, steps);
  const turns: ThreadFileStepsResponse["turns"] = [];
  let everyLaterTurnRecorded = true;
  const { turnIds } = listFinishedRootTurns(db, {
    recorded: changedFiles,
    threadId,
  });
  for (const turnId of turnIds.reverse()) {
    const turn = states.get(turnId);
    if (turn === undefined) {
      everyLaterTurnRecorded = false;
      continue;
    }
    const outcome =
      turn.restore === null
        ? null
        : getThreadFileStepOutcome(db, { id: turn.restore.id });
    turns.push({
      turnId,
      changedFiles: changedFiles.get(turnId) ?? 0,
      state:
        turn.state === "available" && !everyLaterTurnRecorded
          ? "unavailable"
          : turn.state,
      restoredFiles: outcome?.restored.length ?? 0,
      skipped: outcome?.skipped ?? [],
      canUndo: undoable !== null && undoable.id === turn.restore?.id,
    });
  }
  return { turns: turns.reverse() };
}

function selectRestoreSteps(
  db: DbConnection,
  args: { steps: readonly ThreadFileStepRow[]; turnId: string },
) {
  const { steps, turnId } = args;
  const targetIndex = steps.findIndex(
    (step) => step.kind === "turn" && step.turnId === turnId,
  );
  const target = steps[targetIndex];
  const recorded = new Map(
    steps
      .filter((step) => step.kind === "turn")
      .map((step) => [step.turnId, step]),
  );
  if (target === undefined) throw snapshotUnavailable();
  const { isWorking, turnIds } = listFinishedRootTurns(db, {
    recorded,
    threadId: target.threadId,
  });
  if (isWorking) {
    throw new ApiError(409, "folder_busy", "This thread is still working");
  }
  const rootIndex = turnIds.indexOf(turnId);
  if (
    rootIndex === -1 ||
    turnIds.slice(rootIndex).some((root) => !recorded.has(root))
  ) {
    throw snapshotUnavailable();
  }
  const range = steps
    .slice(targetIndex)
    .filter((step) => step.hostId === target.hostId && step.cwd === target.cwd);
  const turns = range.filter((step) => step.kind === "turn");
  const overlapping = listOverlappingThreadFileTurns(db, {
    hostId: target.hostId,
    cwd: target.cwd,
    exceptThreadId: target.threadId,
    startedAt: Math.min(...turns.map((step) => step.startedAt)),
    completedAt: Math.max(...turns.map((step) => step.completedAt)),
  }).filter((other) =>
    turns.some(
      (step) =>
        other.startedAt <= step.completedAt &&
        other.completedAt >= step.startedAt,
    ),
  );
  return { overlapping, range, target };
}

function toHostStep(step: ThreadFileStepRow) {
  return { before: step.beforeCommit, after: step.afterCommit };
}

export function restoreThreadFiles(
  deps: WorkSessionDeps,
  args: {
    request: RestoreThreadFilesRequest;
    signal: AbortSignal;
    thread: Thread;
  },
): Promise<RestoreThreadFilesResponse> {
  const { db } = deps;
  const { mode, toSequence } = args.request;
  const threadId = args.thread.id;
  return runThreadRestoreExclusive(db, threadId, async () => {
    args.signal.throwIfAborted();
    const turnId = resolveTurnId(db, { threadId, sequence: toSequence });
    const steps = listThreadFileSteps(db, { threadId });
    const undoable = findUndoableRestore(db, threadId, steps);
    const last = steps.at(-1);
    if (
      last !== undefined &&
      last.turnId === turnId &&
      ((mode === "undo" && last.kind === "undo") ||
        (mode === "apply" && undoable !== null))
    ) {
      const outcome = getThreadFileStepOutcome(db, { id: last.id });
      if (outcome !== null) return { ...outcome, canUndo: undoable !== null };
    }

    if (mode === "undo" && undoable?.turnId !== turnId) {
      throw new ApiError(
        409,
        "undo_unavailable",
        "The last restore in this thread cannot be undone",
      );
    }
    const selected =
      mode === "undo" && undoable !== null
        ? { overlapping: [], range: [undoable], target: undoable }
        : selectRestoreSteps(db, { steps, turnId });
    const { target } = selected;
    let result;
    try {
      result = await callHostOnlineRpcForWork(deps, {
        hostId: target.hostId,
        signal: args.signal,
        timeoutMs: RESTORE_TIMEOUT_MS,
        command: {
          type: "workspace.files.restore",
          threadId,
          turnId,
          kind: mode === "undo" ? "undo" : "restore",
          cwd: target.cwd,
          steps: selected.range.map(toHostStep),
          overlapping: selected.overlapping.map(toHostStep),
          apply: mode !== "preview",
        },
      });
    } catch (error) {
      if (error instanceof ApiError && CONFLICT_CODES.has(error.body.code)) {
        throw new ApiError(409, error.body.code, error.body.message);
      }
      throw error;
    }
    return {
      restored: result.restored,
      skipped: result.skipped,
      canUndo:
        findUndoableRestore(db, threadId, listThreadFileSteps(db, { threadId }))
          ?.turnId === turnId,
    };
  });
}
