import { resolveDataDirDatabasePath } from "@pult/config/runtime";

export function assertServerDatabaseSelection(
  dataDir: string,
  databasePath: string,
): void {
  const canonicalPath = resolveDataDirDatabasePath({ dataDir });
  if (databasePath !== canonicalPath) {
    throw new Error("Pult must use pult.db in its data directory.");
  }
}
