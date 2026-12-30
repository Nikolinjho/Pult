import {
  and,
  asc,
  eq,
  getTableColumns,
  gt,
  gte,
  isNull,
  lte,
  ne,
} from "drizzle-orm";
import {
  turnFilesOutcomeSchema,
  type ThreadEvent,
  type ThreadEventType,
  type TurnFilesOutcome,
} from "@pult/domain";
import type {
  DbConnection,
  DbQueryConnection,
  DbTransaction,
} from "../connection.js";
import { environments, events, threadFileSteps } from "../schema.js";

export const THREAD_FILE_STEP_RETENTION_MS = 30 * 24 * 60 * 60_000;

export type ThreadFileStepRow = Omit<
  typeof threadFileSteps.$inferSelect,
  "outcome"
>;

export interface RecordThreadFileStepArgs {
  environmentId: string | null;
  event: Extract<
    ThreadEvent,
    { type: "turn/files/recorded" | "turn/files/restored" }
  >;
  sequence: number;
}

export function recordThreadFileStep(
  db: DbTransaction,
  args: RecordThreadFileStepArgs,
): void {
  const { event } = args;
  if (args.environmentId === null) return;
  const environment = db
    .select({ hostId: environments.hostId })
    .from(environments)
    .where(eq(environments.id, args.environmentId))
    .get();
  if (environment === undefined) return;
  db.insert(threadFileSteps)
    .values({
      threadId: event.threadId,
      hostId: environment.hostId,
      sequence: args.sequence,
      turnId: event.targetTurnId,
      cwd: event.cwd,
      beforeCommit: event.before,
      afterCommit: event.after,
      startedAt: event.startedAt,
      completedAt: event.completedAt,
      ...(event.type === "turn/files/recorded"
        ? { kind: "turn", changedFiles: event.changedFiles }
        : {
            kind: event.kind,
            changedFiles: event.restored.length,
            outcome: JSON.stringify({
              restored: event.restored,
              skipped: event.skipped,
            } satisfies TurnFilesOutcome),
          }),
    })
    .onConflictDoNothing()
    .run();
}

const { outcome: _outcome, ...stepColumns } = getTableColumns(threadFileSteps);

export function listThreadFileSteps(
  db: DbQueryConnection,
  args: { threadId: string },
): ThreadFileStepRow[] {
  return db
    .select(stepColumns)
    .from(threadFileSteps)
    .where(eq(threadFileSteps.threadId, args.threadId))
    .orderBy(asc(threadFileSteps.id))
    .all();
}

export function getThreadFileStepOutcome(
  db: DbQueryConnection,
  args: { id: number },
): TurnFilesOutcome | null {
  const row = db
    .select({ outcome: threadFileSteps.outcome })
    .from(threadFileSteps)
    .where(eq(threadFileSteps.id, args.id))
    .get();
  return row?.outcome
    ? turnFilesOutcomeSchema.parse(JSON.parse(row.outcome))
    : null;
}

export function listOverlappingThreadFileTurns(
  db: DbQueryConnection,
  args: {
    hostId: string;
    cwd: string;
    exceptThreadId: string;
    startedAt: number;
    completedAt: number;
  },
): ThreadFileStepRow[] {
  return db
    .select(stepColumns)
    .from(threadFileSteps)
    .where(
      and(
        eq(threadFileSteps.hostId, args.hostId),
        eq(threadFileSteps.cwd, args.cwd),
        gte(threadFileSteps.completedAt, args.startedAt),
        lte(threadFileSteps.startedAt, args.completedAt),
        eq(threadFileSteps.kind, "turn"),
        ne(threadFileSteps.threadId, args.exceptThreadId),
      ),
    )
    .orderBy(asc(threadFileSteps.id))
    .all();
}

export function getStoredThreadEventAtSequence(
  db: DbQueryConnection,
  args: { threadId: string; sequence: number },
): { data: string; turnId: string | null; type: ThreadEventType } | null {
  return (
    db
      .select({ data: events.data, turnId: events.turnId, type: events.type })
      .from(events)
      .where(
        and(
          eq(events.threadId, args.threadId),
          eq(events.sequence, args.sequence),
        ),
      )
      .get() ?? null
  );
}

export function listRootTurnsStarted(
  db: DbQueryConnection,
  args: { threadId: string; afterSequence?: number },
): { turnId: string; sequence: number }[] {
  return db
    .select({ turnId: events.turnId, sequence: events.sequence })
    .from(events)
    .where(
      and(
        eq(events.threadId, args.threadId),
        eq(events.type, "turn/started"),
        isNull(events.parentToolCallId),
        args.afterSequence === undefined
          ? undefined
          : gt(events.sequence, args.afterSequence),
      ),
    )
    .orderBy(asc(events.sequence))
    .all()
    .flatMap((row) =>
      row.turnId === null
        ? []
        : [{ turnId: row.turnId, sequence: row.sequence }],
    );
}

export function pruneThreadFileSteps(
  db: DbConnection,
  args: { completedBefore: number; limit: number },
): { deleted: number } {
  const result = db.$client
    .prepare<[number, number]>(
      `
        DELETE FROM thread_file_steps
        WHERE id IN (
          SELECT id
          FROM thread_file_steps INDEXED BY thread_file_steps_completed_idx
          WHERE completed_at < ?
          ORDER BY completed_at
          LIMIT ?
        )
      `,
    )
    .run(args.completedBefore, args.limit);
  return { deleted: result.changes };
}
