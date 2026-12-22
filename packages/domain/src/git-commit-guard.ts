import { z } from "zod";
import { isValidGitBranchName } from "./git-checkout.js";
import {
  renderGuardBranchPattern,
  type GuardBranchNameParts,
} from "./project-git-settings.js";

export const gitGuardOperationKindValues = ["commit", "merge", "push"] as const;
export const gitGuardOperationKindSchema = z.enum(gitGuardOperationKindValues);
export type GitGuardOperationKind = z.infer<typeof gitGuardOperationKindSchema>;

export interface GitGuardInvocation {
  kind: GitGuardOperationKind;
  workingDirectories: string[];
  subcommandArgs: string[];
  push: GitGuardPushArgs | null;
  commitMessage: string | null;
}

export interface GitGuardPushArgs {
  remote: string | null;
  refspecs: string[];
  allBranches: boolean;
}

const GLOBAL_OPTIONS_WITH_VALUE = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
  "--exec-path",
  "--attr-source",
]);

const GLOBAL_EXIT_OPTIONS = new Set([
  "-h",
  "--help",
  "-v",
  "--version",
  "--html-path",
  "--man-path",
  "--info-path",
]);

const HELP_OPTIONS = new Set(["-h", "--help", "--help-all"]);

const COMMIT_SKIP_OPTIONS = new Set(["--dry-run"]);

const MERGE_SKIP_OPTIONS = new Set([
  "--abort",
  "--continue",
  "--quit",
  "--skip",
]);

const PUSH_SKIP_OPTIONS = new Set(["-n", "--dry-run", "-d", "--delete"]);

const PUSH_OPTIONS_WITH_VALUE = new Set([
  "-o",
  "--push-option",
  "--receive-pack",
  "--exec",
  "--repo",
]);

const PUSH_ALL_OPTIONS = new Set(["--all", "--branches", "--mirror"]);

function splitLongOption(arg: string): string {
  const index = arg.indexOf("=");
  return index === -1 ? arg : arg.slice(0, index);
}

export function classifyGitInvocation(
  argv: readonly string[],
): GitGuardInvocation | null {
  const workingDirectories: string[] = [];
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index]!;
    if (!arg.startsWith("-")) break;
    if (GLOBAL_EXIT_OPTIONS.has(arg)) return null;
    if (arg === "-C") {
      const value = argv[index + 1];
      if (value === undefined) return null;
      workingDirectories.push(value);
      index += 2;
      continue;
    }
    if (GLOBAL_OPTIONS_WITH_VALUE.has(arg)) {
      index += 2;
      continue;
    }
    index += 1;
  }
  const subcommand = argv[index];
  if (
    subcommand !== "commit" &&
    subcommand !== "merge" &&
    subcommand !== "push"
  ) {
    return null;
  }
  const subcommandArgs = argv.slice(index + 1);
  if (subcommandArgs.some((arg) => HELP_OPTIONS.has(arg))) return null;

  switch (subcommand) {
    case "commit":
      if (subcommandArgs.some((arg) => COMMIT_SKIP_OPTIONS.has(arg))) {
        return null;
      }
      return {
        kind: "commit",
        workingDirectories,
        subcommandArgs,
        push: null,
        commitMessage: readCommitMessage(subcommandArgs),
      };
    case "merge":
      if (subcommandArgs.some((arg) => MERGE_SKIP_OPTIONS.has(arg))) {
        return null;
      }
      return {
        kind: "merge",
        workingDirectories,
        subcommandArgs,
        push: null,
        commitMessage: readCommitMessage(subcommandArgs),
      };
    case "push": {
      const push = readPushArgs(subcommandArgs);
      if (push === null) return null;
      return {
        kind: "push",
        workingDirectories,
        subcommandArgs,
        push,
        commitMessage: null,
      };
    }
  }
}

function readCommitMessage(args: readonly string[]): string | null {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--") break;
    if (arg === "-m" || arg === "--message") {
      return args[index + 1] ?? null;
    }
    if (arg.startsWith("--message=")) return arg.slice("--message=".length);
    if (arg.startsWith("-m") && arg.length > 2 && !arg.startsWith("--")) {
      return arg.slice(2);
    }
  }
  return null;
}

function readPushArgs(args: readonly string[]): GitGuardPushArgs | null {
  const positionals: string[] = [];
  let allBranches = false;
  let tagsOnly = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--") {
      positionals.push(...args.slice(index + 1));
      break;
    }
    if (!arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
      continue;
    }
    const name = splitLongOption(arg);
    if (PUSH_SKIP_OPTIONS.has(name)) return null;
    if (PUSH_ALL_OPTIONS.has(name)) {
      allBranches = true;
      continue;
    }
    if (name === "--tags") {
      tagsOnly = true;
      continue;
    }
    if (PUSH_OPTIONS_WITH_VALUE.has(arg)) {
      index += 1;
      continue;
    }
  }
  const [remote = null, ...refspecs] = positionals;
  if (tagsOnly && refspecs.length === 0 && !allBranches) return null;
  return { remote, refspecs, allBranches };
}

export interface GitGuardPushFacts {
  currentBranch: string | null;
  upstreamBranch: string | null;
}

export function resolvePushTargetBranches(
  push: GitGuardPushArgs,
  facts: GitGuardPushFacts,
  defaultBranch: string,
): string[] {
  if (push.allBranches) return [defaultBranch];
  if (push.refspecs.length === 0) {
    const target = facts.upstreamBranch ?? facts.currentBranch;
    return target === null ? [] : [target];
  }
  const targets: string[] = [];
  for (const raw of push.refspecs) {
    const refspec = raw.startsWith("+") ? raw.slice(1) : raw;
    const colon = refspec.indexOf(":");
    const source = colon === -1 ? refspec : refspec.slice(0, colon);
    const destination = colon === -1 ? refspec : refspec.slice(colon + 1);
    if (destination.length === 0) continue;
    const resolved =
      destination === "HEAD" || (colon === -1 && source === "HEAD")
        ? facts.currentBranch
        : destination;
    if (resolved === null) continue;
    targets.push(stripBranchRef(resolved));
  }
  return targets;
}

function stripBranchRef(ref: string): string {
  return ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref;
}

export interface GitGuardFacts extends GitGuardPushFacts {
  defaultBranch: string | null;
}

export function gitGuardTargetsDefaultBranch(
  invocation: GitGuardInvocation,
  facts: GitGuardFacts,
): boolean {
  const defaultBranch = facts.defaultBranch;
  if (defaultBranch === null) return false;
  if (invocation.push !== null) {
    return resolvePushTargetBranches(
      invocation.push,
      facts,
      defaultBranch,
    ).includes(defaultBranch);
  }
  return facts.currentBranch === defaultBranch;
}

const CONVENTIONAL_TYPES = new Set([
  "feat",
  "fix",
  "chore",
  "docs",
  "refactor",
  "test",
  "perf",
  "build",
  "ci",
  "style",
  "revert",
]);

const SLUG_MAX_LENGTH = 48;
const FALLBACK_TYPE = "chore";
const FALLBACK_SLUG = "changes";

export function guardBranchNameParts(
  subject: string | null,
  fallbackTitle: string | null,
): GuardBranchNameParts {
  const firstLine = (subject ?? "").split("\n")[0]!.trim();
  const conventional = /^([a-zA-Z]+)(\([^)]*\))?!?:\s*(.*)$/.exec(firstLine);
  const prefix = conventional?.[1]?.toLowerCase();
  const type =
    prefix !== undefined && CONVENTIONAL_TYPES.has(prefix)
      ? prefix
      : FALLBACK_TYPE;
  const description =
    conventional !== null && prefix !== undefined && CONVENTIONAL_TYPES.has(prefix)
      ? conventional[3]!
      : firstLine;
  const slug =
    slugify(description) || slugify(fallbackTitle ?? "") || FALLBACK_SLUG;
  return { type, slug };
}

export function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= SLUG_MAX_LENGTH) return slug;
  const cut = slug.slice(0, SLUG_MAX_LENGTH);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 16 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, "");
}

export function suggestGuardBranchName(args: {
  pattern: string;
  subject: string | null;
  fallbackTitle: string | null;
}): string {
  const parts = guardBranchNameParts(args.subject, args.fallbackTitle);
  const name = renderGuardBranchPattern(args.pattern, parts);
  if (isValidGitBranchName(name)) return name;
  return renderGuardBranchPattern(args.pattern, {
    type: FALLBACK_TYPE,
    slug: FALLBACK_SLUG,
  });
}

export const gitGuardDecisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("allow") }).strict(),
  z
    .object({
      decision: z.literal("branch"),
      branchName: z.string().min(1),
    })
    .strict(),
  z
    .object({
      decision: z.literal("cancel"),
      reason: z.string().min(1),
    })
    .strict(),
]);
export type GitGuardDecision = z.infer<typeof gitGuardDecisionSchema>;

export const GIT_GUARD_WORKTREE_PATH_LIMIT = 1000;

export const gitGuardRequestSchema = z
  .object({
    threadId: z.string().min(1),
    operation: gitGuardOperationKindSchema,
    command: z.string().min(1).max(4096),
    cwd: z.string().min(1),
    currentBranch: z.string().min(1).nullable(),
    defaultBranch: z.string().min(1),
    subject: z.string().max(4096).nullable(),
    worktreePaths: z
      .array(z.string().min(1))
      .min(1)
      .max(GIT_GUARD_WORKTREE_PATH_LIMIT),
    temporary: z.boolean().default(false),
  })
  .strict();
export type GitGuardRequest = z.infer<typeof gitGuardRequestSchema>;
