import { useThreadGitWorkspace } from "../thread-workspace.js";
import { useMemo } from "react";
import {
  experimental_DetailRow as DetailRow,
  type ExperimentalThreadInfoProps,
} from "@pult/plugin-sdk/app";
import { BranchPicker } from "@pult/shared-ui/branch-picker";
import { CopyableInlineLabelView } from "@pult/shared-ui/copy-button";
import { useSdkClipboardCopy } from "@pult/shared-ui/sdk-clipboard-copy";
import {
  getGitStatusDisplay,
  SquashMergeInfo,
} from "../git-status-display.js";
import { Icon } from "@pult/shared-ui/icon";
import {
  getMergeBaseBranchCandidateGroups,
} from "../merge-base-branch-candidates";
import {
  formatWorkspaceCheckoutDisplay,
} from "@pult/shared-ui/lib/workspace-checkout-display";
import { Tooltip, TooltipContent, TooltipTrigger } from "@pult/shared-ui/tooltip";
import {
  useMergeBase,
  type MergeBaseState,
} from "../merge-base.js";
import { useGitStatus } from "../queries.js";
import { repositoryLabel } from "../diff/RepositoryPicker.js";
import type {
  WorkspaceResolutionFailure,
} from "pult-environment-provider-host/git-types";
import type { WorkspaceStatus } from "../../contract.js";

function CopyableValue({
  text,
  label,
  title,
  successMessage,
  errorMessage,
  children,
}: {
  text: string;
  label: string;
  title: string;
  successMessage: string;
  errorMessage: string;
  children: string;
}) {
  const { copied, copy } = useSdkClipboardCopy({
    text,
    successMessage,
    errorMessage,
  });
  return (
    <CopyableInlineLabelView
      text={text}
      label={label}
      title={title}
      copied={copied}
      onCopy={() => void copy()}
    >
      {children}
    </CopyableInlineLabelView>
  );
}

export function RepositoryInfoRow({
  threadId,
  environment,
}: ExperimentalThreadInfoProps) {
  const ru = document.documentElement.lang === "ru";
  const workspace = useThreadGitWorkspace(threadId, environment);
  if (workspace.kind !== "repository") return null;
  const { repository } = workspace;
  return (
    <DetailRow
      icon={repository.isWorktree ? "GitBranch" : "FolderOpen"}
      label={ru ? "Репозиторий" : "Repository"}
    >
      <span className="block truncate">
        <CopyableValue
          text={repository.path}
          label={ru ? "Скопировать путь к репозиторию" : "Copy repository path"}
          title={repository.path}
          successMessage={ru ? "Путь к репозиторию скопирован" : "Repository path copied"}
          errorMessage={ru ? "Не удалось скопировать путь к репозиторию" : "Failed to copy repository path"}
        >
          {repositoryLabel(repository)}
        </CopyableValue>
      </span>
    </DetailRow>
  );
}

export function BranchInfoRow({
  threadId,
  environment,
}: ExperimentalThreadInfoProps) {
  const { workspaceId } = useThreadGitWorkspace(threadId, environment);
  const { workspace } = useGitStatus(workspaceId);
  return workspace === undefined ? null : <BranchRowView workspace={workspace} />;
}

export function BranchRowView({ workspace }: { workspace: WorkspaceStatus }) {
  const ru = document.documentElement.lang === "ru";
  const isBranch = workspace.checkout.kind === "branch";
  const display = formatWorkspaceCheckoutDisplay({
    checkout: workspace.checkout,
  });
  return (
    <DetailRow icon="GitBranch" label={ru && display.rowLabel === "Branch" ? "Ветка" : display.rowLabel}>
      {display.copyValue !== null ? (
        <span className="block truncate">
          <CopyableValue
            text={display.copyValue}
            label={
              ru
                ? isBranch
                  ? "Скопировать имя ветки"
                  : "Скопировать SHA коммита"
                : (display.copyLabel ?? "Copy checkout value")
            }
            title={display.title}
            successMessage={
              ru
                ? isBranch
                  ? "Имя ветки скопировано"
                  : "SHA коммита скопирован"
                : (display.copySuccessMessage ?? "Value copied")
            }
            errorMessage={
              ru
                ? isBranch
                  ? "Не удалось скопировать имя ветки"
                  : "Не удалось скопировать SHA коммита"
                : (display.copyErrorMessage ?? "Failed to copy value")
            }
          >
            {display.label}
          </CopyableValue>
        </span>
      ) : (
        <span className="block truncate" title={display.title}>
          {display.label}
        </span>
      )}
    </DetailRow>
  );
}

export function MergeBaseInfoRow({
  threadId,
  environment,
}: ExperimentalThreadInfoProps) {
  const environmentId = useThreadGitWorkspace(threadId, environment).workspaceId;
  const { workspace } = useGitStatus(environmentId);
  const mergeBase = useMergeBase(environmentId, workspace);
  return <MergeBaseRowView workspace={workspace} mergeBase={mergeBase} />;
}

export function MergeBaseRowView({
  workspace,
  mergeBase,
  defaultOpen,
}: {
  workspace: WorkspaceStatus | undefined;
  mergeBase: MergeBaseState;
  defaultOpen?: boolean;
}) {
  const displayedBranch =
    mergeBase.effectiveMergeBaseBranch ?? workspace?.branch.defaultBranch;
  const candidates = useMemo(
    () =>
      getMergeBaseBranchCandidateGroups({
        mergeBaseBranch: displayedBranch,
        mergeBaseBranchRef: mergeBase.selectedBranchRef,
        mergeBaseBranchOptions: mergeBase.options,
        remoteMergeBaseBranchOptions: mergeBase.remoteOptions,
      }),
    [
      displayedBranch,
      mergeBase.options,
      mergeBase.remoteOptions,
      mergeBase.selectedBranchRef,
    ],
  );
  const isOnDefaultBranch =
    workspace?.branch.currentBranch != null &&
    workspace.branch.currentBranch === workspace.branch.defaultBranch;
  if (!displayedBranch || isOnDefaultBranch) return null;
  const canRequestOptions = !mergeBase.optionsLoaded;
  const canSelect =
    canRequestOptions ||
    mergeBase.optionsLoading ||
    candidates.options.length > 0 ||
    candidates.remoteOptions.length > 0;
  return (
    <DetailRow icon="GitMerge" label="Merge base">
      {canSelect ? (
        <BranchPicker
          value={displayedBranch}
          options={candidates.options}
          remoteOptions={candidates.remoteOptions}
          variant="minimal"
          emphasizeTriggerValue={false}
          loading={mergeBase.optionsLoading || canRequestOptions}
          onChange={mergeBase.onChange}
          onOpenChange={mergeBase.onPickerOpenChange}
          onSearchQueryChange={mergeBase.onSearchQueryChange}
          defaultOpen={defaultOpen}
          className="max-w-full"
        />
      ) : (
        <span className="min-w-0 truncate">{displayedBranch}</span>
      )}
    </DetailRow>
  );
}

export function formatBranchComparison({
  aheadCount,
  behindCount,
  baseBranch,
  ru = false,
}: {
  aheadCount: number;
  behindCount: number;
  baseBranch: string;
  ru?: boolean;
}): string {
  if (ru) {
    if (aheadCount > 0 && behindCount > 0) {
      return `Впереди ${baseBranch} на ${aheadCount}, позади на ${behindCount}`;
    }
    if (aheadCount > 0) return `Впереди ${baseBranch} на ${aheadCount}`;
    if (behindCount > 0) return `Позади ${baseBranch} на ${behindCount}`;
    return `Вровень с ${baseBranch}`;
  }
  if (aheadCount > 0 && behindCount > 0) {
    return `${aheadCount} ahead, ${behindCount} behind ${baseBranch}`;
  }
  if (aheadCount > 0) return `${aheadCount} ahead of ${baseBranch}`;
  if (behindCount > 0) return `${behindCount} behind ${baseBranch}`;
  return `Even with ${baseBranch}`;
}

export function GitStatusInfoRow(props: ExperimentalThreadInfoProps) {
  const { workspaceId } = useThreadGitWorkspace(
    props.threadId,
    props.environment,
  );
  const { workspace, failure, errorMessage } = useGitStatus(workspaceId);
  return (
    <GitStatusRowView
      workspace={workspace}
      failure={failure}
      errorMessage={errorMessage}
    />
  );
}

export function GitStatusRowView({
  workspace,
  failure,
  errorMessage,
}: {
  workspace: WorkspaceStatus | undefined;
  failure: WorkspaceResolutionFailure | undefined;
  errorMessage: string | null;
}) {
  const ru = document.documentElement.lang === "ru";
  if (
    workspace === undefined &&
    failure === undefined &&
    errorMessage === null
  ) {
    return null;
  }
  if (workspace !== undefined) {
    const mergeBase = workspace.mergeBase;
    if (!mergeBase?.mergeBaseBranch) return null;
    const refreshFailure = errorMessage
      ? ru
        ? `Не удалось обновить: ${getGitStatusDisplay(undefined, {
            errorMessage,
          }).summary.replace(/\.$/, "")}. Показан последний известный статус.`
        : `Couldn't refresh: ${getGitStatusDisplay(undefined, {
            errorMessage,
          }).summary.replace(/\.$/, "")}. Showing the last known status.`
      : null;
    return (
      <DetailRow icon="FileDiff" label={ru ? "Статус Git" : "Git status"}>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="block min-w-0 truncate text-foreground">
            {formatBranchComparison({
              aheadCount: mergeBase.aheadCount,
              behindCount: mergeBase.behindCount,
              baseBranch: mergeBase.mergeBaseBranch,
              ru,
            })}
          </span>
          {refreshFailure ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  role="img"
                  aria-label={refreshFailure}
                  className="flex shrink-0 items-center"
                >
                  <Icon
                    name="AlertTriangle"
                    className="size-3 text-warning"
                    aria-hidden
                  />
                </span>
              </TooltipTrigger>
              <TooltipContent>{refreshFailure}</TooltipContent>
            </Tooltip>
          ) : null}
          {!mergeBase.squashMergeCheckComplete ? <SquashMergeInfo /> : null}
        </span>
      </DetailRow>
    );
  }
  const display = getGitStatusDisplay(undefined, {
    errorMessage,
    ...(failure === undefined ? {} : { workspaceUnavailable: failure }),
  });
  return (
    <DetailRow icon="FileDiff" label={ru ? "Статус Git" : "Git status"} align="start">
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon
          name="AlertTriangle"
          className="size-3 shrink-0 text-warning"
          aria-hidden
        />
        <span
          className="min-w-0 truncate text-foreground"
          title={display.summary}
        >
          {display.summary.replace(/\.$/, "")}
        </span>
      </span>
    </DetailRow>
  );
}
