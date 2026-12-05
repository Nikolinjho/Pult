import path from "node:path";

const WORKSPACE_DIR = ".pult";

export interface ResolvedWorkspaceEntry {
  absolutePath: string;
  relativePath: string;
}

export async function resolveWorkspaceEntry(
  rootPath: string,
  ...segments: string[]
): Promise<ResolvedWorkspaceEntry> {
  return {
    absolutePath: path.join(rootPath, WORKSPACE_DIR, ...segments),
    relativePath: [WORKSPACE_DIR, ...segments].join("/"),
  };
}
