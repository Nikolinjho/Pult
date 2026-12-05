import { fetchRemoteBranches } from "./branch-options.js";
import { listGitWorktrees } from "./git.js";
import {
  hasRef,
  readGitRepo,
  readOriginHeadBranchName,
  runGit,
  trimOutput,
  type GitProcessOptions,
} from "./workspace-git.js";

export type DefaultBranchRefreshOutcome =
  | "updated"
  | "up_to_date"
  | "skipped_dirty"
  | "skipped_ahead"
  | "skipped_diverged"
  | "no_remote_branch"
  | "no_local_branch"
  | "failed";

export interface DefaultBranchRefreshResult {
  defaultBranch: string | null;
  outcome: DefaultBranchRefreshOutcome;
  newCommits: number;
  message: string | null;
}

const FALLBACK_DEFAULT_BRANCHES = ["main", "master"];
const REMOTE = "origin";

function result(
  defaultBranch: string | null,
  outcome: DefaultBranchRefreshOutcome,
  newCommits = 0,
  message: string | null = null,
): DefaultBranchRefreshResult {
  return { defaultBranch, outcome, newCommits, message };
}

async function resolveRemoteDefaultBranch(
  cwd: string,
  options: GitProcessOptions,
): Promise<string | null> {
  const originHead = await readOriginHeadBranchName(cwd, options);
  const candidates = [
    ...(originHead === undefined ? [] : [originHead]),
    ...FALLBACK_DEFAULT_BRANCHES,
  ];
  for (const candidate of candidates) {
    if (await hasRef(cwd, `refs/remotes/${REMOTE}/${candidate}`, options)) {
      return candidate;
    }
  }
  return null;
}

async function countAheadBehind(
  cwd: string,
  localRef: string,
  remoteRef: string,
  options: GitProcessOptions,
): Promise<{ ahead: number; behind: number }> {
  const counted = await runGit(
    ["rev-list", "--left-right", "--count", `${localRef}...${remoteRef}`],
    { cwd, ...options },
  );
  const [ahead = "0", behind = "0"] = counted.stdout.trim().split(/\s+/);
  return { ahead: Number(ahead), behind: Number(behind) };
}

async function hasTrackedChanges(
  cwd: string,
  options: GitProcessOptions,
): Promise<boolean> {
  const status = await runGit(
    ["status", "--porcelain=v1", "--untracked-files=no"],
    { cwd, ...options },
  );
  return status.stdout.trim().length > 0;
}

async function hasOperationInProgress(
  cwd: string,
  options: GitProcessOptions,
): Promise<boolean> {
  for (const ref of [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "REBASE_HEAD",
  ]) {
    const probe = await runGit(["rev-parse", "--verify", "--quiet", ref], {
      cwd,
      ...options,
      allowFailure: true,
    });
    if (probe.exitCode === 0) return true;
  }
  return false;
}

export async function refreshDefaultBranch(
  cwd: string,
  options: GitProcessOptions = {},
): Promise<DefaultBranchRefreshResult> {
  const repo = await readGitRepo(cwd, options);
  if (repo === null || repo.kind !== "work-tree") {
    return result(null, "failed", 0, "Not a git checkout");
  }
  const fetched = await fetchRemoteBranches(cwd, {
    interactive: false,
    ...options,
  });
  if (fetched.status === "skipped") {
    return result(null, "no_remote_branch", 0, "No origin remote");
  }
  if (fetched.status === "failed") {
    return result(null, "failed", 0, "Couldn't fetch from origin");
  }

  const defaultBranch = await resolveRemoteDefaultBranch(cwd, options);
  if (defaultBranch === null) return result(null, "no_remote_branch");
  const localRef = `refs/heads/${defaultBranch}`;
  const remoteRef = `refs/remotes/${REMOTE}/${defaultBranch}`;
  if (!(await hasRef(cwd, localRef, options))) {
    return result(defaultBranch, "no_local_branch");
  }

  const { ahead, behind } = await countAheadBehind(
    cwd,
    localRef,
    remoteRef,
    options,
  );
  if (ahead > 0 && behind > 0) return result(defaultBranch, "skipped_diverged");
  if (ahead > 0) return result(defaultBranch, "skipped_ahead");
  if (behind === 0) return result(defaultBranch, "up_to_date");

  const checkedOut = (await listGitWorktrees(cwd, options)).find(
    (worktree) => worktree.branchName === defaultBranch,
  );
  if (checkedOut === undefined) {
    const readSha = async (ref: string) =>
      (
        await runGit(["rev-parse", "--verify", ref], { cwd, ...options })
      ).stdout.trim();
    const localSha = await readSha(localRef);
    const remoteSha = await readSha(remoteRef);
    const updated = await runGit(
      [
        "update-ref",
        "-m",
        `pult: fast-forward ${defaultBranch}`,
        localRef,
        remoteSha,
        localSha,
      ],
      { cwd, ...options, allowFailure: true },
    );
    if (updated.exitCode !== 0) {
      return result(
        defaultBranch,
        "failed",
        0,
        trimOutput(updated.stderr) || "Couldn't update the branch",
      );
    }
    return result(defaultBranch, "updated", behind);
  }

  if (
    (await hasOperationInProgress(checkedOut.path, options)) ||
    (await hasTrackedChanges(checkedOut.path, options))
  ) {
    return result(defaultBranch, "skipped_dirty");
  }
  const merged = await runGit(
    ["merge", "--ff-only", "--quiet", remoteRef],
    { cwd: checkedOut.path, ...options, allowFailure: true },
  );
  if (merged.exitCode !== 0) {
    return result(
      defaultBranch,
      "failed",
      0,
      trimOutput(merged.stderr) || "Fast-forward failed",
    );
  }
  return result(defaultBranch, "updated", behind);
}
