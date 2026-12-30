import { and, desc, eq, gte, isNull, min, sql, sum } from "drizzle-orm";
import {
  threadEventTokenUsageSchema,
  type ThreadEventTokenUsageBreakdown,
} from "@pult/domain";
import type {
  DbConnection,
  DbQueryConnection,
  DbTransaction,
} from "../connection.js";
import { projects, threads, turnTokenUsage } from "../schema.js";

export const TURN_TOKEN_USAGE_RETENTION_MS = 90 * 24 * 60 * 60_000;

const LONG_CACHE_WRITE_TTL_MS = 60 * 60_000;

export interface RecordTurnTokenUsageArgs {
  threadId: string;
  turnId: string;
  providerThreadId: string | null;
  data: string;
  now: number;
  resolveModel: () => string | null;
}

export interface PruneTurnTokenUsageArgs {
  createdBefore: number;
  limit: number;
}

export interface PruneTurnTokenUsageResult {
  deleted: number;
}

function parseTokenUsage(data: string) {
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return null;
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("tokenUsage" in payload)
  ) {
    return null;
  }
  return threadEventTokenUsageSchema.safeParse(payload.tokenUsage).data ?? null;
}

function splitTokens(last: ThreadEventTokenUsageBreakdown) {
  const cacheWriteTokens = last.cacheWriteInputTokens ?? 0;
  const cacheReadTokens =
    last.cacheReadInputTokens ??
    Math.max(0, last.cachedInputTokens - cacheWriteTokens);
  return {
    inputTokens: Math.max(
      0,
      last.totalTokens - last.outputTokens - cacheReadTokens - cacheWriteTokens,
    ),
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens: last.outputTokens,
  };
}

export function recordTurnTokenUsage(
  db: DbTransaction,
  args: RecordTurnTokenUsageArgs,
): void {
  const usage = parseTokenUsage(args.data);
  if (usage === null) return;
  const { last, total } = usage;
  if (last.inputTokens + last.outputTokens + last.cachedInputTokens <= 0) {
    return;
  }

  const providerThreadId = args.providerThreadId ?? "";
  const turnKey = and(
    eq(turnTokenUsage.threadId, args.threadId),
    eq(turnTokenUsage.turnId, args.turnId),
    eq(turnTokenUsage.providerThreadId, providerThreadId),
  );
  const recorded = db
    .select({ lastTotalTokens: turnTokenUsage.lastTotalTokens })
    .from(turnTokenUsage)
    .where(turnKey)
    .get();
  const tokens = splitTokens(last);
  const longWrite =
    (usage.promptCacheTtlMs ?? 0) >= LONG_CACHE_WRITE_TTL_MS
      ? tokens.cacheWriteTokens
      : 0;
  const shortWrite = tokens.cacheWriteTokens - longWrite;

  if (recorded !== undefined) {
    if (total.totalTokens <= recorded.lastTotalTokens) return;
    db.update(turnTokenUsage)
      .set({
        inputTokens: sql`${turnTokenUsage.inputTokens} + ${tokens.inputTokens}`,
        cacheReadTokens: sql`${turnTokenUsage.cacheReadTokens} + ${tokens.cacheReadTokens}`,
        cacheWriteShortTokens: sql`${turnTokenUsage.cacheWriteShortTokens} + ${shortWrite}`,
        cacheWriteLongTokens: sql`${turnTokenUsage.cacheWriteLongTokens} + ${longWrite}`,
        outputTokens: sql`${turnTokenUsage.outputTokens} + ${tokens.outputTokens}`,
        lastTotalTokens: total.totalTokens,
        updatedAt: args.now,
      })
      .where(turnKey)
      .run();
    return;
  }

  const previousTurn = db
    .select({ lastTotalTokens: turnTokenUsage.lastTotalTokens })
    .from(turnTokenUsage)
    .where(
      and(
        eq(turnTokenUsage.threadId, args.threadId),
        eq(turnTokenUsage.providerThreadId, providerThreadId),
      ),
    )
    .orderBy(desc(turnTokenUsage.updatedAt), desc(sql`rowid`))
    .limit(1)
    .get();
  if (
    previousTurn?.lastTotalTokens === total.totalTokens &&
    total.totalTokens !== last.totalTokens
  ) {
    return;
  }

  const thread = db
    .select({ projectId: threads.projectId, providerId: threads.providerId })
    .from(threads)
    .where(eq(threads.id, args.threadId))
    .get();
  if (thread === undefined) return;
  db.insert(turnTokenUsage)
    .values({
      threadId: args.threadId,
      turnId: args.turnId,
      providerThreadId,
      projectId: thread.projectId,
      providerId: thread.providerId,
      model: args.resolveModel(),
      inputTokens: tokens.inputTokens,
      cacheReadTokens: tokens.cacheReadTokens,
      cacheWriteShortTokens: shortWrite,
      cacheWriteLongTokens: longWrite,
      outputTokens: tokens.outputTokens,
      lastTotalTokens: total.totalTokens,
      createdAt: args.now,
      updatedAt: args.now,
    })
    .run();
}

export function pruneTurnTokenUsage(
  db: DbConnection,
  args: PruneTurnTokenUsageArgs,
): PruneTurnTokenUsageResult {
  const result = db.$client
    .prepare<[number, number]>(
      `
        DELETE FROM turn_token_usage
        WHERE rowid IN (
          SELECT rowid
          FROM turn_token_usage INDEXED BY turn_token_usage_created_idx
          WHERE created_at < ?
          ORDER BY created_at
          LIMIT ?
        )
      `,
    )
    .run(args.createdBefore, args.limit);
  return { deleted: result.changes };
}

export interface TurnTokenUsageSum {
  projectId: string;
  projectName: string | null;
  model: string | null;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteShortTokens: number;
  cacheWriteLongTokens: number;
  outputTokens: number;
}

export function sumTurnTokenUsage(
  db: DbQueryConnection,
  args: { createdFrom: number },
): TurnTokenUsageSum[] {
  return db
    .select({
      projectId: turnTokenUsage.projectId,
      projectName: projects.name,
      model: turnTokenUsage.model,
      inputTokens: sum(turnTokenUsage.inputTokens).mapWith(Number),
      cacheReadTokens: sum(turnTokenUsage.cacheReadTokens).mapWith(Number),
      cacheWriteShortTokens: sum(turnTokenUsage.cacheWriteShortTokens).mapWith(
        Number,
      ),
      cacheWriteLongTokens: sum(turnTokenUsage.cacheWriteLongTokens).mapWith(
        Number,
      ),
      outputTokens: sum(turnTokenUsage.outputTokens).mapWith(Number),
    })
    .from(turnTokenUsage)
    .leftJoin(
      projects,
      and(eq(projects.id, turnTokenUsage.projectId), isNull(projects.deletedAt)),
    )
    .where(gte(turnTokenUsage.createdAt, args.createdFrom))
    .groupBy(turnTokenUsage.projectId, turnTokenUsage.model)
    .all();
}

export function getTurnTokenUsageTrackedSince(
  db: DbQueryConnection,
): number | null {
  return (
    db
      .select({ trackedSince: min(turnTokenUsage.createdAt) })
      .from(turnTokenUsage)
      .get()?.trackedSince ?? null
  );
}
