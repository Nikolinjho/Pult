import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import fs from "node:fs/promises";
import { threadScope, type ThreadEvent } from "@pult/domain";
import {
  captureTurnFiles,
  listChangedTurnFiles,
  pruneTurnFiles,
  restoreTurnFiles,
  TurnFilesError,
  type RestoreTurnFilesResult,
  type TurnFilesStep,
} from "@pult/host-workspace";
import { ExpectedCommandDispatchError } from "./command-dispatch-support.js";
import { runtimeErrorLogFields } from "./error-utils.js";
import type { HostDaemonLogger } from "./logger.js";

const BEFORE_TURN_WAIT_MS = 3_000;
const SHUTDOWN_WAIT_MS = 3_000;
const DAY_MS = 24 * 60 * 60 * 1_000;
const RETENTION_MS = 30 * DAY_MS;

interface FolderState {
  prunedAt: number | null;
  recording: number;
  restore: Promise<unknown> | null;
  starting: number;
  tail: Promise<unknown>;
}

interface TurnSnapshot {
  before: string;
  folder: string;
  refName: string;
  overlapsUnknownTurn: boolean;
  requestId: string;
  startedAt: number;
  threadId: string;
}

interface ActiveTurn {
  folder: string;
  key: string;
  threadId: string;
}

interface RunTurnArgs {
  cwd: string;
  requestId: string;
  threadId: string;
}

interface RestoreArgs {
  apply: boolean;
  cwd: string;
  kind: "restore" | "undo";
  overlapping: readonly TurnFilesStep[];
  signal?: AbortSignal;
  steps: readonly TurnFilesStep[];
  threadId: string;
  turnId: string;
}

export interface TurnFilesRecorderOptions {
  beforeTurnWaitMs?: number;
  capture?: typeof captureTurnFiles;
  emit: (event: ThreadEvent) => void;
  isThreadLive: (threadId: string) => boolean;
  listBusyPaths: () => readonly string[];
  logger: Pick<HostDaemonLogger, "debug" | "warn">;
  now: () => number;
}

export interface TurnFilesRecorder {
  drain(): Promise<void>;
  onEvent(event: ThreadEvent, cwd: string | null): void;
  pruneExpired(): Promise<void>;
  restore(args: RestoreArgs): Promise<RestoreTurnFilesResult>;
  runTurn<T>(args: RunTurnArgs, work: () => Promise<T>): Promise<T>;
}

async function resolveFolder(cwd: string): Promise<string> {
  return fs.realpath(cwd).catch(() => cwd);
}

function resolveFolderNow(cwd: string): string {
  try {
    return realpathSync(cwd);
  } catch {
    return cwd;
  }
}

function snapshotRefName(threadId: string, requestId: string): string {
  const digest = createHash("sha256")
    .update(requestId)
    .digest("hex")
    .slice(0, 24);
  return `${threadId}/${digest}`;
}

async function settlesWithin(
  work: Promise<unknown>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function createTurnFilesRecorder(
  options: TurnFilesRecorderOptions,
): TurnFilesRecorder {
  const capture = options.capture ?? captureTurnFiles;
  const beforeTurnWaitMs = options.beforeTurnWaitMs ?? BEFORE_TURN_WAIT_MS;
  const folders = new Map<string, FolderState>();
  const pendingByThreadId = new Map<string, TurnSnapshot>();
  const turns = new Map<string, TurnSnapshot>();
  const activeTurns = new Map<string, ActiveTurn>();
  const turnKey = (threadId: string, turnId: string) =>
    `${threadId}\0${turnId}`;

  function stateOf(folder: string): FolderState {
    const known = folders.get(folder);
    if (known !== undefined) return known;
    const created: FolderState = {
      prunedAt: null,
      recording: 0,
      restore: null,
      starting: 0,
      tail: Promise.resolve(),
    };
    folders.set(folder, created);
    return created;
  }

  function markOverlappingTurns(folder: string, threadId: string): void {
    for (const turn of [...turns.values(), ...pendingByThreadId.values()]) {
      if (turn.folder === folder && turn.threadId !== threadId) {
        turn.overlapsUnknownTurn = true;
      }
    }
  }

  function overlapsUnknownActiveTurn(turn: TurnSnapshot): boolean {
    return [...activeTurns.values()].some(
      (active) =>
        active.folder === turn.folder &&
        active.threadId !== turn.threadId &&
        !turns.has(active.key) &&
        !pendingByThreadId.has(active.threadId) &&
        options.isThreadLive(active.threadId),
    );
  }

  function enqueue<T>(state: FolderState, work: () => Promise<T>): Promise<T> {
    const result = state.tail.then(work);
    state.tail = result.catch(() => undefined);
    return result;
  }

  async function captureBefore(
    state: FolderState,
    folder: string,
    args: RunTurnArgs,
  ): Promise<TurnSnapshot | null> {
    const abort = new AbortController();
    const startedAt = options.now();
    const refName = snapshotRefName(args.threadId, args.requestId);
    const work = enqueue(state, async () => {
      abort.signal.throwIfAborted();
      return capture({
        cwd: folder,
        refName: `${refName}-before`,
        signal: abort.signal,
      });
    });
    if (!(await settlesWithin(work, beforeTurnWaitMs))) {
      abort.abort();
      work.catch(() => undefined);
      options.logger.warn(
        { threadId: args.threadId, waitMs: beforeTurnWaitMs },
        "Started a turn without a file snapshot because it took too long",
      );
      return null;
    }
    const snapshot = await work;
    return snapshot === null
      ? null
      : {
          before: snapshot.commit,
          folder,
          overlapsUnknownTurn: false,
          refName,
          requestId: args.requestId,
          startedAt,
          threadId: args.threadId,
        };
  }

  async function pruneFolder(folder: string, state: FolderState) {
    const now = options.now();
    if (state.prunedAt !== null && now - state.prunedAt < DAY_MS) return;
    state.prunedAt = now;
    try {
      await pruneTurnFiles({ cwd: folder, olderThanMs: RETENTION_MS, now });
    } catch (error) {
      options.logger.debug(
        runtimeErrorLogFields(error),
        "Could not remove expired file snapshots",
      );
    }
  }

  async function recordTurn(
    threadId: string,
    turnId: string,
    turn: TurnSnapshot,
  ): Promise<void> {
    const snapshot = await capture({
      cwd: turn.folder,
      refName: `${turn.refName}-after`,
    });
    if (snapshot === null) return;
    const changedFiles = await listChangedTurnFiles({
      cwd: turn.folder,
      before: turn.before,
      after: snapshot.commit,
    });
    options.emit({
      type: "turn/files/recorded",
      threadId,
      scope: threadScope(),
      targetTurnId: turnId,
      cwd: turn.folder,
      before: turn.before,
      after: snapshot.commit,
      changedFiles: changedFiles.length,
      startedAt: turn.startedAt,
      completedAt: options.now(),
    });
  }

  async function assertFolderIdle(
    folder: string,
    state: FolderState,
  ): Promise<void> {
    const busyFolders = await Promise.all(
      options.listBusyPaths().map(resolveFolder),
    );
    if (
      state.starting > 0 ||
      state.recording > 0 ||
      busyFolders.includes(folder)
    ) {
      throw new ExpectedCommandDispatchError(
        "folder_busy",
        "An agent is working in this folder now",
      );
    }
  }

  return {
    async runTurn(args, work) {
      const folder = await resolveFolder(args.cwd);
      const state = stateOf(folder);
      while (state.restore !== null) await state.restore;
      state.starting += 1;
      pendingByThreadId.delete(args.threadId);
      try {
        try {
          const snapshot = await captureBefore(state, folder, args);
          if (snapshot !== null) pendingByThreadId.set(args.threadId, snapshot);
        } catch (error) {
          options.logger.warn(
            { threadId: args.threadId, ...runtimeErrorLogFields(error) },
            "Started a turn without a file snapshot",
          );
        }
        return await work();
      } catch (error) {
        if (
          pendingByThreadId.get(args.threadId)?.requestId === args.requestId
        ) {
          pendingByThreadId.delete(args.threadId);
        }
        throw error;
      } finally {
        state.starting -= 1;
      }
    },

    onEvent(event, cwd) {
      if (event.type === "turn/started") {
        if (
          cwd !== null &&
          event.parentToolCallId === undefined &&
          event.scope.kind === "turn"
        ) {
          const key = turnKey(event.threadId, event.scope.turnId);
          activeTurns.set(key, {
            folder: resolveFolderNow(cwd),
            key,
            threadId: event.threadId,
          });
        }
        return;
      }
      if (event.type === "turn/input/accepted") {
        const pending = pendingByThreadId.get(event.threadId);
        if (
          pending === undefined ||
          pending.requestId !== event.clientRequestId ||
          event.scope.kind !== "turn"
        ) {
          return;
        }
        pendingByThreadId.delete(event.threadId);
        turns.set(turnKey(event.threadId, event.scope.turnId), pending);
        return;
      }
      if (event.type !== "turn/completed" || event.scope.kind !== "turn") {
        return;
      }
      const { threadId } = event;
      const { turnId } = event.scope;
      const key = turnKey(threadId, turnId);
      const active = activeTurns.get(key);
      activeTurns.delete(key);
      const turn = turns.get(key);
      if (turn === undefined) {
        if (active !== undefined) markOverlappingTurns(active.folder, threadId);
        return;
      }
      turns.delete(key);
      if (turn.overlapsUnknownTurn || overlapsUnknownActiveTurn(turn)) {
        markOverlappingTurns(turn.folder, threadId);
        options.logger.debug(
          { threadId, turnId },
          "Skipped the files of a turn that overlapped a turn without a snapshot",
        );
        return;
      }
      const state = stateOf(turn.folder);
      state.recording += 1;
      void enqueue(state, async () => {
        try {
          await recordTurn(threadId, turnId, turn);
        } catch (error) {
          markOverlappingTurns(turn.folder, threadId);
          options.logger.warn(
            { threadId, turnId, ...runtimeErrorLogFields(error) },
            "Could not record the files of a turn",
          );
        } finally {
          state.recording -= 1;
        }
        await pruneFolder(turn.folder, state);
      });
    },

    async restore(args) {
      const folder = await resolveFolder(args.cwd);
      const state = stateOf(folder);
      const assertIdle = () => assertFolderIdle(folder, state);
      const result = enqueue(state, async () => {
        args.signal?.throwIfAborted();
        const startedAt = options.now();
        try {
          const outcome = await restoreTurnFiles({
            cwd: folder,
            refPrefix: `${args.threadId}/restore-${randomUUID()}`,
            steps: args.steps,
            overlapping: args.overlapping,
            apply: args.apply,
            assertIdle,
            signal: args.signal,
          });
          if (
            outcome.before !== null &&
            outcome.after !== null &&
            outcome.restored.length > 0
          ) {
            options.emit({
              type: "turn/files/restored",
              threadId: args.threadId,
              scope: threadScope(),
              targetTurnId: args.turnId,
              kind: args.kind,
              cwd: folder,
              before: outcome.before,
              after: outcome.after,
              restored: outcome.restored,
              skipped: outcome.skipped,
              startedAt,
              completedAt: options.now(),
            });
          }
          return outcome;
        } catch (error) {
          if (error instanceof TurnFilesError) {
            throw new ExpectedCommandDispatchError(error.code, error.message);
          }
          throw error;
        }
      });
      const settled = result.then(
        () => undefined,
        () => undefined,
      );
      state.restore = settled;
      void settled.then(() => {
        if (state.restore === settled) state.restore = null;
      });
      return result;
    },

    async pruneExpired() {
      for (const [folder, state] of folders) {
        await enqueue(state, () => pruneFolder(folder, state));
      }
    },

    async drain() {
      await settlesWithin(
        Promise.all([...folders.values()].map((state) => state.tail)),
        SHUTDOWN_WAIT_MS,
      );
    },
  };
}
