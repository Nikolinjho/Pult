import fs from "node:fs/promises";
import path from "node:path";
import {
  LEGACY_WORKSPACE_DIR,
  reportLegacyNameUsed,
  WORKSPACE_DIR_CANDIDATES,
} from "@pult/config/legacy-names";

export interface ResolvedWorkspaceEntry {
  absolutePath: string;
  relativePath: string;
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.lstat(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function resolveWorkspaceEntry(
  rootPath: string,
  ...segments: string[]
): Promise<ResolvedWorkspaceEntry> {
  for (const directory of WORKSPACE_DIR_CANDIDATES) {
    const absolutePath = path.join(rootPath, directory, ...segments);
    if (!(await pathExists(absolutePath))) continue;
    const relativePath = [directory, ...segments].join("/");
    if (directory === LEGACY_WORKSPACE_DIR) {
      reportLegacyNameUsed(`${LEGACY_WORKSPACE_DIR}/${segments[0] ?? ""}`);
    }
    return { absolutePath, relativePath };
  }
  const [current] = WORKSPACE_DIR_CANDIDATES;
  return {
    absolutePath: path.join(rootPath, current, ...segments),
    relativePath: [current, ...segments].join("/"),
  };
}
