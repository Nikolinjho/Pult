import {
  runGit,
  trimOutput,
  type GitTimeoutOptions,
} from "pult-environment-provider-host/workspace-git";
import type { GitRepositoryHead } from "../contract.js";

const HEAD_RESOLUTION_CONCURRENCY = 8;
const PREFERRED_REMOTE = "origin";

export function parseRemoteUrls(output: string): string[] {
  const remotes: { name: string; url: string }[] = [];
  for (const line of output.split("\n")) {
    const match = /^remote\.(.+)\.url\s+(.+)$/u.exec(line.trim());
    if (match === null) continue;
    const name = match[1]!;
    const url = match[2]!.trim();
    if (url.length === 0 || remotes.some((remote) => remote.url === url))
      continue;
    remotes.push({ name, url });
  }
  return remotes
    .sort(
      (left, right) =>
        Number(right.name === PREFERRED_REMOTE) -
        Number(left.name === PREFERRED_REMOTE),
    )
    .map((remote) => remote.url);
}

export async function resolveRepositoryHead(
  path: string,
  options: GitTimeoutOptions = {},
): Promise<GitRepositoryHead> {
  const [branch, remotes] = await Promise.all([
    runGit(["symbolic-ref", "--quiet", "--short", "HEAD"], {
      cwd: path,
      ...options,
      allowFailure: true,
    }),
    runGit(["config", "--get-regexp", "^remote\\..*\\.url$"], {
      cwd: path,
      ...options,
      allowFailure: true,
    }),
  ]);
  const branchName = branch.exitCode === 0 ? trimOutput(branch.stdout) : "";
  return {
    path,
    branch: branchName.length > 0 ? branchName : null,
    remoteUrls:
      remotes.exitCode === 0 ? parseRemoteUrls(remotes.stdout) : [],
  };
}

export async function resolveRepositoryHeads(
  paths: readonly string[],
  options: GitTimeoutOptions = {},
): Promise<GitRepositoryHead[]> {
  const results: GitRepositoryHead[] = [];
  for (let start = 0; start < paths.length; start += HEAD_RESOLUTION_CONCURRENCY) {
    const batch = paths.slice(start, start + HEAD_RESOLUTION_CONCURRENCY);
    results.push(
      ...(await Promise.all(
        batch.map((path) =>
          resolveRepositoryHead(path, options).catch(() => ({
            path,
            branch: null,
            remoteUrls: [],
          })),
        ),
      )),
    );
  }
  return results;
}
