import type { Command } from "commander";
import { action } from "../../action.js";
import { createCliPultSdk } from "../../client.js";
import { outputJson } from "../../command-result.js";
import { requireThreadIdOrSelf } from "../helpers.js";

export function registerWorkspaceFoldersCommand(
  parent: Command,
  getUrl: () => string,
): void {
  parent
    .command("workspace-folders [id]")
    .description(
      "List repository checkouts and git worktrees detected in this thread's project context and file search",
    )
    .option("--self", "Use the current thread")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          id: string | undefined,
          options: { self?: boolean; json?: boolean },
        ) => {
          const threadId = requireThreadIdOrSelf(id, options);
          const folders = await createCliPultSdk(
            getUrl(),
          ).threads.workspaceFolders({
            threadId,
          });
          if (outputJson(options, folders)) return;
          for (const folder of folders)
            console.log(
              [
                folder.name,
                folder.path,
                folder.kind,
                ...(folder.branchName === null ? [] : [folder.branchName]),
              ].join("\t"),
            );
        },
      ),
    );
}
