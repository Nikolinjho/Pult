import { existsSync } from "node:fs";
import { join } from "node:path";
import { resolveDataDirDatabasePath } from "@bb/config/runtime";

export function assertServerDatabaseSelection(
  dataDir: string,
  databasePath: string,
): void {
  const canonicalPath = resolveDataDirDatabasePath({ dataDir });
  if (databasePath !== canonicalPath) {
    throw new Error("Pult must use pult.db in its data directory.");
  }
  if (!existsSync(canonicalPath) && existsSync(join(dataDir, "bb.db"))) {
    throw new Error(
      "Found bb.db without pult.db. Restore pult.db before starting Pult; refusing to create an empty database or run cleanup.",
    );
  }
}
