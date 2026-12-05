import type { PultPluginApi } from "@pult/plugin-sdk";

const FIVE_HOURS = 5 * 60 * 60_000;
const ONE_WEEK = 7 * 24 * 60 * 60_000;

interface NoticeRow {
  id: number;
  account: string;
  window: string;
  threshold: number;
  resets_at: number | null;
  first_seen: number;
  expires_at: number;
}

export function createLimitNoticeStore(storage: PultPluginApi["storage"]) {
  const db = storage.database();
  storage.migrate(db, [
    `CREATE TABLE limit_notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      account TEXT NOT NULL,
      window TEXT NOT NULL,
      threshold INTEGER NOT NULL,
      first_seen INTEGER NOT NULL,
      resets_at INTEGER,
      expires_at INTEGER NOT NULL,
      UNIQUE (provider, account, window)
    )`,
  ]);
  const prune = db.prepare("DELETE FROM limit_notices WHERE expires_at <= ?");
  const match = db.prepare<[string, string, string], NoticeRow>(
    "SELECT * FROM limit_notices WHERE provider = ? AND account = ? AND window = ?",
  );
  const candidates = db.prepare<
    [string, string, string, string, string],
    NoticeRow
  >(
    `SELECT * FROM limit_notices WHERE provider = ?
     AND (account = ? OR account = '' OR ? = '')
     AND (window = ? OR (threshold = 100 AND (window = '' OR ? = '')))
     LIMIT 2`,
  );
  const identify = db.prepare(
    `UPDATE limit_notices SET account = ?, window = ?,
     resets_at = ?, expires_at = ?
     WHERE id = ?`,
  );
  const insert = db.prepare(
    `INSERT INTO limit_notices
     (provider, account, window, threshold, first_seen, resets_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const forget = db.prepare("DELETE FROM limit_notices WHERE id = ?");
  return db.transaction(
    (input: {
      providerId: string;
      account: string | null;
      onlyAccount: boolean;
      windowLabel: string | null;
      resetsAt: number | null;
      threshold: number;
      usedPercent: number | null;
    }) => {
      const now = Date.now();
      if (input.resetsAt !== null && input.resetsAt <= now) return null;
      prune.run(now);
      let window =
        input.windowLabel
          ?.trim()
          .toLowerCase()
          .replace(/\s*[·–—]\s*/gu, " ")
          .replace(/\s+limit$/u, "") ?? "";
      let account = input.account ?? "";
      let previous = match.get(input.providerId, account, window);
      if (!previous && input.onlyAccount) {
        const possible = candidates.all(
          input.providerId,
          account,
          account,
          window,
          window,
        );
        if (
          possible.length === 1 &&
          (possible[0]!.window === window || input.threshold === 100)
        ) {
          previous = possible[0];
        }
      }
      account ||= previous?.account ?? "";
      window ||= previous?.window ?? "";
      const duration = window.startsWith("weekly") ? ONE_WEEK : FIVE_HOURS;
      if (
        previous &&
        previous.resets_at !== null &&
        input.resetsAt !== null &&
        input.resetsAt - previous.resets_at > 60_000 &&
        input.resetsAt - duration >= previous.first_seen &&
        input.threshold < previous.threshold
      ) {
        forget.run(previous.id);
        previous = undefined;
      }
      const firstSeen = previous?.first_seen ?? now;
      const resetsAt = previous?.resets_at ?? input.resetsAt;
      const expiresAt = resetsAt ?? firstSeen + duration;
      if (previous && input.threshold <= previous.threshold) {
        if (
          input.threshold === 0 &&
          input.usedPercent !== null &&
          input.usedPercent < 10 &&
          resetsAt === null
        ) {
          forget.run(previous.id);
          return null;
        }
        if (
          previous.account !== account ||
          previous.window !== window ||
          previous.expires_at !== expiresAt ||
          previous.resets_at !== resetsAt
        ) {
          identify.run(account, window, resetsAt, expiresAt, previous.id);
        }
        return { id: previous.id, publish: false };
      }
      if (input.threshold === 0) return null;
      if (previous) forget.run(previous.id);
      const row = insert.run(
        input.providerId,
        account,
        window,
        input.threshold,
        firstSeen,
        resetsAt,
        expiresAt,
      );
      return { id: Number(row.lastInsertRowid), publish: true };
    },
  );
}
