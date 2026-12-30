import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createConnection, migrate, type DbConnection } from "../src/index.js";
import {
  dropThreadFileStepsTable,
  dropTurnTokenUsageTable,
} from "./helpers/rewind.js";

const migrationTag = "0172_drop_stale_legacy_plugin_rows";
const stalePrefix = "bb--";
const staleGuide = "bb-guide";
const staleMarketplace = "bb-official";

function migrationWhen(): number {
  const journal = JSON.parse(
    readFileSync(
      new URL("../drizzle/meta/_journal.json", import.meta.url),
      "utf8",
    ),
  ) as { entries: { tag: string; when: number }[] };
  const entry = journal.entries.find(
    (candidate) => candidate.tag === migrationTag,
  );
  if (entry === undefined)
    throw new Error(`${migrationTag} is not in the journal`);
  return entry.when;
}

function insertPlugin(db: DbConnection, id: string): void {
  db.$client
    .prepare(
      `INSERT INTO plugins (id, source, version, root_dir, installed_at, updated_at)
       VALUES (?, 'builtin:sample-tool', '1.0.0', '/tmp/plugin', 1, 1)`,
    )
    .run(id);
  db.$client
    .prepare(
      "INSERT INTO plugin_kv (plugin_id, key, value, updated_at) VALUES (?, 'k', 'v', 1)",
    )
    .run(id);
}

function insertMarketplace(db: DbConnection, name: string): void {
  db.$client
    .prepare(
      "INSERT OR IGNORE INTO plugin_marketplaces (name, source_kind, manifest_url, manifest_json, created_at, updated_at) VALUES (?, 'path', '/tmp/catalog', '{}', 1, 1)",
    )
    .run(name);
}

function column(db: DbConnection, sql: string): string[] {
  return db.$client
    .prepare<[], { value: string }>(sql)
    .all()
    .map((row) => row.value);
}

describe(migrationTag, () => {
  it("удаляет устаревшие строки плагинов со старым префиксом и старый каталог, не трогая текущие", () => {
    const db = createConnection(":memory:");
    try {
      migrate(db);
      db.$client
        .prepare("DELETE FROM __drizzle_migrations WHERE created_at >= ?")
        .run(migrationWhen());
      dropTurnTokenUsageTable(db);
      dropThreadFileStepsTable(db);
      for (const id of [
        `${stalePrefix}sample-tool`,
        staleGuide,
        "pult--sample-tool",
      ]) {
        insertPlugin(db, id);
      }
      insertMarketplace(db, staleMarketplace);
      insertMarketplace(db, "pult-official");

      migrate(db);

      expect(column(db, "SELECT id AS value FROM plugins ORDER BY id")).toEqual(
        ["pult--sample-tool"],
      );
      expect(
        column(
          db,
          "SELECT plugin_id AS value FROM plugin_kv ORDER BY plugin_id",
        ),
      ).toEqual(["pult--sample-tool"]);
      const marketplaces = column(
        db,
        "SELECT name AS value FROM plugin_marketplaces ORDER BY name",
      );
      expect(marketplaces).toContain("pult-official");
      expect(marketplaces).not.toContain(staleMarketplace);
    } finally {
      db.$client.close();
    }
  });
});
