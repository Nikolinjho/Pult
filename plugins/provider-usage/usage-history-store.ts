import { createHash } from "node:crypto";
import type { UsageDatabase } from "./usage-database.js";
import type { ProviderUsage, UsageSample } from "./usage-schema.js";
import type { UsageMeasurement } from "./usage-source-contract.js";

const MAX_AGE = 14 * 24 * 60 * 60_000;
const MAX_INTERVAL = 30 * 60_000;
const MAX_POINTS = 512;
const MAX_TOTAL = 32_768;

export function usageHistoryId(
  resourceKey: string,
  measurement: UsageMeasurement,
  window: Extract<
    UsageMeasurement["usage"],
    { status: "ok" }
  >["windows"][number],
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        resourceKey,
        measurement.accountKey ?? null,
        measurement.accountKey ? null : measurement.usage.accountEmail,
        window.kind,
        window.id,
        window.model,
      ]),
    )
    .digest("hex");
}

type Row = Pick<UsageSample, "observedAt" | "usedPercent" | "resetsAt"> & {
  interrupted: number;
};

export function createUsageHistoryStore(db: UsageDatabase) {
  const prune = db.prepare("DELETE FROM usage_samples WHERE observed_at < ?");
  const trim = db.prepare(
    `DELETE FROM usage_samples WHERE rowid IN (
       SELECT rowid FROM usage_samples WHERE series = ?
       ORDER BY observed_at DESC LIMIT -1 OFFSET ?
     )`,
  );
  const trimGlobal = db.prepare(
    `DELETE FROM usage_samples WHERE rowid IN (
       SELECT rowid FROM usage_samples ORDER BY observed_at, rowid
       LIMIT max(0, (SELECT count(*) FROM usage_samples) - ?)
     )`,
  );
  const save = db.prepare(
    `INSERT OR IGNORE INTO usage_samples (series, observed_at, used_percent, resets_at)
     VALUES (?, ?, ?, ?)`,
  );
  const interrupt = db.prepare(
    "UPDATE usage_samples SET interrupted = 1 WHERE series = ? AND observed_at = ?",
  );
  const read = db.prepare<[string, number], Row>(
    `SELECT observed_at AS observedAt, used_percent AS usedPercent,
            resets_at AS resetsAt, interrupted
     FROM usage_samples WHERE series = ? AND observed_at >= ? ORDER BY observed_at`,
  );
  prune.run(Date.now() - MAX_AGE);

  const record = db.transaction(
    (previous: ProviderUsage | undefined, usage: ProviderUsage | null) => {
      const now = Date.now();
      const since = now - MAX_AGE;
      prune.run(since);
      const windows =
        usage?.status === "ok" && usage.observedAt !== null
          ? usage.windows
          : [];
      if (previous?.status === "ok" && previous.observedAt !== null) {
        for (const window of previous.windows) {
          if (!windows.some((next) => next.historyId === window.historyId)) {
            interrupt.run(window.historyId, previous.observedAt);
          }
        }
      }
      if (
        usage?.status !== "ok" ||
        usage.observedAt === null ||
        usage.observedAt < since ||
        usage.observedAt > now
      )
        return;
      let added = false;
      for (const window of windows) {
        const reset = Date.parse(window.resetsAt ?? "");
        const result = save.run(
          window.historyId,
          usage.observedAt,
          window.usedPercent,
          Number.isFinite(reset) && reset >= 0 ? reset : null,
        );
        if (!result.changes) continue;
        added = true;
        trim.run(window.historyId, MAX_POINTS);
      }
      if (added) trimGlobal.run(MAX_TOTAL);
    },
  );

  function samples(historyId: string): UsageSample[] {
    const rows = read.all(historyId, Date.now() - MAX_AGE);
    return rows.map(({ observedAt, usedPercent, resetsAt }, index) => {
      const previous = rows[index - 1];
      return {
        observedAt,
        usedPercent,
        resetsAt,
        gapBefore:
          !!previous &&
          (previous.interrupted === 1 ||
            observedAt - previous.observedAt > MAX_INTERVAL),
        resetBefore:
          !!previous &&
          previous.resetsAt !== null &&
          previous.resetsAt > previous.observedAt &&
          previous.resetsAt <= observedAt,
      };
    });
  }
  return { record, samples };
}
