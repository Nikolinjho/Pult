import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { accessSync, constants, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { Command } from "commander";
import { z } from "zod";
import { PultHttpError } from "@pult/sdk";
import {
  classifyGitInvocation,
  GIT_GUARD_WORKTREE_PATH_LIMIT,
  gitGuardDecisionSchema,
  gitGuardTargetsDefaultBranch,
  type GitGuardDecision,
  type GitGuardInvocation,
  type GitGuardRequest,
} from "@pult/domain";
import { createCliPultSdk } from "../client.js";
import { passThroughExitCode } from "../command-result.js";
import { getPluginCliDispatcher } from "../plugin-cli-proxy.js";
import {
  PUSH_QUEUE_PLUGIN_ID,
  pushSlotClaimSchema,
  runQueuedPush,
  type PushQueueClient,
} from "./push-queue.js";

export const GIT_PLUGIN_ID = "pult--git";
const GUARD_REQUEST_TIMEOUT_MS = 31 * 60 * 1000;
const PUSH_QUEUE_REQUEST_TIMEOUT_MS = 10_000;
const FALLBACK_DEFAULT_BRANCHES = ["main", "master"];

export interface GitGuardDeps {
  argv: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  decide(request: GitGuardRequest): Promise<GitGuardDecision>;
  runGit(args: string[], cwd: string): Promise<number>;
  readGit(args: string[], cwd: string): string | null;
  realPath(target: string): string | null;
  isExecutable(target: string): boolean;
  openPushQueue(threadId: string): PushQueueClient;
  temporaryDirectories: readonly string[];
  stderr(message: string): void;
}

export function isGitGuardOutage(error: unknown): boolean {
  if (!(error instanceof PultHttpError)) return true;
  if (error.status === 503) return true;
  return (
    error.status === 404 &&
    (error.code === null || error.code === "unknown_method")
  );
}

function repositoryWorktreePaths(
  deps: GitGuardDeps,
  cwd: string,
): string[] | null {
  const listing = deps.readGit(["worktree", "list", "--porcelain"], cwd);
  const listed =
    listing === null
      ? []
      : listing
          .split("\n")
          .filter((line) => line.startsWith("worktree "))
          .map((line) => line.slice("worktree ".length));
  const toplevel = deps.readGit(["rev-parse", "--show-toplevel"], cwd);
  const paths = new Set<string>();
  for (const candidate of toplevel === null ? listed : [...listed, toplevel]) {
    paths.add(candidate);
    const resolved = deps.realPath(candidate);
    if (resolved !== null) paths.add(resolved);
  }
  if (paths.size === 0) return null;
  return [...paths].slice(0, GIT_GUARD_WORKTREE_PATH_LIMIT);
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function localRemotePath(url: string, cwd: string): string | null {
  if (url.startsWith("file://")) {
    try {
      return fileURLToPath(url);
    } catch {
      return null;
    }
  }
  if (/^[^/]*:/.test(url)) return null;
  return path.resolve(cwd, url);
}

function pushTargetPaths(
  deps: GitGuardDeps,
  cwd: string,
  remote: string | null,
  currentBranch: string | null,
): string[] | null {
  const configured =
    currentBranch === null
      ? null
      : (deps.readGit(
          ["config", "--get", `branch.${currentBranch}.pushRemote`],
          cwd,
        ) ??
        deps.readGit(["config", "--get", "remote.pushDefault"], cwd) ??
        deps.readGit(
          ["config", "--get", `branch.${currentBranch}.remote`],
          cwd,
        ));
  const name = remote ?? configured ?? "origin";
  const urls =
    deps.readGit(["remote", "get-url", "--push", "--all", name], cwd) ?? name;
  const targets: string[] = [];
  for (const url of urls.split("\n")) {
    const target = localRemotePath(url, cwd);
    if (target === null) return null;
    targets.push(deps.realPath(target) ?? target);
  }
  return targets;
}

function isTemporaryRepository(
  deps: GitGuardDeps,
  args: {
    cwd: string;
    currentBranch: string | null;
    invocation: GitGuardInvocation;
    worktreePaths: readonly string[];
  },
): boolean {
  const roots = deps.temporaryDirectories
    .flatMap((directory) => [directory, deps.realPath(directory) ?? directory])
    .filter((directory) => directory !== path.parse(directory).root);
  const isTemporary = (target: string) =>
    roots.some((root) => isInside(root, target));
  if (!args.worktreePaths.every(isTemporary)) return false;
  if (args.invocation.push === null) return true;
  const targets = pushTargetPaths(
    deps,
    args.cwd,
    args.invocation.push.remote,
    args.currentBranch,
  );
  return targets !== null && targets.every(isTemporary);
}

function stripRemote(ref: string | null): string | null {
  if (ref === null) return null;
  const slash = ref.indexOf("/");
  return slash === -1 ? ref : ref.slice(slash + 1);
}

function readDefaultBranch(deps: GitGuardDeps, cwd: string): string | null {
  const originHead = deps.readGit(
    ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"],
    cwd,
  );
  if (originHead !== null) return stripRemote(originHead);
  for (const candidate of FALLBACK_DEFAULT_BRANCHES) {
    for (const ref of [
      `refs/remotes/origin/${candidate}`,
      `refs/heads/${candidate}`,
    ]) {
      if (deps.readGit(["rev-parse", "--verify", "--quiet", ref], cwd) !== null)
        return candidate;
    }
  }
  return null;
}

function uniqueBranchName(
  deps: GitGuardDeps,
  cwd: string,
  base: string,
): string {
  for (let suffix = 1; suffix < 100; suffix += 1) {
    const candidate = suffix === 1 ? base : `${base}-${suffix}`;
    const exists = deps.readGit(
      ["rev-parse", "--verify", "--quiet", `refs/heads/${candidate}`],
      cwd,
    );
    if (exists === null) return candidate;
  }
  return `${base}-${Date.now()}`;
}

function quoteArg(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg)
    ? arg
    : `'${arg.replaceAll("'", "'\\''")}'`;
}

function workingDirectory(base: string, invocation: GitGuardInvocation) {
  return invocation.workingDirectories.reduce(
    (current, next) => path.resolve(current, next),
    base,
  );
}

export async function runGitGuard(deps: GitGuardDeps): Promise<number> {
  const threadId = deps.env.PULT_THREAD_ID;
  const invocation = classifyGitInvocation(deps.argv);
  if (invocation === null || !threadId) {
    return deps.runGit(deps.argv, deps.cwd);
  }

  const cwd = workingDirectory(deps.cwd, invocation);
  const push = (
    args: string[],
    subcommandArgs: readonly string[],
    pushCwd: string,
  ) =>
    runQueuedPush({
      args,
      subcommandArgs,
      repositoryCwd: cwd,
      queue: deps.openPushQueue(threadId),
      run: () => deps.runGit(args, pushCwd),
      readGit: deps.readGit,
      readPushPreview: (previewArgs) => deps.readGit(previewArgs, pushCwd),
      isExecutable: deps.isExecutable,
      stderr: deps.stderr,
    });
  const passthrough = () =>
    invocation.kind === "push"
      ? push(deps.argv, invocation.subcommandArgs, deps.cwd)
      : deps.runGit(deps.argv, deps.cwd);
  const currentBranch = deps.readGit(
    ["symbolic-ref", "--quiet", "--short", "HEAD"],
    cwd,
  );
  const defaultBranch = readDefaultBranch(deps, cwd);
  const upstreamBranch =
    invocation.kind === "push"
      ? stripRemote(
          deps.readGit(
            ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
            cwd,
          ),
        )
      : null;
  if (
    defaultBranch === null ||
    !gitGuardTargetsDefaultBranch(invocation, {
      currentBranch,
      upstreamBranch,
      defaultBranch,
    })
  ) {
    return passthrough();
  }

  const worktreePaths = repositoryWorktreePaths(deps, cwd);
  if (worktreePaths === null) return passthrough();

  const subject =
    invocation.commitMessage ??
    (invocation.kind === "push"
      ? deps.readGit(["log", "-1", "--format=%s"], cwd)
      : null);
  let decision: GitGuardDecision;
  try {
    decision = await deps.decide({
      threadId,
      operation: invocation.kind,
      command: ["git", ...deps.argv].map(quoteArg).join(" ").slice(0, 4096),
      cwd,
      currentBranch,
      defaultBranch,
      subject: subject === null ? null : subject.slice(0, 4096),
      worktreePaths,
      temporary: isTemporaryRepository(deps, {
        cwd,
        currentBranch,
        invocation,
        worktreePaths,
      }),
    });
  } catch (error) {
    if (isGitGuardOutage(error)) {
      deps.stderr(
        "pult: the default-branch guard is unreachable; running git as requested.",
      );
      return passthrough();
    }
    deps.stderr(
      `pult: the default-branch guard failed (${error instanceof Error ? error.message : String(error)}); nothing was run.`,
    );
    return 1;
  }

  switch (decision.decision) {
    case "allow":
      return passthrough();
    case "cancel":
      deps.stderr(`pult: ${decision.reason}`);
      return 1;
    case "branch": {
      const branchName = uniqueBranchName(deps, cwd, decision.branchName);
      const switched = await deps.runGit(["switch", "-c", branchName], cwd);
      if (switched !== 0) return switched;
      deps.stderr(
        `pult: created branch ${branchName}; ${defaultBranch} is untouched.`,
      );
      if (invocation.kind === "push") {
        const remote = invocation.push?.remote ?? "origin";
        const pushArgs = ["-u", remote, branchName];
        return push(["push", ...pushArgs], pushArgs, cwd);
      }
      return passthrough();
    }
  }
}

function realGitPath(env: NodeJS.ProcessEnv): string {
  return env.PULT_REAL_GIT && env.PULT_REAL_GIT.length > 0
    ? env.PULT_REAL_GIT
    : "git";
}

export function registerGitGuardCommand(
  program: Command,
  getUrl: () => string,
): void {
  program
    .command("git-guard", { hidden: true })
    .description(
      "Run git through the default-branch commit guard (used by the git shim on agent PATH)",
    )
    .argument("[args...]", "git arguments")
    .allowUnknownOption(true)
    .helpOption(false)
    .action(async (args: string[] = []) => {
      const realGit = realGitPath(process.env);
      const childEnv: NodeJS.ProcessEnv = {
        ...process.env,
        ELECTRON_RUN_AS_NODE: undefined,
        PULT_GIT_GUARD_ACTIVE: "1",
      };
      const code = await runGitGuard({
        argv: args,
        cwd: process.cwd(),
        env: process.env,
        decide: async (request) => {
          const sdk = createCliPultSdk(
            getUrl(),
            GUARD_REQUEST_TIMEOUT_MS,
            getPluginCliDispatcher(),
          );
          return sdk.plugins.callRpc({
            pluginId: GIT_PLUGIN_ID,
            method: "commitGuard",
            input: request,
            outputSchema: gitGuardDecisionSchema,
          });
        },
        runGit: (gitArgs, cwd) =>
          new Promise((resolve) => {
            const child = spawn(realGit, gitArgs, {
              cwd,
              env: childEnv,
              stdio: "inherit",
            });
            child.on("error", () => resolve(127));
            child.on("close", (status) => resolve(status ?? 1));
          }),
        readGit: (gitArgs, cwd) => {
          const result = spawnSync(realGit, gitArgs, {
            cwd,
            env: childEnv,
            encoding: "utf8",
          });
          if (result.status !== 0) return null;
          const output = result.stdout.trim();
          return output.length === 0 ? null : output;
        },
        realPath: (target) => {
          try {
            return realpathSync(target);
          } catch {
            return null;
          }
        },
        isExecutable: (target) => {
          try {
            accessSync(target, constants.X_OK);
            return true;
          } catch {
            return false;
          }
        },
        openPushQueue: (threadId) => {
          const requestId = randomUUID();
          const plugins = () =>
            createCliPultSdk(
              getUrl(),
              PUSH_QUEUE_REQUEST_TIMEOUT_MS,
              getPluginCliDispatcher(),
            ).plugins;
          return {
            claim: async ({ holding }) => {
              try {
                return await plugins().callRpc({
                  pluginId: PUSH_QUEUE_PLUGIN_ID,
                  method: "claimPushSlot",
                  input: { threadId, requestId, holding },
                  outputSchema: pushSlotClaimSchema,
                });
              } catch (error) {
                if (error instanceof PultHttpError) return null;
                throw error;
              }
            },
            release: async () => {
              await plugins().callRpc({
                pluginId: PUSH_QUEUE_PLUGIN_ID,
                method: "releasePushSlot",
                input: { requestId },
                outputSchema: z.object({ ok: z.literal(true) }),
              });
            },
            sleep: async (milliseconds, signal) => {
              await delay(milliseconds, undefined, { signal }).catch(() => {});
            },
            now: () => Date.now(),
          };
        },
        temporaryDirectories: [tmpdir(), "/tmp"],
        stderr: (message) => process.stderr.write(`${message}\n`),
      });
      passThroughExitCode(code);
    });
}
