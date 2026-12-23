import type { GitDiffSelectionOption } from "./GitDiffToolbar.js";
import type {
  WorkspaceCommitSummary,
  WorkspaceDiffTarget,
} from "../../contract.js";

interface GitDiffIdentityParams {
  panelId: string;
  mergeBaseRef: string | null;
  target: WorkspaceDiffTarget | undefined;
}

export function buildGitDiffIdentity({
  panelId,
  mergeBaseRef,
  target,
}: GitDiffIdentityParams): string {
  if (!target) return `${panelId}:none`;

  switch (target.type) {
    case "uncommitted":
      return `${panelId}:uncommitted`;
    case "branch_committed":
      return [
        panelId,
        "branch_committed",
        target.mergeBaseBranch,
        mergeBaseRef ?? "pending",
      ].join(":");
    case "all":
      return [
        panelId,
        "all",
        target.mergeBaseBranch,
        mergeBaseRef ?? "pending",
      ].join(":");
    case "commit":
      return `${panelId}:commit:${target.sha}`;
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
}

export const ALL_GIT_DIFF_SELECTION = "all";
export const COMMITTED_GIT_DIFF_SELECTION = "branch_committed";
export const UNCOMMITTED_GIT_DIFF_SELECTION = "uncommitted";
export const MERGE_REQUEST_GIT_DIFF_SELECTION = "merge_request";

export type GitDiffSelectionValue = string | null;

interface GitDiffSelectionAvailability {
  hasUncommittedChanges: boolean;
}

export function buildGitDiffTarget(
  selectedGitDiffSelection: GitDiffSelectionValue,
  effectiveMergeBaseBranch: string | undefined,
): WorkspaceDiffTarget | undefined {
  if (selectedGitDiffSelection === UNCOMMITTED_GIT_DIFF_SELECTION) {
    return { type: "uncommitted" };
  }

  if (selectedGitDiffSelection === COMMITTED_GIT_DIFF_SELECTION) {
    return effectiveMergeBaseBranch
      ? {
          type: "branch_committed",
          mergeBaseBranch: effectiveMergeBaseBranch,
        }
      : undefined;
  }

  if (selectedGitDiffSelection) {
    return { type: "commit", sha: selectedGitDiffSelection };
  }

  if (effectiveMergeBaseBranch) {
    return {
      type: "all",
      mergeBaseBranch: effectiveMergeBaseBranch,
    };
  }

  return undefined;
}

export function buildGitDiffSelectionOptions(
  diffCommits: readonly WorkspaceCommitSummary[],
  options: GitDiffSelectionAvailability = {
    hasUncommittedChanges: false,
  },
  language: "en" | "ru" = "en",
): GitDiffSelectionOption[] {
  const ru = language === "ru";
  const allChangesOption = {
    value: ALL_GIT_DIFF_SELECTION,
    label: ru ? "Все изменения" : "All changes",
  };
  const committedOption = {
    value: COMMITTED_GIT_DIFF_SELECTION,
    label: ru ? "В коммитах" : "Committed changes",
  };
  const uncommittedOption = {
    value: UNCOMMITTED_GIT_DIFF_SELECTION,
    label: ru ? "Вне коммитов" : "Uncommitted changes",
  };
  const commitOptions = diffCommits
    .slice()
    .reverse()
    .map((commit) => ({
      value: commit.sha,
      label: commit.subject,
      monoPrefix: commit.shortSha,
      authoredAt: commit.authoredAt,
    }));

  const hasMergeBaseContext =
    diffCommits.length > 0 || options.hasUncommittedChanges;
  if (!hasMergeBaseContext) {
    return [allChangesOption];
  }

  return [
    allChangesOption,
    ...(diffCommits.length > 0 ? [committedOption] : []),
    ...(options.hasUncommittedChanges ? [uncommittedOption] : []),
    ...commitOptions,
  ];
}

export function shouldResetSelectedGitDiffSelection(
  selectedGitDiffSelection: GitDiffSelectionValue,
  diffCommits: readonly WorkspaceCommitSummary[],
  options: GitDiffSelectionAvailability = {
    hasUncommittedChanges: false,
  },
): boolean {
  if (!selectedGitDiffSelection) {
    return false;
  }
  if (selectedGitDiffSelection === COMMITTED_GIT_DIFF_SELECTION) {
    return diffCommits.length === 0;
  }
  if (selectedGitDiffSelection === UNCOMMITTED_GIT_DIFF_SELECTION) {
    return !options.hasUncommittedChanges;
  }
  return !diffCommits.some((commit) => commit.sha === selectedGitDiffSelection);
}
