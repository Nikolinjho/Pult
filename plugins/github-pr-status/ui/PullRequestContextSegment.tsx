import {
  forwardRef,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  experimental_useThreadContextKind,
  experimental_useUiPreference as useUiPreference,
  usePultNavigate,
  useSettings,
  type ExperimentalThreadContextSegmentInput,
  type ExperimentalThreadContextSegmentProps,
  type ExperimentalThreadContextSegmentReference,
} from "@pult/plugin-sdk/app";
import { CONTEXT_CARD_SEGMENT_CLASS } from "@pult/shared-ui/chrome-style-tokens";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  BannerActionSlot,
  PROMPT_BANNER_ACTION_SEGMENT_CLASS,
  PromptBannerActionButton,
} from "@pult/shared-ui/prompt-banner-actions";
import {
  SHOW_PULL_REQUEST_SETTING,
  type PullRequest,
  type PullRequestMergeMethod,
} from "../contract";
import {
  describePullRequestStatus,
  getPullRequestGithubCheckStatus,
  getPullRequestNextStep,
  isPullRequestAutoMergeOn,
  PULL_REQUEST_STATE_DISPLAY,
} from "./display";
import { PullRequestNextStepLabel } from "./PullRequestNextStepLabel";
import { PullRequestStatusPill } from "./PullRequestStatusPill";
import { useEnvironmentPullRequest, usePullRequestActions } from "./queries";

const CHANGED_FILES_SEGMENT_KEY = "pult--git/changed-files";

export function useOpenUrlClick(
  url: string,
): (event: MouseEvent<HTMLAnchorElement>) => void {
  const navigate = usePultNavigate();
  return (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (navigate.openUrl(url)) event.preventDefault();
  };
}

function useThreadPullRequest(
  environment: ExperimentalThreadContextSegmentInput["environment"],
): PullRequest | null {
  return useEnvironmentPullRequest(environment?.id ?? null).pullRequest;
}

export function usePullRequestSegmentVisible(
  input: ExperimentalThreadContextSegmentInput,
): boolean {
  const enabled = useSettings().values?.[SHOW_PULL_REQUEST_SETTING] === true;
  const contextKind = experimental_useThreadContextKind();
  const show = enabled && contextKind === "banner";
  return useThreadPullRequest(show ? input.environment : null) !== null;
}

function shouldShowAttentionLabel(pullRequest: PullRequest): boolean {
  if (pullRequest.attention === "checks_failed") return false;
  return (
    (pullRequest.state === "open" && pullRequest.attention === "queued") ||
    pullRequest.attention === "changes_requested" ||
    pullRequest.attention === "review_requested" ||
    pullRequest.attention === "conflicts" ||
    pullRequest.attention === "blocked"
  );
}

function isChangedFilesSegment(
  segment: ExperimentalThreadContextSegmentReference,
): boolean {
  return segment.key === CHANGED_FILES_SEGMENT_KEY;
}

export function PullRequestLink({
  pullRequest,
  segments,
}: {
  pullRequest: PullRequest;
  segments: readonly ExperimentalThreadContextSegmentReference[];
}) {
  const isAlone = segments.length === 1;
  const showLabel =
    isAlone || (segments.length === 2 && segments.some(isChangedFilesSegment));
  const handleClick = useOpenUrlClick(pullRequest.url);
  return (
    <a
      href={pullRequest.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={handleClick}
      aria-label={`Pull request ${pullRequest.number}: ${describePullRequestStatus(pullRequest)}`}
      className={cn(
        "flex items-center gap-1.5 text-xs text-muted-foreground no-underline transition-colors hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        CONTEXT_CARD_SEGMENT_CLASS,
        getPullRequestGithubCheckStatus(pullRequest) !== null
          ? "min-w-13"
          : "min-w-8",
        "overflow-hidden",
      )}
    >
      <PullRequestStatusPill pullRequest={pullRequest} className="h-4" />
      {showLabel ? (
        <PullRequestSummaryLabel
          pullRequest={pullRequest}
          showState={isAlone}
          hideNumberWhenCompact={!isAlone}
        />
      ) : null}
    </a>
  );
}

export function PullRequestSummaryLabel({
  pullRequest,
  showState,
  hideNumberWhenCompact,
}: {
  pullRequest: PullRequest;
  showState: boolean;
  hideNumberWhenCompact: boolean;
}) {
  const nextStep = shouldShowAttentionLabel(pullRequest)
    ? getPullRequestNextStep(pullRequest)
    : null;
  const showAutoMerge =
    nextStep === null && isPullRequestAutoMergeOn(pullRequest);
  return (
    <>
      <span
        className="min-w-0 truncate"
        data-promptbox-hide-compact={hideNumberWhenCompact ? "" : undefined}
      >
        PR #{pullRequest.number}
        {showState && pullRequest.state !== "open"
          ? ` · ${PULL_REQUEST_STATE_DISPLAY[pullRequest.state].label}`
          : ""}
      </span>
      {nextStep ? (
        <>
          <span aria-hidden>·</span>
          <PullRequestNextStepLabel nextStep={nextStep} />
        </>
      ) : null}
      {showAutoMerge ? (
        <>
          <span aria-hidden>·</span>
          <span className="shrink-0">Auto-merge</span>
        </>
      ) : null}
    </>
  );
}

export const MERGE_ACTIONS: readonly {
  method: PullRequestMergeMethod;
  label: string;
  ru: string;
}[] = [
  { method: "merge", label: "Merge", ru: "Слить" },
  { method: "squash", label: "Squash merge", ru: "Слить одним коммитом" },
  { method: "rebase", label: "Rebase and merge", ru: "Перебазировать и слить" },
];

function ActionGroup({ children }: { children: ReactNode }) {
  return (
    <div className="inline-flex overflow-hidden rounded bg-muted">
      {children}
    </div>
  );
}

const ActionSegmentButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement>
>(function ActionSegmentButton({ className, type = "button", ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "px-1.5 py-0.5 focus-visible:ring-inset",
        PROMPT_BANNER_ACTION_SEGMENT_CLASS,
        className,
      )}
      {...props}
    />
  );
});

function MergeSplitButton({
  ru,
  disabled,
  onConvertToDraft,
  onMerge,
  selectedMethod,
}: {
  ru: boolean;
  disabled: boolean;
  onConvertToDraft: () => void;
  onMerge: (method: PullRequestMergeMethod) => void;
  selectedMethod: PullRequestMergeMethod;
}) {
  const selectedAction =
    MERGE_ACTIONS.find((action) => action.method === selectedMethod) ??
    MERGE_ACTIONS[0];
  return (
    <ActionGroup>
      <ActionSegmentButton
        disabled={disabled}
        onClick={() => onMerge(selectedAction.method)}
      >
        {ru ? selectedAction.ru : selectedAction.label}
      </ActionSegmentButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ActionSegmentButton
            disabled={disabled}
            className="inline-flex items-center border-l border-border px-1 data-[state=open]:bg-state-active data-[state=open]:text-foreground"
            aria-label={
              ru ? "Другие действия с PR" : "More pull request actions"
            }
          >
            <Icon name="ChevronDown" className="size-3" aria-hidden="true" />
          </ActionSegmentButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={2}
          mobileTitle={ru ? "Действия с PR" : "Pull request actions"}
        >
          {MERGE_ACTIONS.map((action) => (
            <DropdownMenuItem
              key={action.method}
              onSelect={() => onMerge(action.method)}
              textValue={ru ? action.ru : action.label}
            >
              {ru ? action.ru : action.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={onConvertToDraft}
            textValue={ru ? "Вернуть в черновики" : "Convert to draft"}
          >
            {ru ? "Вернуть в черновики" : "Convert to draft"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </ActionGroup>
  );
}

export function PullRequestActionButtons({
  ru = false,
  pullRequest,
  isPending,
  mergeMethod,
  onMarkReady,
  onMerge,
  onConvertToDraft,
}: {
  ru?: boolean;
  pullRequest: PullRequest;
  isPending: boolean;
  mergeMethod: PullRequestMergeMethod;
  onMarkReady: () => void;
  onMerge: (method: PullRequestMergeMethod) => void;
  onConvertToDraft: () => void;
}) {
  if (pullRequest.state === "draft") {
    return (
      <BannerActionSlot>
        <PromptBannerActionButton
          className="border-0 bg-muted shadow-none"
          onClick={onMarkReady}
          disabled={isPending}
        >
          {ru
            ? isPending
              ? "Обновление…"
              : "К ревью"
            : isPending
              ? "Marking…"
              : "Mark ready"}
        </PromptBannerActionButton>
      </BannerActionSlot>
    );
  }
  if (
    pullRequest.state === "open" &&
    pullRequest.mergeability.state === "mergeable"
  ) {
    return (
      <BannerActionSlot>
        <MergeSplitButton
          ru={ru}
          disabled={isPending}
          onConvertToDraft={onConvertToDraft}
          onMerge={onMerge}
          selectedMethod={mergeMethod}
        />
      </BannerActionSlot>
    );
  }
  return null;
}

function PullRequestAction({
  environmentId,
  pullRequest,
}: {
  environmentId: string;
  pullRequest: PullRequest;
}) {
  const actions = usePullRequestActions(environmentId);
  const ru = useUiPreference("appearance.language") === "ru";
  return (
    <PullRequestActionButtons
      ru={ru}
      pullRequest={pullRequest}
      isPending={actions.isPending}
      mergeMethod={actions.mergeMethod}
      onMarkReady={() => void actions.markReady()}
      onMerge={(method) => void actions.merge(method)}
      onConvertToDraft={() => void actions.markDraft()}
    />
  );
}

export function PullRequestSegmentSummary({
  environment,
  segments,
}: ExperimentalThreadContextSegmentProps) {
  const pullRequest = useThreadPullRequest(environment);
  if (pullRequest === null) return null;
  return <PullRequestLink pullRequest={pullRequest} segments={segments} />;
}

export function PullRequestSegmentAction({
  environment,
}: ExperimentalThreadContextSegmentProps) {
  const pullRequest = useThreadPullRequest(environment);
  if (environment === null || pullRequest === null) return null;
  return (
    <PullRequestAction
      environmentId={environment.id}
      pullRequest={pullRequest}
    />
  );
}
