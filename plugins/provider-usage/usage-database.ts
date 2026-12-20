import type { PultPluginApi } from "@pult/plugin-sdk";

export function openUsageDatabase(storage: PultPluginApi["storage"]) {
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
    `CREATE TABLE usage_samples (
      series TEXT NOT NULL,
      observed_at INTEGER NOT NULL,
      used_percent REAL NOT NULL,
      resets_at INTEGER,
      interrupted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (series, observed_at)
    )`,
    "CREATE INDEX usage_samples_by_time ON usage_samples(observed_at)",
  ]);
  return db;
}

export type UsageDatabase = ReturnType<typeof openUsageDatabase>;
