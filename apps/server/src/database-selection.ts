import { existsSync } from "node:fs";
import { join } from "node:path";
import { LEGACY_DB_FILE_NAMES } from "@pult/config/legacy-names";
import { resolveDataDirDatabasePath } from "@pult/config/runtime";

export function assertServerDatabaseSelection(
  dataDir: string,
  databasePath: string,
): void {
  const canonicalPath = resolveDataDirDatabasePath({ dataDir });
  if (databasePath !== canonicalPath) {
    throw new Error("Pult must use pult.db in its data directory.");
  }
  if (!existsSync(canonicalPath) && existsSync(join(dataDir, LEGACY_DB_FILE_NAMES[0]))) {
    throw new Error(
      "Found bb.db without pult.db. Restore pult.db before starting Pult; refusing to create an empty database or run cleanup.",
    );
  }
}
