import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  experimental_useFixedTabTarget as useFixedTabTarget,
  experimental_useTabVisible as useTabVisible,
  usePultNavigate,
  type ExperimentalThreadTabProps,
} from "@pult/plugin-sdk/app";
import { Button } from "@pult/shared-ui/button";
import { EmptyStatePanel } from "@pult/shared-ui/empty-state";
import { useMeasuredValue } from "@pult/shared-ui/hooks/use-measured-value";
import type { DiffPresentation } from "@pult/shared-ui/git-diff/renderers";
import type { DiffFileEntry, ThreadRepository } from "../../contract.js";
import { GIT_DIFF_TAB_REFERENCE } from "../diff-tab-target.js";
import { useMergeBase } from "../merge-base.js";
import { useGitStatus, useWorkspacePath } from "../queries.js";
import { gitFileTarget } from "../file-target.js";
import { useThreadGitWorkspace } from "../thread-workspace.js";
import { RepositoryPicker } from "./RepositoryPicker.js";
import {
  useSelectedMergeRequest,
  useThreadMergeRequests,
  type SelectedMergeRequest,
} from "../merge-requests.js";
import { MergeRequestDiffPanel } from "./MergeRequestDiffPanel.js";
import {
  DEFAULT_DIFF_FILE_FILTERS,
  diffExtensionCounts,
  filterDiffFiles,
  type DiffFileFilters,
} from "@pult/shared-ui/git-diff/file-filters";
import { useDiffFiles, useDiffViewedRevisions } from "./diff-data.js";
import {
  summarizeDiffFileEntries,
  useSetDiffFilesCollapsed,
} from "@pult/shared-ui/git-diff/files-store";
import {
  useGitDiffIgnoreWhitespacePreference,
  useGitDiffLineOverflowModePreference,
} from "./git-diff-view-preferences.js";
import {
  ALL_GIT_DIFF_SELECTION,
  MERGE_REQUEST_GIT_DIFF_SELECTION,
  buildGitDiffIdentity,
} from "./gitDiffPanelHelpers.js";
import { GitDiffToolbar, MergeRequestDiffToolbar } from "./GitDiffToolbar.js";
import {
  GitDiffLoadingSkeleton,
  GitDiffTabContent,
} from "./GitDiffTabContent.js";
import { DIFF_TOOLBAR_CHROME_CLASS } from "./panel-chrome.js";
import { useGitDiffPanelState } from "./useGitDiffPanelState.js";
import { useResponsiveGitDiffPanelDisplay } from "./useResponsiveGitDiffPanelDisplay.js";
import { DiffReviewBar } from "./review/DiffReviewBar.js";
import { DiffReviewProvider } from "./review/diff-review-context.js";

const EMPTY_DIFF_FILES: readonly DiffFileEntry[] = [];

function readBorderBoxWidth(element: HTMLElement): number {
  return element.getBoundingClientRect().width;
}

export function useDiffTabVisible({
  threadId,
  environment,
}: ExperimentalThreadTabProps): boolean {
  const workspace = useThreadGitWorkspace(threadId, environment);
  const hasWorkspace =
    workspace.kind === "environment" || workspace.kind === "repository";
  const { mergeRequests } = useThreadMergeRequests(
    threadId,
    !hasWorkspace && workspace.kind === "none",
  );
  return hasWorkspace || mergeRequests.length > 0;
}

function MergeRequestOnlyDiffTab({
  threadId,
  mergeRequests,
}: {
  threadId: string;
  mergeRequests: SelectedMergeRequest;
}) {
  const isLive = useTabVisible();
  const [overflow] = useGitDiffLineOverflowModePreference();
  const presentation = useMemo<DiffPresentation>(
    () => ({ view: "unified", overflow, showLineNumbers: true }),
    [overflow],
  );
  const mergeRequest = mergeRequests.mergeRequest;
  if (mergeRequest === null || mergeRequests.providerId === null) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className={DIFF_TOOLBAR_CHROME_CLASS}>
        <RepositoryPicker
          repository={null}
          repositories={[]}
          mergeRequests={mergeRequests.mergeRequests}
          mergeRequest={mergeRequest}
          onPick={() => undefined}
          onPickMergeRequest={(entry) =>
            mergeRequests.selectMergeRequest(entry, "merge_request")
          }
        />
      </div>
      <MergeRequestDiffPanel
        threadId={threadId}
        providerId={mergeRequests.providerId}
        mergeRequest={mergeRequest}
        presentation={presentation}
        isLive={isLive}
      />
      <DiffReviewBar threadId={threadId} environmentId={null} />
    </div>
  );
}

const diffFiltersByEnvironment = new Map<string, DiffFileFilters>();

export function DiffTab({ threadId, environment }: ExperimentalThreadTabProps) {
  const workspace = useThreadGitWorkspace(threadId, environment);
  const repository = workspace.kind === "repository" ? workspace.repository : null;
  const mergeRequests = useSelectedMergeRequest(
    threadId,
    repository?.path ?? null,
    workspace.workspaceId !== null,
  );
  if (workspace.workspaceId === null) {
    return workspace.kind === "none" ? (
      <MergeRequestOnlyDiffTab
        threadId={threadId}
        mergeRequests={mergeRequests}
      />
    ) : null;
  }
  const gate = (
    <EnvironmentDiffTabGate
      key={workspace.workspaceId}
      threadId={threadId}
      environmentId={workspace.workspaceId}
      repository={repository}
      mergeRequests={mergeRequests}
    />
  );
  const showPicker =
    workspace.kind === "repository" || mergeRequests.mergeRequests.length > 1;
  if (!showPicker) return gate;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className={DIFF_TOOLBAR_CHROME_CLASS}>
        <RepositoryPicker
          repository={repository}
          repositories={
            workspace.kind === "repository" ? workspace.repositories : []
          }
          mergeRequests={mergeRequests.mergeRequests}
          mergeRequest={mergeRequests.mergeRequest}
          onPick={
            workspace.kind === "repository" ? workspace.pick : () => undefined
          }
          onPickMergeRequest={(entry) => mergeRequests.selectMergeRequest(entry)}
        />
      </div>
      {gate}
    </div>
  );
}

function EnvironmentDiffTabGate({
  threadId,
  environmentId,
  repository,
  mergeRequests,
}: {
  threadId: string;
  environmentId: string;
  repository: ThreadRepository | null;
  mergeRequests: SelectedMergeRequest;
}) {
  const status = useGitStatus(environmentId);
  const [gitDiffFilters, setGitDiffFilters] = useState(
    () =>
      diffFiltersByEnvironment.get(environmentId) ?? DEFAULT_DIFF_FILE_FILTERS,
  );
  const changeGitDiffFilters = useCallback(
    (filters: DiffFileFilters) => {
      diffFiltersByEnvironment.set(environmentId, filters);
      setGitDiffFilters(filters);
    },
    [environmentId],
  );
  if (status.workspace !== undefined) {
    return (
      <EnvironmentDiffTab
        threadId={threadId}
        environmentId={environmentId}
        repository={repository}
        mergeRequests={mergeRequests}
        gitDiffFilters={gitDiffFilters}
        onGitDiffFiltersChange={changeGitDiffFilters}
      />
    );
  }
  if (status.result?.outcome === "not_applicable") return null;
  const message =
    status.errorMessage ??
    (status.failure === undefined ? null : status.failure.message);
  if (message === null) return <GitDiffLoadingSkeleton />;
  return (
    <EmptyStatePanel className="m-4 rounded-lg" role="status">
      <div className="flex flex-col items-center gap-3 text-center">
        <span>{message}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={status.retry}
        >
          Retry
        </Button>
      </div>
    </EmptyStatePanel>
  );
}

function EnvironmentDiffTab({
  threadId,
  environmentId,
  repository,
  mergeRequests,
  gitDiffFilters,
  onGitDiffFiltersChange: setGitDiffFilters,
}: {
  threadId: string;
  environmentId: string;
  repository: ThreadRepository | null;
  mergeRequests: SelectedMergeRequest;
  gitDiffFilters: DiffFileFilters;
  onGitDiffFiltersChange: (filters: DiffFileFilters) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null!);
  const width = useMeasuredValue<HTMLDivElement, number | undefined>(
    rootRef,
    readBorderBoxWidth,
    undefined,
  );
  const { gitDiffDisplayMode, handleGitDiffDisplayModeChange } =
    useResponsiveGitDiffPanelDisplay(width);
  const navigate = usePultNavigate();
  const status = useGitStatus(environmentId);
  const isLive = useTabVisible();
  const workspacePath = useWorkspacePath(environmentId);
  const mergeBase = useMergeBase(environmentId, status.workspace, {
    loadOptions: isLive,
  });
  const requestedMergeBaseBranch = mergeBase.effectiveMergeBaseBranch;
  const tabTarget = useFixedTabTarget(GIT_DIFF_TAB_REFERENCE);
  const clearTabTarget = tabTarget?.clear;
  const clearPendingIntent = useCallback(() => {
    clearTabTarget?.();
  }, [clearTabTarget]);
  const pendingScrollPath =
    tabTarget?.target.kind === "file" ? tabTarget.target.path : null;
  const pendingCommitSha =
    tabTarget?.target.kind === "commit" ? tabTarget.target.sha : null;

  const openFileInEditor = useCallback(
    (path: string) => {
      navigate.experimental_openFileExternally({
        target: gitFileTarget(environmentId, path),
        location: null,
      });
    },
    [environmentId, navigate],
  );
  const openFilePreview = useCallback(
    (path: string) => {
      navigate.experimental_openFilePreview({
        target: gitFileTarget(environmentId, path),
        location: null,
      });
    },
    [environmentId, navigate],
  );

  const {
    gitDiffFileFilter,
    gitDiffTarget,
    gitDiffSelectOptions,
    gitDiffSelectValue,
    onGitDiffSelectionChange,
    setGitDiffFileFilter,
  } = useGitDiffPanelState({
    environmentId,
    requestedMergeBaseBranch,
    workspaceStatus: status.workspace,
    pendingScrollPath,
    pendingCommitSha,
    pendingSequence: tabTarget?.sequence ?? null,
    onClearPendingIntent: clearPendingIntent,
  });
  const [gitDiffIgnoreWhitespace, setGitDiffIgnoreWhitespace] =
    useGitDiffIgnoreWhitespacePreference();
  const selectedMergeRequest = mergeRequests.mergeRequest;
  const showsMergeRequest =
    mergeRequests.view === "merge_request" &&
    selectedMergeRequest !== null &&
    mergeRequests.providerId !== null;
  const selectionOptions = useMemo(
    () =>
      selectedMergeRequest === null
        ? gitDiffSelectOptions
        : [
            ...gitDiffSelectOptions,
            {
              value: MERGE_REQUEST_GIT_DIFF_SELECTION,
              label: `Merge request: ${selectedMergeRequest.title}`,
              monoPrefix: `!${selectedMergeRequest.iid}`,
            },
          ],
    [gitDiffSelectOptions, selectedMergeRequest],
  );
  const selectionValue = showsMergeRequest
    ? MERGE_REQUEST_GIT_DIFF_SELECTION
    : gitDiffSelectValue;
  const setMergeRequestView = mergeRequests.setView;
  const changeSelection = useCallback(
    (value: string) => {
      if (value === MERGE_REQUEST_GIT_DIFF_SELECTION) {
        setMergeRequestView("merge_request");
        return;
      }
      if (showsMergeRequest) setMergeRequestView("local");
      onGitDiffSelectionChange(value);
    },
    [onGitDiffSelectionChange, setMergeRequestView, showsMergeRequest],
  );
  const filesQuery = useDiffFiles({
    environmentId,
    target: gitDiffTarget,
    ignoreWhitespace: gitDiffIgnoreWhitespace,
    enabled: isLive && !showsMergeRequest,
  });
  const shownFiles = filesQuery.shown;
  const isPendingPathSettled =
    pendingScrollPath !== null &&
    isLive &&
    gitDiffSelectValue === ALL_GIT_DIFF_SELECTION &&
    !filesQuery.isFetching &&
    !filesQuery.isPlaceholder &&
    shownFiles !== null &&
    shownFiles.target === gitDiffTarget;
  useEffect(() => {
    if (!isPendingPathSettled || pendingScrollPath === null || !shownFiles) {
      return;
    }
    const result = shownFiles.result;
    if (result.outcome === "unavailable") return;
    if (
      result.outcome === "available" &&
      result.files.some((file) => file.path === pendingScrollPath)
    ) {
      return;
    }
    clearPendingIntent();
    openFilePreview(pendingScrollPath);
  }, [
    clearPendingIntent,
    isPendingPathSettled,
    openFilePreview,
    pendingScrollPath,
    shownFiles,
  ]);
  const diffFilesResponse = filesQuery.shown?.result;
  const shownTarget = filesQuery.shown?.target ?? gitDiffTarget;
  const shownIgnoreWhitespace =
    filesQuery.shown?.ignoreWhitespace ?? gitDiffIgnoreWhitespace;
  const isDiffFilesLoading = filesQuery.isLoading;
  const diffFiles =
    diffFilesResponse?.outcome === "available"
      ? diffFilesResponse.files
      : EMPTY_DIFF_FILES;
  const diffMergeBaseRef =
    diffFilesResponse?.outcome === "available"
      ? diffFilesResponse.mergeBaseRef
      : null;
  const isGitDiffTruncated =
    diffFilesResponse?.outcome === "available" && diffFilesResponse.truncated;
  const diffIdentity = useMemo(
    () =>
      buildGitDiffIdentity({
        environmentId,
        mergeBaseRef: diffMergeBaseRef,
        target: shownTarget,
      }),
    [diffMergeBaseRef, environmentId, shownTarget],
  );
  const diffPaths = useMemo(
    () => diffFiles.map((file) => file.path),
    [diffFiles],
  );
  const { viewedRevisionByPath } = useDiffViewedRevisions({
    environmentId,
    target: shownTarget,
    paths: diffPaths,
    enabled: isLive && !showsMergeRequest,
  });
  const extensionCounts = useMemo(
    () => diffExtensionCounts(diffFiles),
    [diffFiles],
  );
  const filteredDiffFiles = useMemo(
    () =>
      filterDiffFiles(
        diffFiles,
        gitDiffFileFilter,
        gitDiffFilters,
        viewedRevisionByPath,
      ),
    [diffFiles, gitDiffFileFilter, gitDiffFilters, viewedRevisionByPath],
  );
  const gitDiffStats = useMemo(
    () => summarizeDiffFileEntries(filteredDiffFiles),
    [filteredDiffFiles],
  );
  const setAllCollapsed = useSetDiffFilesCollapsed(diffIdentity, diffFiles);
  const [gitDiffLineOverflowMode, setGitDiffLineOverflowMode] =
    useGitDiffLineOverflowModePreference();
  const gitDiffPresentation = useMemo<DiffPresentation>(
    () => ({
      view: gitDiffDisplayMode,
      overflow: gitDiffLineOverflowMode,
      showLineNumbers: true,
    }),
    [gitDiffDisplayMode, gitDiffLineOverflowMode],
  );

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className={DIFF_TOOLBAR_CHROME_CLASS}>
        {showsMergeRequest ? (
          <MergeRequestDiffToolbar
            selectionValue={selectionValue}
            selectionOptions={selectionOptions}
            onSelectionChange={changeSelection}
          />
        ) : (
          <GitDiffToolbar
            selectionValue={selectionValue}
            selectionOptions={selectionOptions}
            onSelectionChange={changeSelection}
            isSelectorDisabled={
              isDiffFilesLoading || gitDiffTarget === undefined
            }
            stats={gitDiffStats}
            isStatsLoading={isDiffFilesLoading || gitDiffTarget === undefined}
            totalFilesCount={diffFiles.length}
            isTruncated={isGitDiffTruncated}
            fileFilter={gitDiffFileFilter}
            filters={gitDiffFilters}
            onFiltersChange={setGitDiffFilters}
            extensionCounts={extensionCounts}
            onFileFilterChange={setGitDiffFileFilter}
            isCollapseAllDisabled={diffFiles.length === 0 || isDiffFilesLoading}
            collapseAllDisabledReason={
              !isDiffFilesLoading && diffFiles.length === 0
                ? "No changes"
                : null
            }
            onSetAllCollapsed={setAllCollapsed}
            displayMode={gitDiffDisplayMode}
            onDisplayModeChange={handleGitDiffDisplayModeChange}
            lineOverflowMode={gitDiffLineOverflowMode}
            onLineOverflowModeChange={setGitDiffLineOverflowMode}
            ignoreWhitespace={gitDiffIgnoreWhitespace}
            onIgnoreWhitespaceChange={setGitDiffIgnoreWhitespace}
          />
        )}
      </div>
      {showsMergeRequest && mergeRequests.providerId !== null ? (
        <MergeRequestDiffPanel
          threadId={threadId}
          providerId={mergeRequests.providerId}
          mergeRequest={selectedMergeRequest}
          presentation={gitDiffPresentation}
          isLive={isLive}
        />
      ) : (
        <DiffReviewProvider
          threadId={threadId}
          repositoryPath={repository?.path ?? null}
        >
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <GitDiffTabContent
              environmentId={environmentId}
              target={shownTarget}
              diffIdentity={diffIdentity}
              files={{
                result: diffFilesResponse,
                error: filesQuery.error,
                isLoading: isDiffFilesLoading,
                isPlaceholder: filesQuery.isPlaceholder,
              }}
              gitDiffPresentation={gitDiffPresentation}
              ignoreWhitespace={shownIgnoreWhitespace}
              isLive={isLive}
              fileFilter={gitDiffFileFilter}
              onFileFilterChange={setGitDiffFileFilter}
              filters={gitDiffFilters}
              onClearPendingGitDiffIntent={clearPendingIntent}
              onOpenFileInEditor={
                workspacePath === null ? undefined : openFileInEditor
              }
              onOpenFilePreview={openFilePreview}
              pendingGitDiffScrollPath={pendingScrollPath}
              workspaceRootPath={workspacePath}
            />
          </div>
        </DiffReviewProvider>
      )}
      <DiffReviewBar
        threadId={threadId}
        environmentId={repository?.environmentId ?? environmentId}
      />
    </div>
  );
}
