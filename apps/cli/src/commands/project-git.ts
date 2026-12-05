import type { Command } from "commander";
import {
  describeDefaultBranchRefreshOutcome,
  isProjectGitSettingKey,
  parseProjectGitSettingValue,
  projectGitSettingKeys,
  type ProjectDefaultBranchStatus,
  type ProjectGitSettings,
} from "@pult/domain";
import { action } from "../action.js";
import { createCliPultSdk } from "../client.js";
import { outputJson } from "../command-result.js";

interface JsonOption {
  json?: boolean;
}

const PULL_TIMEOUT_MS = 5 * 60 * 1000;

const SETTING_LABELS: Record<keyof ProjectGitSettings, string> = {
  defaultBranchCommits: "Commits to the default branch (ask|branch|allow)",
  branchNamePattern: "Branch name pattern (<type>, <slug>)",
  keepDefaultBranchFresh: "Keep the default branch fresh (true|false)",
  defaultBranchRefreshInterval: "Refresh interval (15m|1h|before_worktree)",
};

function printSettings(settings: ProjectGitSettings): void {
  for (const key of projectGitSettingKeys) {
    console.log(`${key}: ${String(settings[key])}`);
    console.log(`  ${SETTING_LABELS[key]}`);
  }
}

function formatTime(timestamp: number | null): string {
  return timestamp === null ? "never" : new Date(timestamp).toISOString();
}

export function printDefaultBranchStatus(
  status: ProjectDefaultBranchStatus,
): void {
  console.log(
    status.enabled
      ? `Keep the default branch fresh: on (${status.interval})`
      : "Keep the default branch fresh: off",
  );
  if (status.nextRunAt !== null) {
    console.log(`Next run: ${formatTime(status.nextRunAt)}`);
  }
  if (status.checkouts.length === 0) {
    console.log("No checkout has been checked yet.");
    return;
  }
  for (const checkout of status.checkouts) {
    console.log(`${checkout.hostId}  ${checkout.path}`);
    console.log(`  ${describeDefaultBranchRefreshOutcome(checkout)}`);
    if (checkout.message !== null) console.log(`  ${checkout.message}`);
    console.log(
      `  checked ${formatTime(checkout.checkedAt)} · last pull ${formatTime(checkout.lastUpdatedAt)}`,
    );
  }
}

export function registerProjectGitCommands(
  project: Command,
  getUrl: () => string,
): void {
  const settings = project
    .command("settings <id>")
    .description(
      "Show a project's git settings: default-branch commit guard and freshness",
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (id: string, opts: JsonOption) => {
        const sdk = createCliPultSdk(getUrl());
        const current = await sdk.projects.git.settings({ projectId: id });
        if (outputJson(opts, current)) return;
        printSettings(current);
      }),
    );

  settings
    .command("set <id> <key> <value>")
    .description(
      `Change one project git setting (${projectGitSettingKeys.join(", ")})`,
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (id: string, key: string, value: string, opts: JsonOption) => {
        if (!isProjectGitSettingKey(key)) {
          throw new Error(
            `Unknown setting "${key}". Use one of: ${projectGitSettingKeys.join(", ")}.`,
          );
        }
        const update = parseProjectGitSettingValue(key, value);
        const sdk = createCliPultSdk(getUrl());
        const updated = await sdk.projects.git.updateSettings({
          projectId: id,
          update,
        });
        if (outputJson(opts, updated)) return;
        console.log(`Project ${id}: ${key} = ${String(updated[key])}`);
      }),
    );

  project
    .command("pull <id>")
    .description(
      "Fetch origin and fast-forward the default branch in every checkout of a project that is safe to update",
    )
    .option("--status", "Only print the last result without pulling")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (id: string, opts: JsonOption & { status?: boolean }) => {
        const sdk = createCliPultSdk(getUrl(), PULL_TIMEOUT_MS);
        const status = opts.status
          ? await sdk.projects.git.defaultBranchStatus({ projectId: id })
          : await sdk.projects.git.pullDefaultBranch({ projectId: id });
        if (outputJson(opts, status)) return;
        printDefaultBranchStatus(status);
      }),
    );
}
