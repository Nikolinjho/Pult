import { lstat, rename } from "node:fs/promises";
import path from "node:path";
import { Command } from "commander";
import {
  LEGACY_WORKSPACE_DIR,
  WORKSPACE_DIR_CANDIDATES,
} from "@pult/config/legacy-names";
import { action } from "../action.js";
import { outputJson, type JsonOutputOptions } from "../command-result.js";

const [WORKSPACE_DIR] = WORKSPACE_DIR_CANDIDATES;

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await lstat(filePath);
    return true;
  } catch {
    return false;
  }
}

async function migrateWorkspaceDir(workspacePath: string): Promise<{
  from: string;
  to: string;
}> {
  const root = path.resolve(workspacePath);
  const from = path.join(root, LEGACY_WORKSPACE_DIR);
  const to = path.join(root, WORKSPACE_DIR);
  const legacy = await lstat(from).catch(() => null);
  if (legacy === null || !legacy.isDirectory()) {
    throw new Error(`${from} is not a directory; there is nothing to migrate.`);
  }
  if (await pathExists(to)) {
    throw new Error(
      `${to} already exists; merge ${LEGACY_WORKSPACE_DIR}/ into it by hand or remove one of them.`,
    );
  }
  await rename(from, to);
  return { from, to };
}

export function registerWorkspaceCommands(program: Command): void {
  const workspace = program
    .command("workspace")
    .description("Manage a repository's Pult workspace directory");

  workspace
    .command("migrate")
    .description(
      `Move a repository's legacy ${LEGACY_WORKSPACE_DIR}/ directory to ${WORKSPACE_DIR}/`,
    )
    .argument("[path]", "Repository root (defaults to the current directory)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (workspacePath: string | undefined, opts: JsonOutputOptions) => {
          const result = await migrateWorkspaceDir(
            workspacePath ?? process.cwd(),
          );
          if (outputJson(opts, { ...result, moved: true })) return;
          console.log(`Moved ${result.from} to ${result.to}.`);
          console.log(
            `If ${LEGACY_WORKSPACE_DIR}/ was tracked in git, stage the move yourself: git add -A ${LEGACY_WORKSPACE_DIR} ${WORKSPACE_DIR}`,
          );
        },
      ),
    );
}
