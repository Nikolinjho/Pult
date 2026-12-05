import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createConnection, migrate, type DbConnection } from "../src/index.js";

const migrationTag = "0169_drop_stale_legacy_plugin_rows";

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
}

function insertKv(db: DbConnection, pluginId: string): void {
  db.$client
    .prepare(
      "INSERT INTO plugin_kv (plugin_id, key, value, updated_at) VALUES (?, 'k', 'v', 1)",
    )
    .run(pluginId);
}

function ids(db: DbConnection, sql: string): string[] {
  return db.$client
    .prepare<[], { id: string }>(sql)
    .all()
    .map((row) => row.id);
}

describe(migrationTag, () => {
  it("удаляет устаревшие строки плагинов с префиксом pult-- и не трогает текущие", () => {
    const db = createConnection(":memory:");
    try {
      migrate(db);
      db.$client
        .prepare("DELETE FROM __drizzle_migrations WHERE created_at >= ?")
        .run(migrationWhen());
      for (const id of ["pult--sample-tool", "pult-guide", "pult--sample-tool"]) {
        insertPlugin(db, id);
        insertKv(db, id);
      }

      migrate(db);

      expect(ids(db, "SELECT id FROM plugins ORDER BY id")).toEqual([
        "pult--sample-tool",
      ]);
      expect(
        ids(db, "SELECT plugin_id AS id FROM plugin_kv ORDER BY plugin_id"),
      ).toEqual(["pult--sample-tool"]);
      expect(
        ids(db, "SELECT name AS id FROM plugin_marketplaces ORDER BY name"),
      ).not.toContain("bb-official");
    } finally {
      db.$client.close();
    }
  });
});
