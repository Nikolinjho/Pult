import fs from "node:fs/promises";
import path from "node:path";
import { listGitWorktrees } from "pult-environment-provider-host/git";
import {
  runGit,
  trimOutput,
  type GitTimeoutOptions,
} from "pult-environment-provider-host/workspace-git";
import type { GitRepositoryRoot } from "../contract.js";

const ROOT_RESOLUTION_CONCURRENCY = 8;

async function nearestDirectory(target: string): Promise<string | null> {
  let current = path.resolve(target);
  while (true) {
    const stat = await fs.stat(current).catch(() => null);
    if (stat?.isDirectory()) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export async function resolveRepositoryRoot(
  target: string,
  options: GitTimeoutOptions = {},
): Promise<GitRepositoryRoot | null> {
  const directory = await nearestDirectory(target);
  if (directory === null) return null;
  const result = await runGit(
    [
      "rev-parse",
      "--is-inside-work-tree",
      "--show-toplevel",
      "--absolute-git-dir",
      "--git-common-dir",
    ],
    { cwd: directory, ...options, allowFailure: true },
  );
  if (result.exitCode !== 0) return null;
  const [insideWorkTree, toplevel, gitDir, commonDir] = trimOutput(
    result.stdout,
  ).split("\n");
  if (insideWorkTree !== "true" || !toplevel || !gitDir || !commonDir) {
    return null;
  }
  const resolvedCommonDir = path.resolve(directory, commonDir);
  const worktrees = await listGitWorktrees(toplevel, options).catch(() => []);
  return {
    toplevel,
    commonDir: resolvedCommonDir,
    isLinkedWorktree: path.resolve(gitDir) !== resolvedCommonDir,
    worktreePaths: worktrees.map((worktree) => worktree.path),
  };
}

export async function resolveRepositoryRoots(
  paths: readonly string[],
  options: GitTimeoutOptions = {},
): Promise<{ path: string; root: GitRepositoryRoot | null }[]> {
  const results: { path: string; root: GitRepositoryRoot | null }[] = [];
  for (let start = 0; start < paths.length; start += ROOT_RESOLUTION_CONCURRENCY) {
    const batch = paths.slice(start, start + ROOT_RESOLUTION_CONCURRENCY);
    results.push(
      ...(await Promise.all(
        batch.map(async (target) => ({
          path: target,
          root: await resolveRepositoryRoot(target, options).catch(() => null),
        })),
      )),
    );
  }
  return results;
}
