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

function insertSetting(db: DbConnection, key: string, value: unknown): void {
  db.$client
    .prepare(
      "INSERT INTO app_settings_values (key, value, updated_at) VALUES (?, ?, 1)",
    )
    .run(key, JSON.stringify(value));
}

function insertQueuedMessage(
  db: DbConnection,
  args: {
    id: string;
    threadId: string;
    state: "queued" | "waiting";
    originPluginId: string | null;
    waitingOn: unknown;
    waitHolder: string | null;
  },
): void {
  db.$client
    .prepare(
      `INSERT INTO queued_thread_messages (id, thread_id, content, origin_plugin_id, model, reasoning_level, permission_mode, service_tier, state, waiting_on, wait_holder, sort_key, created_at, updated_at)
       VALUES (?, ?, 'hello', ?, 'model', 'medium', 'full', 'default', ?, ?, ?, ?, 1, 1)`,
    )
    .run(
      args.id,
      args.threadId,
      args.originPluginId,
      args.state,
      args.waitingOn === null ? null : JSON.stringify(args.waitingOn),
      args.waitHolder,
      args.id,
    );
}

function seedCarriers(db: DbConnection, threadId: string): void {
  db.$client
    .prepare(
      `INSERT INTO plugin_schedules (plugin_id, name, cron, next_run_at, updated_at)
       VALUES (?, 'nightly', '0 0 * * *', 1, 1)`,
    )
    .run(legacyPlugin);
  db.$client
    .prepare(
      `INSERT INTO plugin_artifacts (id, plugin_id, source_kind, path, validation_result, created_at, updated_at)
       VALUES ('art_sample', ?, 'builtin', '/tmp/artifact', '{}', 1, 1)`,
    )
    .run(legacyPlugin);
  db.$client
    .prepare(
      `INSERT INTO plugin_state_snapshots (id, plugin_id, to_artifact_id, snapshot_path, state_path, status, created_at, retained_until, updated_at)
       VALUES ('snap_guide', ?, 'art_sample', '/tmp/snapshot', '/tmp/state', 'ready', 1, 1, 1)`,
    )
    .run(legacyGuideId);
  db.$client
    .prepare(
      `INSERT INTO pending_interactions (id, thread_id, origin_kind, plugin_id, status, payload, created_at, updated_at)
       VALUES ('pi_sample', ?, 'plugin', ?, 'pending', '{}', 1, 1)`,
    )
    .run(threadId, legacyPlugin);
  db.$client
    .prepare(
      `INSERT INTO hosts (id, name, type, created_at, updated_at)
       VALUES ('host_sample', 'Sample host', 'local', 1, 1)`,
    )
    .run();
  db.$client
    .prepare(
      `INSERT INTO environments (id, project_id, host_id, path, environment_provider_id, environment_provider_plugin_id, created_at, updated_at)
       VALUES ('env_sample', ?, 'host_sample', '/tmp/env', 'sample-env', ?, 1, 1)`,
    )
    .run(PERSONAL_PROJECT_ID, legacyOtherPlugin);
  insertQueuedMessage(db, {
    id: "qm_origin",
    threadId,
    state: "queued",
    originPluginId: legacyPlugin,
    waitingOn: null,
    waitHolder: null,
  });
  insertQueuedMessage(db, {
    id: "qm_waiting",
    threadId,
    state: "waiting",
    originPluginId: null,
    waitingOn: { kind: "plugin", pluginId: legacyGuideId },
    waitHolder: `plugin:${legacyGuideId}`,
  });
  db.$client
    .prepare(
      "INSERT INTO ui_preference_defaults (key, value_json) VALUES ('sidebar.footerOrder', ?)",
    )
    .run(
      JSON.stringify([
        `plugin:${legacyPlugin}/open`,
        "plugin:third-party/open",
      ]),
    );
  db.$client
    .prepare(
      `INSERT INTO plugin_marketplace_icons (marketplace_name, entry_id, source_url, content_type, content_hash, bytes, updated_at)
       VALUES (?, 'sample-entry', 'https://example.test/icon.png', 'image/png', 'hash', x'00', 1)`,
    )
    .run(legacyMarketplace);
  insertSetting(db, "serverAccessOrigins", [
    {
      providerId: "relay",
      pluginId: legacyPlugin,
      origin: "https://a.example.test",
    },
    {
      providerId: "guide",
      pluginId: legacyGuideId,
      origin: "https://b.example.test",
    },
    {
      providerId: "other",
      pluginId: "third-party",
      origin: "https://c.example.test",
    },
  ]);
  insertSetting(db, "aiServiceSelections", {
    "thread-title": {
      mode: "service",
      pluginId: legacyPlugin,
      serviceId: "titles",
    },
    "commit-message": { mode: "automatic" },
    voice: { mode: "service", pluginId: legacyGuideId, serviceId: "voice" },
  });
  insertSetting(db, `pluginProviders:${legacyPlugin}`, [
    { id: "sample-provider", displayName: "Sample" },
  ]);
  insertSetting(db, `pluginProviders:${legacyGuideId}`, [
    { id: "guide-provider", displayName: "Guide" },
  ]);
  insertSetting(db, "pluginProviders:third-party", [
    { id: "third-provider", displayName: "Third" },
  ]);
  insertEvent(db, threadId, 5, "client/turn/requested", {
    originPluginId: legacyPlugin,
    note: `${legacyPlugin} stays inside other fields`,
  });
  insertEvent(db, threadId, 6, "client/turn/requested", {
    originPluginId: legacyGuideId,
  });
  insertEvent(db, threadId, 7, "client/turn/requested", {
    originPluginId: "third-party",
  });
  insertEvent(db, threadId, 8, "client/turn/requested", { input: [] });
  insertEvent(db, threadId, 9, "system/error", {
    originPluginId: legacyPlugin,
  });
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
  db.$client
    .prepare("UPDATE plugins SET source = ? WHERE id = ?")
    .run(`builtin:${legacyGuideId}`, legacyGuideId);
  seedCarriers(db, thread.id);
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
    "SELECT id, source FROM plugins ORDER BY id",
    "SELECT plugin_id, name FROM plugin_schedules ORDER BY plugin_id",
    "SELECT id, plugin_id FROM plugin_artifacts ORDER BY id",
    "SELECT id, plugin_id FROM plugin_state_snapshots ORDER BY id",
    "SELECT id, plugin_id FROM pending_interactions ORDER BY id",
    "SELECT id, environment_provider_plugin_id FROM environments ORDER BY id",
    "SELECT id, origin_plugin_id, waiting_on, wait_holder FROM queued_thread_messages ORDER BY id",
    "SELECT key, value_json FROM ui_preference_defaults ORDER BY key",
    "SELECT marketplace_name, entry_id FROM plugin_marketplace_icons ORDER BY marketplace_name",
    "SELECT key, value FROM app_settings_values ORDER BY key",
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
            "SELECT data FROM events WHERE sequence = 4",
          )[0]?.data ?? "null",
        ),
      ).toEqual({ kind: legacyKind, message: "unrelated event" });
    } finally {
      db.$client.close();
    }
  });

  it("переписывает id плагинов во всех остальных носителях", () => {
    const { db } = legacyDatabase();
    try {
      migrate(db);

      expect(
        rows(db, "SELECT id, source FROM plugins WHERE id = 'pult-guide'"),
      ).toEqual([{ id: "pult-guide", source: "builtin:pult-guide" }]);
      expect(
        rows(db, "SELECT plugin_id AS pluginId FROM plugin_schedules"),
      ).toEqual([{ pluginId: currentPlugin }]);
      expect(
        rows(db, "SELECT plugin_id AS pluginId FROM plugin_artifacts"),
      ).toEqual([{ pluginId: currentPlugin }]);
      expect(
        rows(db, "SELECT plugin_id AS pluginId FROM plugin_state_snapshots"),
      ).toEqual([{ pluginId: "pult-guide" }]);
      expect(
        rows(db, "SELECT plugin_id AS pluginId FROM pending_interactions"),
      ).toEqual([{ pluginId: currentPlugin }]);
      expect(
        rows(
          db,
          "SELECT environment_provider_plugin_id AS pluginId FROM environments",
        ),
      ).toEqual([{ pluginId: currentOtherPlugin }]);
      expect(
        rows(
          db,
          "SELECT id, origin_plugin_id AS originPluginId, waiting_on AS waitingOn, wait_holder AS waitHolder FROM queued_thread_messages ORDER BY id",
        ),
      ).toEqual([
        {
          id: "qm_origin",
          originPluginId: currentPlugin,
          waitingOn: null,
          waitHolder: null,
        },
        {
          id: "qm_waiting",
          originPluginId: null,
          waitingOn: JSON.stringify({ kind: "plugin", pluginId: "pult-guide" }),
          waitHolder: "plugin:pult-guide",
        },
      ]);
      expect(
        JSON.parse(
          rows<{ value_json: string }>(
            db,
            "SELECT value_json FROM ui_preference_defaults",
          )[0]?.value_json ?? "null",
        ),
      ).toEqual(["plugin:pult--sample-tool/open", "plugin:third-party/open"]);
      expect(
        rows(
          db,
          "SELECT marketplace_name AS name FROM plugin_marketplace_icons",
        ),
      ).toEqual([{ name: "pult-official" }]);

      const settings = new Map(
        rows<{ key: string; value: string }>(
          db,
          "SELECT key, value FROM app_settings_values",
        ).map((row) => [row.key, JSON.parse(row.value)]),
      );
      expect(settings.get("serverAccessOrigins")).toEqual([
        {
          providerId: "relay",
          pluginId: currentPlugin,
          origin: "https://a.example.test",
        },
        {
          providerId: "guide",
          pluginId: "pult-guide",
          origin: "https://b.example.test",
        },
        {
          providerId: "other",
          pluginId: "third-party",
          origin: "https://c.example.test",
        },
      ]);
      expect(settings.get("aiServiceSelections")).toEqual({
        "thread-title": {
          mode: "service",
          pluginId: currentPlugin,
          serviceId: "titles",
        },
        "commit-message": { mode: "automatic" },
        voice: { mode: "service", pluginId: "pult-guide", serviceId: "voice" },
      });
      expect(
        [...settings.keys()]
          .filter((key) => key.startsWith("pluginProviders:"))
          .sort(),
      ).toEqual([
        `pluginProviders:${currentPlugin}`,
        "pluginProviders:pult-guide",
        "pluginProviders:third-party",
      ]);
      expect(settings.get(`pluginProviders:${currentPlugin}`)).toEqual([
        { id: "sample-provider", displayName: "Sample" },
      ]);

      expect(
        rows<{ sequence: number; data: string }>(
          db,
          "SELECT sequence, data FROM events WHERE sequence >= 5 ORDER BY sequence",
        ).map((row) => JSON.parse(row.data)),
      ).toEqual([
        {
          originPluginId: currentPlugin,
          note: `${legacyPlugin} stays inside other fields`,
        },
        { originPluginId: "pult-guide" },
        { originPluginId: "third-party" },
        { input: [] },
        { originPluginId: legacyPlugin },
      ]);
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
      insertSetting(db, `pluginProviders:${legacyPlugin}`, [
        { id: "legacy-provider", displayName: "Legacy" },
      ]);
      insertSetting(db, `pluginProviders:${currentPlugin}`, [
        { id: "current-provider", displayName: "Current" },
      ]);
      rewind(db);

      migrate(db);

      expect(
        rows(
          db,
          "SELECT key, value FROM app_settings_values WHERE key LIKE 'pluginProviders:%'",
        ),
      ).toEqual([
        {
          key: `pluginProviders:${currentPlugin}`,
          value: JSON.stringify([
            { id: "current-provider", displayName: "Current" },
          ]),
        },
      ]);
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
