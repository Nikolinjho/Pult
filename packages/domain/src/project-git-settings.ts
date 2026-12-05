import { z } from "zod";
import { isValidGitBranchName } from "./git-checkout.js";

export const defaultBranchCommitPolicyValues = [
  "ask",
  "branch",
  "allow",
] as const;
export const defaultBranchCommitPolicySchema = z.enum(
  defaultBranchCommitPolicyValues,
);
export type DefaultBranchCommitPolicy = z.infer<
  typeof defaultBranchCommitPolicySchema
>;

export const defaultBranchRefreshIntervalValues = [
  "15m",
  "1h",
  "before_worktree",
] as const;
export const defaultBranchRefreshIntervalSchema = z.enum(
  defaultBranchRefreshIntervalValues,
);
export type DefaultBranchRefreshInterval = z.infer<
  typeof defaultBranchRefreshIntervalSchema
>;

export const DEFAULT_BRANCH_REFRESH_INTERVAL_MS: Record<
  DefaultBranchRefreshInterval,
  number | null
> = {
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  before_worktree: null,
};

export const GUARD_BRANCH_PATTERN_MAX_LENGTH = 100;
export const DEFAULT_GUARD_BRANCH_PATTERN = "<type>/<slug>";

export const guardBranchPatternSchema = z
  .string()
  .trim()
  .min(1)
  .max(GUARD_BRANCH_PATTERN_MAX_LENGTH)
  .refine((pattern) => pattern.includes("<slug>"), {
    message: "Pattern must include <slug>",
  })
  .refine(
    (pattern) =>
      isValidGitBranchName(
        renderGuardBranchPattern(pattern, { type: "fix", slug: "example" }),
      ),
    { message: "Pattern must produce a valid git branch name" },
  );

export const projectGitSettingsSchema = z
  .object({
    defaultBranchCommits: defaultBranchCommitPolicySchema,
    branchNamePattern: guardBranchPatternSchema,
    keepDefaultBranchFresh: z.boolean(),
    defaultBranchRefreshInterval: defaultBranchRefreshIntervalSchema,
  })
  .strict();
export type ProjectGitSettings = z.infer<typeof projectGitSettingsSchema>;

export const DEFAULT_PROJECT_GIT_SETTINGS: ProjectGitSettings = {
  defaultBranchCommits: "ask",
  branchNamePattern: DEFAULT_GUARD_BRANCH_PATTERN,
  keepDefaultBranchFresh: true,
  defaultBranchRefreshInterval: "15m",
};

export const projectGitSettingsUpdateSchema = projectGitSettingsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one setting",
  });
export type ProjectGitSettingsUpdate = z.infer<
  typeof projectGitSettingsUpdateSchema
>;

export const projectGitSettingKeys = Object.keys(
  DEFAULT_PROJECT_GIT_SETTINGS,
) as (keyof ProjectGitSettings)[];

export function isProjectGitSettingKey(
  key: string,
): key is keyof ProjectGitSettings {
  return (projectGitSettingKeys as string[]).includes(key);
}

export function parseProjectGitSettingValue(
  key: keyof ProjectGitSettings,
  raw: string,
): ProjectGitSettingsUpdate {
  const value =
    key === "keepDefaultBranchFresh"
      ? parseBooleanSetting(raw)
      : (raw as ProjectGitSettings[typeof key]);
  return projectGitSettingsUpdateSchema.parse({ [key]: value });
}

function parseBooleanSetting(raw: string): boolean | string {
  const normalized = raw.trim().toLowerCase();
  if (["true", "on", "yes", "1"].includes(normalized)) return true;
  if (["false", "off", "no", "0"].includes(normalized)) return false;
  return raw;
}

export const defaultBranchRefreshOutcomeValues = [
  "updated",
  "up_to_date",
  "skipped_dirty",
  "skipped_ahead",
  "skipped_diverged",
  "no_remote_branch",
  "no_local_branch",
  "failed",
] as const;
export const defaultBranchRefreshOutcomeSchema = z.enum(
  defaultBranchRefreshOutcomeValues,
);
export type DefaultBranchRefreshOutcome = z.infer<
  typeof defaultBranchRefreshOutcomeSchema
>;

export function isDefaultBranchRefreshWarning(
  outcome: DefaultBranchRefreshOutcome,
): boolean {
  return (
    outcome === "skipped_dirty" ||
    outcome === "skipped_ahead" ||
    outcome === "skipped_diverged" ||
    outcome === "failed"
  );
}

export const defaultBranchRefreshTriggerValues = [
  "schedule",
  "manual",
  "before_worktree",
] as const;
export const defaultBranchRefreshTriggerSchema = z.enum(
  defaultBranchRefreshTriggerValues,
);
export type DefaultBranchRefreshTrigger = z.infer<
  typeof defaultBranchRefreshTriggerSchema
>;

export const projectCheckoutRefreshStatusSchema = z.object({
  hostId: z.string(),
  path: z.string(),
  defaultBranch: z.string().nullable(),
  outcome: defaultBranchRefreshOutcomeSchema,
  newCommits: z.number().int().nonnegative(),
  message: z.string().nullable(),
  trigger: defaultBranchRefreshTriggerSchema,
  checkedAt: z.number().int(),
  lastUpdatedAt: z.number().int().nullable(),
});
export type ProjectCheckoutRefreshStatus = z.infer<
  typeof projectCheckoutRefreshStatusSchema
>;

export const projectDefaultBranchStatusSchema = z.object({
  projectId: z.string(),
  enabled: z.boolean(),
  interval: defaultBranchRefreshIntervalSchema,
  nextRunAt: z.number().int().nullable(),
  checkouts: z.array(projectCheckoutRefreshStatusSchema),
});
export type ProjectDefaultBranchStatus = z.infer<
  typeof projectDefaultBranchStatusSchema
>;

export function describeDefaultBranchRefreshOutcome(
  status: Pick<
    ProjectCheckoutRefreshStatus,
    "outcome" | "defaultBranch" | "newCommits"
  >,
): string {
  const branch = status.defaultBranch ?? "default branch";
  switch (status.outcome) {
    case "updated":
      return `${branch} pulled ${status.newCommits} new ${status.newCommits === 1 ? "commit" : "commits"}`;
    case "up_to_date":
      return `${branch} is up to date`;
    case "skipped_dirty":
      return `${branch} has uncommitted changes — not pulled`;
    case "skipped_ahead":
      return `local ${branch} has unpushed commits — not pulled`;
    case "skipped_diverged":
      return `local ${branch} diverged — not pulled`;
    case "no_remote_branch":
      return "No remote default branch";
    case "no_local_branch":
      return `No local ${branch} to update`;
    case "failed":
      return `Couldn't pull ${branch}`;
  }
}

export interface GuardBranchNameParts {
  type: string;
  slug: string;
}

export function renderGuardBranchPattern(
  pattern: string,
  parts: GuardBranchNameParts,
): string {
  return pattern
    .replaceAll("<type>", parts.type)
    .replaceAll("<slug>", parts.slug);
}
