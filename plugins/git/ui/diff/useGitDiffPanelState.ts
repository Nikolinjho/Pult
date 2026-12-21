import { useDiffLanguage } from "@pult/shared-ui/git-diff/files-view";
import { useCallback, useEffect, useMemo } from "react";
import {
  createDiffStateStore,
  useDiffState,
} from "@pult/shared-ui/git-diff/files-store";
import { DEFAULT_DIFF_FILE_FILTERS } from "@pult/shared-ui/git-diff/file-filters";
import type { GitDiffSelectionOption } from "./GitDiffToolbar.js";
import {
  ALL_GIT_DIFF_SELECTION,
  buildGitDiffSelectionOptions,
  buildGitDiffTarget,
  shouldResetSelectedGitDiffSelection,
  type GitDiffSelectionValue,
} from "./gitDiffPanelHelpers.js";
import type { WorkspaceStatus } from "../../contract.js";

const selections = createDiffStateStore<GitDiffSelectionValue>(null);
const fileFilters = createDiffStateStore("");
const filters = createDiffStateStore(DEFAULT_DIFF_FILE_FILTERS);

interface UseGitDiffPanelStateParams {
  panelId: string;
  requestedMergeBaseBranch: string | undefined;
  workspaceStatus: WorkspaceStatus | undefined;
  pendingScrollPath: string | null;
  pendingCommitSha: string | null;
  pendingSequence: number | null;
  onClearPendingIntent: () => void;
}

export function useGitDiffPanelState({
  panelId,
  requestedMergeBaseBranch,
  workspaceStatus,
  pendingScrollPath,
  pendingCommitSha,
  pendingSequence,
  onClearPendingIntent,
}: UseGitDiffPanelStateParams) {
  const [savedGitDiffSelection, setSelectedGitDiffSelection] = useDiffState(
    selections,
    panelId,
  );
  const [gitDiffFileFilter, setGitDiffFileFilter] = useDiffState(
    fileFilters,
    panelId,
  );
  const [gitDiffFilters, setGitDiffFilters] = useDiffState(filters, panelId);

  const selectedGitDiffSelection =
    pendingScrollPath !== null
      ? null
      : (pendingCommitSha ?? savedGitDiffSelection);
  const gitDiffTarget = useMemo(
    () =>
      buildGitDiffTarget(selectedGitDiffSelection, requestedMergeBaseBranch),
    [requestedMergeBaseBranch, selectedGitDiffSelection],
  );

  useEffect(() => {
    if (pendingScrollPath) {
      setSelectedGitDiffSelection(null);
      setGitDiffFileFilter("");
      setGitDiffFilters(DEFAULT_DIFF_FILE_FILTERS);
    }
  }, [
    pendingScrollPath,
    pendingSequence,
    setGitDiffFileFilter,
    setGitDiffFilters,
    setSelectedGitDiffSelection,
  ]);

  useEffect(() => {
    if (pendingCommitSha) {
      setSelectedGitDiffSelection(pendingCommitSha);
      onClearPendingIntent();
    }
  }, [
    onClearPendingIntent,
    pendingCommitSha,
    pendingSequence,
    setSelectedGitDiffSelection,
  ]);

  const hasUncommittedChanges =
    (workspaceStatus?.workingTree.fileCount ?? 0) > 0;
  const statusCommits = workspaceStatus?.mergeBase?.commits;

  useEffect(() => {
    if (
      pendingCommitSha === null &&
      workspaceStatus !== undefined &&
      shouldResetSelectedGitDiffSelection(
        selectedGitDiffSelection,
        statusCommits ?? [],
        { hasUncommittedChanges },
      )
    ) {
      setSelectedGitDiffSelection(null);
    }
  }, [
    hasUncommittedChanges,
    pendingCommitSha,
    selectedGitDiffSelection,
    setSelectedGitDiffSelection,
    statusCommits,
    workspaceStatus,
  ]);

  const diffCommits = useMemo(() => statusCommits ?? [], [statusCommits]);
  const gitDiffSelectValue = selectedGitDiffSelection ?? ALL_GIT_DIFF_SELECTION;
  const language = useDiffLanguage();
  const gitDiffSelectOptions: GitDiffSelectionOption[] = useMemo(
    () =>
      buildGitDiffSelectionOptions(
        diffCommits,
        { hasUncommittedChanges },
        language,
      ),
    [diffCommits, hasUncommittedChanges, language],
  );

  const onGitDiffSelectionChange = useCallback(
    (value: string) => {
      setSelectedGitDiffSelection(
        value === ALL_GIT_DIFF_SELECTION ? null : value,
      );
    },
    [setSelectedGitDiffSelection],
  );

  return {
    gitDiffFilters,
    setGitDiffFilters,
    gitDiffFileFilter,
    gitDiffTarget,
    gitDiffSelectOptions,
    gitDiffSelectValue,
    onGitDiffSelectionChange,
    setGitDiffFileFilter,
  };
}
