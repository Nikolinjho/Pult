import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { TurnFilesOutcome } from "@pult/domain";
import type { ThreadFileStepsResponse } from "@pult/server-contract";
import { useThreadFileSteps } from "@/hooks/queries/thread-file-steps-query";
import { refreshThreadFileSteps } from "@/hooks/cache-owners/mutation-cache-effects";
import { PultHttpError, sdk } from "@/lib/sdk";
import {
  RestoreFilesRow,
  type RestoreFilesFailure,
  type RestoreFilesMode,
  type RestoreFilesRowState,
} from "./rows/RestoreFilesRow.js";

type TurnFiles = ThreadFileStepsResponse["turns"][number];

type RestoreOperation =
  | { kind: "running"; mode: RestoreFilesMode; turnId: string }
  | {
      kind: "notice";
      mode: RestoreFilesMode;
      outcome: TurnFilesOutcome;
      turnId: string;
    }
  | {
      kind: "failed";
      failure: RestoreFilesFailure;
      mode: RestoreFilesMode;
      turnId: string;
    };

interface RestoreRequest {
  mode: RestoreFilesMode;
  toSequence: number;
  turnId: string;
}

interface ThreadRestoreFilesContextValue {
  close: () => void;
  disabled: boolean;
  operation: RestoreOperation | null;
  run: (request: RestoreRequest) => void;
  stop: () => void;
  turnsById: ReadonlyMap<string, TurnFiles>;
}

const ThreadRestoreFilesContext =
  createContext<ThreadRestoreFilesContextValue | null>(null);

const EMPTY_TURN_IDS: ReadonlySet<string> = new Set();

function readFailure(
  error: unknown,
  hasBackgroundWork: boolean,
): RestoreFilesFailure {
  if (!(error instanceof PultHttpError)) return "unknown";
  switch (error.code) {
    case "folder_busy":
      return hasBackgroundWork ? "background-work" : "folder-busy";
    case "not_git_repository":
      return "not-git";
    case "snapshot_unavailable":
      return "snapshot-unavailable";
    case "undo_unavailable":
      return "undo-unavailable";
    default:
      return "unknown";
  }
}

async function requestRestore({
  mode,
  readHasBackgroundWork,
  signal,
  threadId,
  toSequence,
  turnId,
}: RestoreRequest & {
  readHasBackgroundWork: () => boolean;
  signal: AbortSignal;
  threadId: string;
}): Promise<RestoreOperation | null> {
  try {
    const outcome = await sdk.threads.experimental_restoreFiles({
      mode,
      signal,
      threadId,
      toSequence,
    });
    return outcome.restored.length === 0 ||
      (mode === "undo" && outcome.skipped.length > 0)
      ? { kind: "notice", mode, outcome, turnId }
      : null;
  } catch (error) {
    return signal.aborted
      ? null
      : {
          kind: "failed",
          failure: readFailure(error, readHasBackgroundWork()),
          mode,
          turnId,
        };
  }
}

function isRowVisible(turn: TurnFiles): boolean {
  return (
    turn.state === "restored" ||
    (turn.state === "available" && turn.changedFiles > 0)
  );
}

export function ThreadRestoreFilesProvider({
  children,
  hasBackgroundWork,
  isThreadRunning,
  threadId,
}: {
  children: ReactNode;
  hasBackgroundWork: boolean;
  isThreadRunning: boolean;
  threadId: string;
}) {
  const queryClient = useQueryClient();
  const { data } = useThreadFileSteps(threadId);
  const [operation, setOperation] = useState<RestoreOperation | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const hasBackgroundWorkRef = useRef(hasBackgroundWork);
  useEffect(() => {
    hasBackgroundWorkRef.current = hasBackgroundWork;
  }, [hasBackgroundWork]);
  useEffect(
    () => () => {
      controllerRef.current = null;
      setOperation(null);
    },
    [threadId],
  );
  const run = useCallback(
    ({ mode, toSequence, turnId }: RestoreRequest) => {
      if (controllerRef.current !== null) return;
      const controller = new AbortController();
      controllerRef.current = controller;
      setOperation({ kind: "running", mode, turnId });
      void requestRestore({
        mode,
        readHasBackgroundWork: () => hasBackgroundWorkRef.current,
        signal: controller.signal,
        threadId,
        toSequence,
        turnId,
      }).then(async (next) => {
        await refreshThreadFileSteps({ queryClient, threadId });
        if (controllerRef.current !== controller) return;
        controllerRef.current = null;
        setOperation(next);
      });
    },
    [queryClient, threadId],
  );
  const stop = useCallback(() => controllerRef.current?.abort(), []);
  const close = useCallback(() => {
    if (controllerRef.current === null) setOperation(null);
  }, []);
  const turnsById = useMemo(
    () =>
      new Map(
        (data?.turns ?? [])
          .filter(isRowVisible)
          .map((turn) => [turn.turnId, turn]),
      ),
    [data],
  );
  const disabled = isThreadRunning || operation?.kind === "running";
  const value = useMemo(
    () => ({ close, disabled, operation, run, stop, turnsById }),
    [close, disabled, operation, run, stop, turnsById],
  );
  return (
    <ThreadRestoreFilesContext.Provider value={value}>
      {children}
    </ThreadRestoreFilesContext.Provider>
  );
}

export function useRestoreFilesTurnIds(): ReadonlySet<string> {
  const turnsById = useContext(ThreadRestoreFilesContext)?.turnsById;
  return useMemo(
    () =>
      turnsById === undefined ? EMPTY_TURN_IDS : new Set(turnsById.keys()),
    [turnsById],
  );
}

function resolveRowState(
  turn: TurnFiles,
  operation: RestoreOperation | null,
): RestoreFilesRowState {
  if (operation?.turnId === turn.turnId) {
    return operation.kind === "notice"
      ? {
          kind: "notice",
          mode: operation.mode,
          restoredFiles: operation.outcome.restored.length,
          skipped: operation.outcome.skipped,
        }
      : operation;
  }
  return turn.state === "restored"
    ? {
        kind: "restored",
        canUndo: turn.canUndo,
        restoredFiles: turn.restoredFiles,
        skipped: turn.skipped,
      }
    : { kind: "available", changedFiles: turn.changedFiles };
}

export function ThreadRestoreFilesRow({
  toSequence,
  turnId,
}: {
  toSequence: number;
  turnId: string;
}) {
  const context = useContext(ThreadRestoreFilesContext);
  const turn = context?.turnsById.get(turnId);
  if (context === null || turn === undefined) return null;
  const { close, disabled, operation, run, stop } = context;
  const start = (mode: RestoreFilesMode) => run({ mode, toSequence, turnId });
  return (
    <RestoreFilesRow
      disabled={disabled}
      onClose={close}
      onRestore={() => start("apply")}
      onRetry={() => {
        if (operation?.kind === "failed") start(operation.mode);
      }}
      onStop={stop}
      onUndo={() => start("undo")}
      state={resolveRowState(turn, operation)}
    />
  );
}
