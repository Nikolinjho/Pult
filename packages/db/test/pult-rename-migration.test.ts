import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PERSONAL_PROJECT_ID } from "@pult/domain";
import {
  LEGACY_BUILTIN_PLUGIN_PREFIX,
  LEGACY_EXTENSION_KIND_PREFIX,
  LEGACY_GUIDE_PLUGIN_ID,
  LEGACY_OFFICIAL_MARKETPLACE_NAME,
} from "@pult/config/legacy-names";
import {
  createConnection,
  createThread,
  migrate,
  noopNotifier,
  type DbConnection,
} from "../src/index.js";

const migrationTag = "0166_rename_legacy_kinds_and_plugin_ids";
const legacyGuideId = LEGACY_GUIDE_PLUGIN_ID;
const legacyMarketplace = LEGACY_OFFICIAL_MARKETPLACE_NAME;
const legacyPlugin = `${LEGACY_BUILTIN_PLUGIN_PREFIX}sample-tool`;
const legacyOtherPlugin = `${LEGACY_BUILTIN_PLUGIN_PREFIX}other-tool`;
const currentPlugin = "pult--sample-tool";
const currentOtherPlugin = "pult--other-tool";
const legacyKind = `${LEGACY_EXTENSION_KIND_PREFIX}sample-commands`;

interface Journal {
  entries: { tag: string; when: number }[];
}

function migrationWhen(): number {
  const journal = JSON.parse(
    readFileSync(
      new URL("../drizzle/meta/_journal.json", import.meta.url),
      "utf8",
    ),
  ) as Journal;
  const entry = journal.entries.find(
    (candidate) => candidate.tag === migrationTag,
  );
  if (entry === undefined)
    throw new Error(`${migrationTag} is not in the journal`);
  return entry.when;
}

function migrationStatements(): string[] {
  return readFileSync(
    new URL(`../drizzle/${migrationTag}.sql`, import.meta.url),
    "utf8",
  ).split("--> statement-breakpoint");
}

function rewind(db: DbConnection): void {
  db.$client
    .prepare("DELETE FROM __drizzle_migrations WHERE created_at >= ?")
    .run(migrationWhen());
}

function insertPlugin(db: DbConnection, id: string, extra = ""): void {
  db.$client
    .prepare(
      `INSERT INTO plugins (id, source, version, root_dir, installed_at, updated_at${extra === "" ? "" : ", source_builtin_name"})
       VALUES (?, 'builtin', '1.0.0', '/tmp/plugin', 1, 1${extra === "" ? "" : ", ?"})`,
    )
    .run(...(extra === "" ? [id] : [id, extra]));
}

function insertKv(db: DbConnection, pluginId: string, value: string): void {
  db.$client
    .prepare(
      "INSERT INTO plugin_kv (plugin_id, key, value, updated_at) VALUES (?, 'k', ?, 1)",
    )
    .run(pluginId, value);
}

function insertEvent(
  db: DbConnection,
  threadId: string,
  sequence: number,
  type: string,
  data: unknown,
): void {
  db.$client
    .prepare(
      `INSERT INTO events (id, thread_id, scope_kind, sequence, type, data, created_at)
       VALUES (?, ?, 'thread', ?, ?, ?, 1)`,
    )
    .run(`evt_${sequence}`, threadId, sequence, type, JSON.stringify(data));
}

function rows<T>(db: DbConnection, sql: string): T[] {
  return db.$client.prepare<[], T>(sql).all();
}

function seedLegacy(db: DbConnection): { threadId: string } {
  const thread = createThread(db, noopNotifier, {
    projectId: PERSONAL_PROJECT_ID,
    providerId: "test-provider",
    status: "idle",
  });
  db.$client
    .prepare("UPDATE threads SET origin_plugin_id = ? WHERE id = ?")
    .run(legacyPlugin, thread.id);
  insertPlugin(db, legacyPlugin);
  insertPlugin(db, legacyGuideId, legacyGuideId);
  insertPlugin(db, "third-party");
  insertKv(db, legacyPlugin, "kv-legacy");
  insertKv(db, "third-party", "kv-third");
  db.$client
    .prepare(
      "INSERT INTO plugin_settings (plugin_id, key, value, updated_at) VALUES (?, 's', '1', 1)",
    )
    .run(legacyOtherPlugin);
  db.$client
    .prepare(
      "INSERT INTO thread_plugin_metadata (thread_id, plugin_id, metadata_json) VALUES (?, ?, '{}')",
    )
    .run(thread.id, legacyPlugin);
  db.$client
    .prepare(
      `INSERT INTO plugin_marketplaces (name, manifest_url, manifest_json, created_at, updated_at)
       VALUES (?, 'https://example.test/m.json', '{}', 1, 1)`,
    )
    .run(legacyMarketplace);
  db.$client
    .prepare(
      `UPDATE plugins SET catalog_marketplace_name = ?, provenance = 'catalog' WHERE id = 'third-party'`,
    )
    .run(legacyMarketplace);
  db.$client
    .prepare(
      `INSERT INTO ui_preferences (key, value_json, revision, updated_at)
       VALUES ('sidebar.footerOrder', ?, 1, 1)`,
    )
    .run(
      JSON.stringify([
        `plugin:${legacyPlugin}/open`,
        `plugin:${legacyGuideId}/intro`,
        "plugin:third-party/open",
      ]),
    );
  insertEvent(db, thread.id, 1, "thread/extensionState/updated", {
    kind: legacyKind,
    payload: { note: `${legacyKind} stays inside the payload` },
  });
  insertEvent(db, thread.id, 2, "thread/extensionState/updated", {
    kind: "pult/sample-commands",
    payload: {},
  });
  insertEvent(db, thread.id, 3, "thread/extensionState/updated", {
    kind: "acme/sample-commands",
    payload: {},
  });
  insertEvent(db, thread.id, 4, "system/error", {
    kind: legacyKind,
    message: "unrelated event",
  });
  return { threadId: thread.id };
}

function legacyDatabase(): { db: DbConnection; threadId: string } {
  const db = createConnection(":memory:");
  migrate(db);
  const { threadId } = seedLegacy(db);
  rewind(db);
  return { db, threadId };
}

function snapshot(db: DbConnection): unknown {
  const tables = [
    "SELECT id, source_builtin_name, catalog_marketplace_name FROM plugins ORDER BY id",
    "SELECT plugin_id, key, value FROM plugin_kv ORDER BY plugin_id, key",
    "SELECT plugin_id, key FROM plugin_settings ORDER BY plugin_id",
    "SELECT thread_id, plugin_id FROM thread_plugin_metadata",
    "SELECT origin_plugin_id FROM threads WHERE origin_plugin_id IS NOT NULL",
    "SELECT name FROM plugin_marketplaces ORDER BY name",
    "SELECT key, value_json, revision, updated_at FROM ui_preferences ORDER BY key",
    "SELECT id, type, data FROM events ORDER BY sequence",
  ];
  return tables.map((sql) => rows(db, sql));
}

describe("миграция переименования Pult", () => {
  it("миграция переписывает kind и id плагинов", () => {
    const { db, threadId } = legacyDatabase();
    try {
      migrate(db);

      expect(
        rows<{ id: string; source_builtin_name: string | null }>(
          db,
          "SELECT id, source_builtin_name FROM plugins ORDER BY id",
        ),
      ).toEqual([
        { id: "pult--sample-tool", source_builtin_name: null },
        { id: "pult-guide", source_builtin_name: "pult-guide" },
        { id: "third-party", source_builtin_name: null },
      ]);
      expect(
        rows(
          db,
          "SELECT plugin_id AS pluginId FROM plugin_kv ORDER BY plugin_id",
        ),
      ).toEqual([{ pluginId: currentPlugin }, { pluginId: "third-party" }]);
      expect(
        rows(db, "SELECT plugin_id AS pluginId FROM plugin_settings"),
      ).toEqual([{ pluginId: currentOtherPlugin }]);
      expect(
        rows(db, "SELECT plugin_id AS pluginId FROM thread_plugin_metadata"),
      ).toEqual([{ pluginId: currentPlugin }]);
      expect(
        rows(
          db,
          `SELECT origin_plugin_id AS originPluginId FROM threads WHERE id = '${threadId}'`,
        ),
      ).toEqual([{ originPluginId: currentPlugin }]);
      expect(rows(db, "SELECT name FROM plugin_marketplaces")).toEqual([
        { name: "pult-official" },
      ]);
      expect(
        rows(
          db,
          "SELECT catalog_marketplace_name AS name FROM plugins WHERE id = 'third-party'",
        ),
      ).toEqual([{ name: "pult-official" }]);

      const preference = rows<{ value_json: string; revision: number }>(
        db,
        "SELECT value_json, revision FROM ui_preferences WHERE key = 'sidebar.footerOrder'",
      )[0];
      expect(JSON.parse(preference?.value_json ?? "null")).toEqual([
        "plugin:pult--sample-tool/open",
        "plugin:pult-guide/intro",
        "plugin:third-party/open",
      ]);
      expect(preference?.revision).toBe(2);

      const kinds = rows<{ data: string }>(
        db,
        "SELECT data FROM events WHERE type = 'thread/extensionState/updated' ORDER BY sequence",
      ).map((row) => JSON.parse(row.data));
      expect(kinds).toEqual([
        {
          kind: "pult/sample-commands",
          payload: { note: `${legacyKind} stays inside the payload` },
        },
        { kind: "pult/sample-commands", payload: {} },
        { kind: "acme/sample-commands", payload: {} },
      ]);
      expect(
        JSON.parse(
          rows<{ data: string }>(
            db,
            "SELECT data FROM events WHERE type = 'system/error'",
          )[0]?.data ?? "null",
        ),
      ).toEqual({ kind: legacyKind, message: "unrelated event" });
    } finally {
      db.$client.close();
    }
  });

  it("повторный запуск миграции ничего не меняет", () => {
    const { db } = legacyDatabase();
    try {
      migrate(db);
      const first = snapshot(db);
      for (const statement of migrationStatements()) {
        expect(db.$client.prepare(statement).run().changes).toBe(0);
      }
      expect(snapshot(db)).toEqual(first);
    } finally {
      db.$client.close();
    }
  });

  it("при конфликте ключей оставляет строку pult и убирает старую", () => {
    const db = createConnection(":memory:");
    try {
      migrate(db);
      const thread = createThread(db, noopNotifier, {
        projectId: PERSONAL_PROJECT_ID,
        providerId: "test-provider",
        status: "idle",
      });
      insertPlugin(db, legacyPlugin);
      insertPlugin(db, currentPlugin);
      insertKv(db, legacyPlugin, "from-legacy");
      insertKv(db, currentPlugin, "from-current");
      db.$client
        .prepare(
          "INSERT INTO thread_plugin_metadata (thread_id, plugin_id, metadata_json) VALUES (?, ?, ?)",
        )
        .run(thread.id, legacyPlugin, '{"side":"legacy"}');
      db.$client
        .prepare(
          "INSERT INTO thread_plugin_metadata (thread_id, plugin_id, metadata_json) VALUES (?, ?, ?)",
        )
        .run(thread.id, currentPlugin, '{"side":"current"}');
      for (const name of [legacyMarketplace, "pult-official"]) {
        db.$client
          .prepare(
            `INSERT INTO plugin_marketplaces (name, manifest_url, manifest_json, created_at, updated_at)
             VALUES (?, 'https://example.test/m.json', ?, 1, 1)`,
          )
          .run(name, JSON.stringify({ side: name }));
      }
      rewind(db);

      migrate(db);

      expect(rows(db, "SELECT id FROM plugins ORDER BY id")).toEqual([
        { id: currentPlugin },
      ]);
      expect(
        rows(db, "SELECT plugin_id AS pluginId, value FROM plugin_kv"),
      ).toEqual([{ pluginId: currentPlugin, value: "from-current" }]);
      expect(
        rows(
          db,
          "SELECT plugin_id AS pluginId, metadata_json AS metadata FROM thread_plugin_metadata",
        ),
      ).toEqual([{ pluginId: currentPlugin, metadata: '{"side":"current"}' }]);
      expect(
        rows(
          db,
          "SELECT name, manifest_json AS manifest FROM plugin_marketplaces",
        ),
      ).toEqual([
        { name: "pult-official", manifest: '{"side":"pult-official"}' },
      ]);
    } finally {
      db.$client.close();
    }
  });

  it("не трогает bb-community и не меняет строки без старых имён", () => {
    const db = createConnection(":memory:");
    try {
      migrate(db);
      insertPlugin(db, "bb-community-tool");
      db.$client
        .prepare(
          `INSERT INTO plugin_marketplaces (name, manifest_url, manifest_json, created_at, updated_at)
           VALUES ('bb-community', 'https://example.test/c.json', '{}', 1, 1)`,
        )
        .run();
      rewind(db);

      migrate(db);

      expect(rows(db, "SELECT id FROM plugins")).toEqual([
        { id: "bb-community-tool" },
      ]);
      expect(rows(db, "SELECT name FROM plugin_marketplaces")).toEqual([
        { name: "bb-community" },
      ]);
    } finally {
      db.$client.close();
    }
  });
});
