import {
  INITIAL_EVENT_CHECK,
  getAutomation,
  getAutomationRun,
  getRunningAutomationRun,
  parseAutomationEventCheck,
  parseAutomationTrigger,
  statement,
  type AutomationRow,
  type AutomationRunRow,
  type Db,
} from "./data.js";
import { createAutomationRunId } from "./ids.js";
import type { AutomationEventCheck } from "./rpc-types.js";

const RUN_LIMIT_WINDOW_MS = 24 * 60 * 60_000;

export interface AutomationEvent {
  id: string;
  title: string;
  text: string;
}

export type EventCheckOutcome =
  | { kind: "changed" }
  | { kind: "failed"; error: string }
  | { kind: "remembered" }
  | { kind: "none" }
  | { kind: "limit" }
  | {
      kind: "start";
      automation: AutomationRow;
      run: AutomationRunRow;
      event: AutomationEvent;
    };

function saveEventCheck(
  db: Db,
  automationId: string,
  check: AutomationEventCheck,
): void {
  statement(db, `UPDATE automations SET event_check = ? WHERE id = ?`).run(
    JSON.stringify(check),
    automationId,
  );
}

export function claimAutomationEventCheck(
  db: Db,
  args: {
    automationId: string;
    expectedNextRunAt: number;
    newNextRunAt: number;
  },
): boolean {
  return db.transaction(() => {
    if (getRunningAutomationRun(db, args.automationId)) return false;
    return (
      statement(
        db,
        `UPDATE automations SET next_run_at = @newNextRunAt
         WHERE id = @automationId AND enabled = 1 AND trigger_type = 'event'
           AND next_run_at = @expectedNextRunAt`,
      ).run(args).changes === 1
    );
  })();
}

function storeEvents(
  db: Db,
  args: {
    automationId: string;
    events: readonly AutomationEvent[];
    state: "waiting" | "handled";
    now: number;
  },
): void {
  const insert = statement(
    db,
    `INSERT INTO automation_events (
       automation_id, event_id, title, text, state, first_seen_at
     ) VALUES (@automationId, @id, @title, @text, @state, @now)
     ON CONFLICT (automation_id, event_id) DO UPDATE SET
       title = excluded.title, text = excluded.text
     WHERE state = 'waiting'`,
  );
  for (const event of args.events) {
    insert.run({
      automationId: args.automationId,
      id: event.id,
      title: event.title,
      text: args.state === "waiting" ? event.text : "",
      state: args.state,
      now: args.now,
    });
  }
}

function countEventRunsSince(
  db: Db,
  automationId: string,
  since: number,
): number {
  const { count } = statement(
    db,
    `SELECT COUNT(*) AS count FROM automation_runs
     WHERE automation_id = ? AND started_at > ?
       AND event_id IS NOT NULL AND thread_id IS NOT NULL`,
  ).get(automationId, since) as { count: number };
  return count;
}

function startEventRun(
  db: Db,
  args: {
    automationId: string;
    manualRunId: string | null;
    event: AutomationEvent;
    now: number;
  },
): AutomationRunRow {
  statement(
    db,
    `UPDATE automation_events SET state = 'handled'
     WHERE automation_id = ? AND event_id = ?`,
  ).run(args.automationId, args.event.id);
  const runId = args.manualRunId ?? createAutomationRunId();
  if (args.manualRunId === null) {
    statement(
      db,
      `INSERT INTO automation_runs (
         id, automation_id, run_mode, status, trigger, scheduled_for, started_at
       ) VALUES (@runId, @automationId, 'agent', 'running', 'event', @now, @now)`,
    ).run({ runId, automationId: args.automationId, now: args.now });
    statement(
      db,
      `UPDATE automations SET
         last_run_at = @now,
         run_count = run_count + 1,
         last_run_status = 'running',
         updated_at = @now
       WHERE id = @automationId`,
    ).run({ automationId: args.automationId, now: args.now });
  }
  statement(
    db,
    `UPDATE automation_runs SET event_id = ?, event_title = ? WHERE id = ?`,
  ).run(args.event.id, args.event.title, runId);
  const run = getAutomationRun(db, runId);
  if (!run) throw new Error("failed to create automation run");
  return run;
}

export function finishEventCheck(
  db: Db,
  args: {
    automationId: string;
    triggerConfig: string;
    manualRunId: string | null;
    result: { events: readonly AutomationEvent[] } | { error: string };
    now: number;
  },
): EventCheckOutcome {
  const { automationId, manualRunId, now, result } = args;
  return db.transaction((): EventCheckOutcome => {
    const row = getAutomation(db, automationId);
    const check = parseAutomationEventCheck(row?.eventCheck ?? null);
    if (
      row === null ||
      check === null ||
      row.triggerConfig !== args.triggerConfig ||
      (manualRunId === null && !row.enabled)
    ) {
      return { kind: "changed" };
    }
    if ("error" in result) {
      saveEventCheck(db, automationId, {
        ...check,
        checkedAt: now,
        error: result.error,
      });
      return { kind: "failed", error: result.error };
    }
    if (check.error !== null && check.error === row.lastError) {
      statement(
        db,
        `UPDATE automations SET last_error = NULL WHERE id = ?`,
      ).run(automationId);
    }
    storeEvents(db, {
      automationId,
      events: result.events,
      state: check.ready ? "waiting" : "handled",
      now,
    });
    if (!check.ready) {
      saveEventCheck(db, automationId, {
        ...INITIAL_EVENT_CHECK,
        ready: true,
        checkedAt: now,
      });
      return { kind: "remembered" };
    }
    const trigger = parseAutomationTrigger(row.triggerConfig);
    if (trigger.triggerType !== "event") return { kind: "changed" };
    const event = statement(
      db,
      `SELECT event_id AS id, title, text FROM automation_events
       WHERE automation_id = ? AND state = 'waiting'
       ORDER BY first_seen_at, rowid LIMIT 1`,
    ).get(automationId) as AutomationEvent | undefined;
    const { count: waiting } = statement(
      db,
      `SELECT COUNT(*) AS count FROM automation_events
       WHERE automation_id = ? AND state = 'waiting'`,
    ).get(automationId) as { count: number };
    const limitReached =
      event !== undefined &&
      countEventRunsSince(db, automationId, now - RUN_LIMIT_WINDOW_MS) >=
        trigger.maxRunsPerDay;
    const running = getRunningAutomationRun(db, automationId);
    const blocked = running !== null && running.id !== manualRunId;
    const starts = event !== undefined && !limitReached && !blocked;
    saveEventCheck(db, automationId, {
      ready: true,
      checkedAt: now,
      error: null,
      waitingCount: starts ? waiting - 1 : waiting,
      limitReached,
    });
    if (!starts) return { kind: limitReached ? "limit" : "none" };
    const run = startEventRun(db, { automationId, manualRunId, event, now });
    return { kind: "start", automation: row, run, event };
  })();
}

export function releaseAutomationEvent(db: Db, runId: string): void {
  db.transaction(() => {
    const run = getAutomationRun(db, runId);
    if (!run || run.eventId === null || run.threadId !== null) return;
    const released = statement(
      db,
      `UPDATE automation_events SET state = 'waiting'
       WHERE automation_id = ? AND event_id = ? AND state = 'handled'`,
    ).run(run.automationId, run.eventId);
    const check = parseAutomationEventCheck(
      getAutomation(db, run.automationId)?.eventCheck ?? null,
    );
    if (released.changes === 0 || check === null) return;
    saveEventCheck(db, run.automationId, {
      ...check,
      waitingCount: check.waitingCount + 1,
    });
  })();
}
