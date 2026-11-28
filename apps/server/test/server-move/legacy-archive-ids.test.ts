import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  LEGACY_BUILTIN_PLUGIN_PREFIX,
  LEGACY_DB_FILE_NAMES,
  LEGACY_EXTENSION_KIND_PREFIX,
} from "@pult/config/legacy-names";
import {
  createConnection,
  createThread,
  migrate,
  noopNotifier,
} from "@pult/db";
import { PERSONAL_PROJECT_ID } from "@pult/domain";
import {
  extractServerArchive,
  installImportedServerFiles,
  writeServerArchive,
} from "@pult/server-archive";
import { makeTempDir } from "@pult/test-helpers";
import { describe, expect, it } from "vitest";
import { initDb } from "../../src/db.js";

const lastLegacyMigrationWhen = 1795218889901;

function writeLegacyDatabase(databasePath: string): void {
  const db = createConnection(databasePath);
  try {
    migrate(db);
    const thread = createThread(db, noopNotifier, {
      projectId: PERSONAL_PROJECT_ID,
      providerId: "test-provider",
      status: "idle",
    });
    db.$client
      .prepare(
        `INSERT INTO events (id, thread_id, scope_kind, sequence, type, data, created_at)
         VALUES ('evt_1', ?, 'thread', 1, 'thread/extensionState/updated', ?, 1)`,
      )
      .run(
        thread.id,
        JSON.stringify({
          kind: `${LEGACY_EXTENSION_KIND_PREFIX}sample-commands`,
          payload: {},
        }),
      );
    db.$client
      .prepare(
        `INSERT INTO plugins (id, source, version, root_dir, installed_at, updated_at)
         VALUES (?, 'builtin', '1.0.0', '/tmp/plugin', 1, 1)`,
      )
      .run(`${LEGACY_BUILTIN_PLUGIN_PREFIX}sample-tool`);
    db.$client
      .prepare(
        "INSERT INTO plugin_kv (plugin_id, key, value, updated_at) VALUES (?, 'k', 'v', 1)",
      )
      .run(`${LEGACY_BUILTIN_PLUGIN_PREFIX}sample-tool`);
    db.$client
      .prepare("DELETE FROM __drizzle_migrations WHERE created_at > ?")
      .run(lastLegacyMigrationWhen);
  } finally {
    db.$client.close();
  }
}

describe("импорт архива со старыми именами", () => {
  it("импорт старого архива переносит kind и id плагинов", async () => {
    const sourceDataDir = await makeTempDir();
    writeLegacyDatabase(path.join(sourceDataDir, LEGACY_DB_FILE_NAMES[0]));
    const workDir = await makeTempDir();
    const archivePath = path.join(workDir, "server.tar.gz");
    await writeServerArchive({
      outPath: archivePath,
      files: [
        {
          sourcePath: path.join(sourceDataDir, LEGACY_DB_FILE_NAMES[0]),
          archivePath: LEGACY_DB_FILE_NAMES[0],
        },
      ],
      manifest: {
        createdAt: 1,
        pultVersion: "0.43.1",
        protocolVersion: 209,
        migrationCount: 142,
        sourceDataDir,
        sourceServerHostId: "host-old",
        serverMoveExperiment: true,
      },
    });
    const stagingDir = path.join(workDir, "staging");
    const manifest = await extractServerArchive({
      archivePath,
      destinationDir: stagingDir,
    });
    const dataDir = await makeTempDir();
    await mkdir(dataDir, { recursive: true });
    await writeFile(path.join(dataDir, "host-id"), "host-target");
    await writeFile(path.join(dataDir, "auth.json"), "{}");

    await installImportedServerFiles({
      stagingDir,
      dataDir,
      manifest,
      localServerUrl: "http://127.0.0.1:39886",
    });
    const db = initDb(path.join(dataDir, "pult.db"));
    try {
      expect(
        db.$client
          .prepare("SELECT data FROM events WHERE id = 'evt_1'")
          .pluck()
          .get(),
      ).toBe(JSON.stringify({ kind: "pult/sample-commands", payload: {} }));
      expect(
        db.$client.prepare("SELECT id FROM plugins").pluck().all(),
      ).toEqual(["pult--sample-tool"]);
      expect(
        db.$client.prepare("SELECT plugin_id FROM plugin_kv").pluck().all(),
      ).toEqual(["pult--sample-tool"]);
    } finally {
      db.$client.close();
    }
  });
});
