import {
  DiffLanguageContext,
  useDiffLanguage,
} from "@pult/shared-ui/git-diff/files-view";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import {
  experimental_useFixedTabTarget as useFixedTabTarget,
  experimental_useTabVisible as useTabVisible,
  experimental_useUiPreference as useUiPreference,
  usePultNavigate,
  type ExperimentalThreadTabProps,
} from "@pult/plugin-sdk/app";
import { Button } from "@pult/shared-ui/button";
import { EmptyStatePanel } from "@pult/shared-ui/empty-state";
import { useMeasuredValue } from "@pult/shared-ui/hooks/use-measured-value";
import type { DiffPresentation } from "@pult/shared-ui/git-diff/renderers";
import type {
  DiffFileEntry,
  ThreadRepository,
  WorkspaceCommitSummary,
  WorkspaceDiffTarget,
} from "../../contract.js";
import { GIT_DIFF_TAB_REFERENCE } from "../diff-tab-target.js";
import { useMergeBase } from "../merge-base.js";
import { useGitStatus, useWorkspacePath } from "../queries.js";
import { gitFileTarget } from "../file-target.js";
import { useThreadGitWorkspace } from "../thread-workspace.js";
import { RepositoryPicker } from "./RepositoryPicker.js";
import {
  useSelectedMergeRequest,
  type SelectedMergeRequest,
} from "../merge-requests.js";
import { MergeRequestDiffPanel } from "./MergeRequestDiffPanel.js";
import { MergeRequestLink } from "./MergeRequestLink.js";
import {
  diffExtensionCounts,
  filterDiffFiles,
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

function DiffLoadingNotice({
  requested,
  shown,
  commits,
}: {
  requested: WorkspaceDiffTarget;
  shown: WorkspaceDiffTarget;
  commits: readonly WorkspaceCommitSummary[];
}) {
  const ru = useDiffLanguage() === "ru";
  function label(target: WorkspaceDiffTarget) {
    switch (target.type) {
      case "commit":
        return (
          commits.find((commit) => commit.sha === target.sha)?.shortSha ??
          target.sha
        );
      case "uncommitted":
        return ru ? "Вне коммитов" : "Uncommitted changes";
      case "branch_committed":
        return ru
          ? `В коммитах относительно ${target.mergeBaseBranch}`
          : `Committed changes against ${target.mergeBaseBranch}`;
      case "all":
        return ru
          ? `Все изменения относительно ${target.mergeBaseBranch}`
          : `All changes against ${target.mergeBaseBranch}`;
    }
  }
  const next = label(requested);
  const previous = label(shown);
  return (
    <div
      role="status"
      className="shrink-0 break-words px-4 pb-2 text-xs text-muted-foreground"
    >
      {next === previous
        ? ru
          ? `Обновляем сравнение «${next}»…`
          : `Updating diff for “${next}”…`
        : ru
          ? `Загружаем «${next}»… Показаны файлы из «${previous}».`
          : `Loading “${next}”… Showing files from “${previous}”.`}
    </div>
  );
}

function NoRepository() {
  const ru = useDiffLanguage() === "ru";
  return (
    <EmptyStatePanel role="status" className="m-4 rounded-lg text-center">
      {ru
        ? "Открой тред в Git-репозитории или добавь в него ссылку на merge request GitLab, чтобы увидеть изменения."
        : "Open a thread in a Git repository or add a GitLab merge request link to this thread to see changes."}
    </EmptyStatePanel>
  );
}

function MergeRequestOnlyDiffTab({
  threadId,
  mergeRequests,
}: {
  threadId: string;
  mergeRequests: SelectedMergeRequest;
}) {
  const isLive = useTabVisible();
  const navigate = usePultNavigate();
  const [overflow] = useGitDiffLineOverflowModePreference();
  const presentation = useMemo<DiffPresentation>(
    () => ({ view: "unified", overflow, showLineNumbers: true }),
    [overflow],
  );
  const mergeRequest = mergeRequests.mergeRequest;
  if (mergeRequest === null || mergeRequests.providerId === null)
    return <NoRepository />;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className={DIFF_TOOLBAR_CHROME_CLASS}>
        <RepositoryPicker
          repository={null}
          repositories={[]}
          mergeRequests={mergeRequests.mergeRequests}
          mergeRequest={mergeRequest}
          action={
            <MergeRequestLink
              mergeRequest={mergeRequest}
              onOpen={navigate.openUrl}
            />
          }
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

export function DiffTab(props: ExperimentalThreadTabProps) {
  const language = useUiPreference("appearance.language");
  return (
    <DiffLanguageContext.Provider value={language}>
      <DiffTabContent {...props} />
    </DiffLanguageContext.Provider>
  );
}

function DiffTabContent({ threadId, environment }: ExperimentalThreadTabProps) {
  const workspace = useThreadGitWorkspace(threadId, environment, {
    withoutEnvironment: true,
  });
  const repository =
    workspace.kind === "repository" ? workspace.repository : null;
  const mergeRequests = useSelectedMergeRequest(
    threadId,
    repository?.path ?? null,
  );
  if (workspace.workspaceId === null) {
    return workspace.kind === "none" ? (
      <MergeRequestOnlyDiffTab
        threadId={threadId}
        mergeRequests={mergeRequests}
      />
    ) : (
      <GitDiffLoadingSkeleton />
    );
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
          onPickMergeRequest={(entry) =>
            mergeRequests.selectMergeRequest(entry)
          }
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
  const ru = useDiffLanguage() === "ru";
  const status = useGitStatus(environmentId);
  if (status.workspace !== undefined) {
    return (
      <EnvironmentDiffTab
        threadId={threadId}
        environmentId={environmentId}
        repository={repository}
        mergeRequests={mergeRequests}
      />
    );
  }
  if (status.result?.outcome === "not_applicable") return <NoRepository />;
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
          {ru ? "Повторить" : "Retry"}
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
}: {
  threadId: string;
  environmentId: string;
  repository: ThreadRepository | null;
  mergeRequests: SelectedMergeRequest;
}) {
  const ru = useDiffLanguage() === "ru";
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

  const hasLocalTarget =
    pendingScrollPath !== null || pendingCommitSha !== null;
  const setMergeRequestView = mergeRequests.setView;
  useLayoutEffect(() => {
    if (hasLocalTarget) setMergeRequestView("local");
  }, [hasLocalTarget, setMergeRequestView]);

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

  const panelId = JSON.stringify([threadId, environmentId]);
  const {
    gitDiffFilters,
    setGitDiffFilters,
    gitDiffFileFilter,
    gitDiffTarget,
    gitDiffSelectOptions,
    gitDiffSelectValue,
    onGitDiffSelectionChange,
    setGitDiffFileFilter,
  } = useGitDiffPanelState({
    panelId,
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
  const mergeRequestLink =
    selectedMergeRequest === null ? null : (
      <MergeRequestLink
        mergeRequest={selectedMergeRequest}
        onOpen={navigate.openUrl}
      />
    );
  const showInheritedDiff =
    mergeRequests.view === "auto" &&
    status.workspace?.allChanges.fileCount === 0 &&
    gitDiffSelectValue === ALL_GIT_DIFF_SELECTION;
  const showsMergeRequest =
    !hasLocalTarget &&
    (mergeRequests.view === "merge_request" || showInheritedDiff) &&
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
              label: ru
                ? `Merge request: ${selectedMergeRequest.title}`
                : `Merge request: ${selectedMergeRequest.title}`,
              monoPrefix: `!${selectedMergeRequest.iid}`,
            },
          ],
    [gitDiffSelectOptions, selectedMergeRequest, ru],
  );
  const selectionValue = showsMergeRequest
    ? MERGE_REQUEST_GIT_DIFF_SELECTION
    : gitDiffSelectValue;
  const changeSelection = useCallback(
    (value: string) => {
      if (hasLocalTarget) clearPendingIntent();
      if (value === MERGE_REQUEST_GIT_DIFF_SELECTION) {
        setMergeRequestView("merge_request");
        return;
      }
      if (showsMergeRequest) setMergeRequestView("local");
      onGitDiffSelectionChange(value);
    },
    [
      clearPendingIntent,
      hasLocalTarget,
      onGitDiffSelectionChange,
      setMergeRequestView,
      showsMergeRequest,
    ],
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
  const isDiffFilesLoading = filesQuery.isLoading || filesQuery.isPlaceholder;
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
        panelId,
        mergeBaseRef: diffMergeBaseRef,
        target: shownTarget,
      }),
    [diffMergeBaseRef, panelId, shownTarget],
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
            mergeRequestLink={mergeRequestLink}
            selectionValue={selectionValue}
            selectionOptions={selectionOptions}
            onSelectionChange={changeSelection}
          />
        ) : (
          <GitDiffToolbar
            mergeRequestLink={mergeRequestLink}
            selectionValue={selectionValue}
            selectionOptions={selectionOptions}
            onSelectionChange={changeSelection}
            isSelectorDisabled={
              filesQuery.isLoading || gitDiffTarget === undefined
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
            {filesQuery.isPlaceholder && gitDiffTarget && shownTarget ? (
              <DiffLoadingNotice
                requested={gitDiffTarget}
                shown={shownTarget}
                commits={status.workspace?.mergeBase?.commits ?? []}
              />
            ) : null}
            <GitDiffTabContent
              environmentId={environmentId}
              target={shownTarget}
              diffIdentity={diffIdentity}
              files={{
                result: diffFilesResponse,
                error: filesQuery.error,
                isLoading: filesQuery.isLoading,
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
