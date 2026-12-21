import {
  experimental_copyToClipboard as copyToClipboard,
  experimental_ThreadContextCardRow as ThreadContextCardRow,
  experimental_useUiPreference as useUiPreference,
  usePultNavigate,
  useSettings,
  type ExperimentalThreadContextCardProps,
} from "@pult/plugin-sdk/app";
import { useRef, useState } from "react";
import {
  getThreadContextCardMenuOffsets,
  type ThreadContextCardMenuOffsets,
  THREAD_CONTEXT_CARD_MENU_CONTENT_CLASS,
  THREAD_CONTEXT_CARD_MENU_TRIGGER_CLASS,
} from "@pult/shared-ui/chrome-style-tokens";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { Icon } from "@pult/shared-ui/icon";
import {
  SHOW_PULL_REQUEST_SETTING,
  type PullRequest,
  type PullRequestMergeMethod,
} from "../contract";
import {
  describePullRequestStatus,
  getPullRequestGithubCheckStatus,
} from "./display";
import { GithubFaviconIcon } from "./GithubFaviconIcon";
import {
  MERGE_ACTIONS,
  PullRequestSummaryLabel,
} from "./PullRequestContextSegment";
import { useEnvironmentPullRequest, usePullRequestActions } from "./queries";

export interface PullRequestRowHandlers {
  isPending: boolean;
  onOpen(): void;
  onCopyLink(): void;
  onMarkReady(): void;
  onMarkDraft(): void;
  onMerge(method: PullRequestMergeMethod): void;
}

function PullRequestRowMenu({
  pullRequest,
  handlers,
  ru,
}: {
  pullRequest: PullRequest;
  handlers: PullRequestRowHandlers;
  ru: boolean;
}) {
  const canMerge =
    pullRequest.state === "open" &&
    pullRequest.mergeability.state === "mergeable";
  const canChangeStatus =
    pullRequest.state === "open" || pullRequest.state === "draft";
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [offsets, setOffsets] = useState<ThreadContextCardMenuOffsets>({
    sideOffset: 0,
    alignOffset: 0,
  });
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open && triggerRef.current !== null) {
          setOffsets(getThreadContextCardMenuOffsets(triggerRef.current));
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={ru ? "Действия с PR" : "Pull request actions"}
          className={THREAD_CONTEXT_CARD_MENU_TRIGGER_CLASS}
        >
          <Icon name="MoreHorizontal" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        alignOffset={offsets.alignOffset}
        sideOffset={offsets.sideOffset}
        className={THREAD_CONTEXT_CARD_MENU_CONTENT_CLASS}
        mobileTitle={`PR #${pullRequest.number}`}
      >
        <DropdownMenuItem
          textValue={ru ? "Открыть на GitHub" : "Open on GitHub"}
          onSelect={handlers.onOpen}
        >
          <Icon name="ExternalLink" />
          {ru ? "Открыть на GitHub" : "Open on GitHub"}
        </DropdownMenuItem>
        <DropdownMenuItem
          textValue={ru ? "Скопировать ссылку" : "Copy link"}
          onSelect={handlers.onCopyLink}
        >
          <Icon name="Link" />
          {ru ? "Скопировать ссылку" : "Copy link"}
        </DropdownMenuItem>
        {canMerge ? (
          <>
            <DropdownMenuSeparator />
            {MERGE_ACTIONS.map((action) => (
              <DropdownMenuItem
                key={action.method}
                textValue={ru ? action.ru : action.label}
                disabled={handlers.isPending}
                onSelect={() => handlers.onMerge(action.method)}
              >
                <Icon name="GitMerge" />
                {ru ? action.ru : action.label}
              </DropdownMenuItem>
            ))}
          </>
        ) : null}
        {canChangeStatus ? (
          <>
            <DropdownMenuSeparator />
            {pullRequest.state === "draft" ? (
              <DropdownMenuItem
                textValue={ru ? "Передать на ревью" : "Mark ready for review"}
                disabled={handlers.isPending}
                onSelect={handlers.onMarkReady}
              >
                <Icon name="GitPullRequestArrow" />
                {ru ? "Передать на ревью" : "Mark ready for review"}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                textValue={ru ? "Вернуть в черновики" : "Convert to draft"}
                disabled={handlers.isPending}
                onSelect={handlers.onMarkDraft}
              >
                <Icon name="GitPullRequestDraft" />
                {ru ? "Вернуть в черновики" : "Convert to draft"}
              </DropdownMenuItem>
            )}
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PullRequestContextCardRowView({
  pullRequest,
  handlers,
  ru = false,
}: {
  ru?: boolean;
  pullRequest: PullRequest;
  handlers: PullRequestRowHandlers;
}) {
  return (
    <ThreadContextCardRow
      leading={
        <GithubFaviconIcon
          status={getPullRequestGithubCheckStatus(pullRequest)}
          className="size-3.5"
        />
      }
      label={
        <span className="flex min-w-0 items-center gap-1.5">
          <PullRequestSummaryLabel
            pullRequest={pullRequest}
            showState
            hideNumberWhenCompact={false}
          />
        </span>
      }
      title={`${pullRequest.title} (${describePullRequestStatus(pullRequest)})`}
      onClick={handlers.onOpen}
      action={
        <PullRequestRowMenu
          pullRequest={pullRequest}
          handlers={handlers}
          ru={ru}
        />
      }
    />
  );
}

function PullRequestRow({
  environmentId,
  pullRequest,
}: {
  environmentId: string;
  pullRequest: PullRequest;
}) {
  const navigate = usePultNavigate();
  const actions = usePullRequestActions(environmentId);
  const ru = useUiPreference("appearance.language") === "ru";
  return (
    <PullRequestContextCardRowView
      ru={ru}
      pullRequest={pullRequest}
      handlers={{
        isPending: actions.isPending,
        onOpen: () => {
          if (!navigate.openUrl(pullRequest.url)) {
            window.open(pullRequest.url, "_blank", "noopener,noreferrer");
          }
        },
        onCopyLink: () => void copyToClipboard({ text: pullRequest.url }),
        onMarkReady: () => void actions.markReady(),
        onMarkDraft: () => void actions.markDraft(),
        onMerge: (method) => void actions.merge(method),
      }}
    />
  );
}

export function PullRequestContextCardRow({
  environment,
}: ExperimentalThreadContextCardProps) {
  const show = useSettings().values?.[SHOW_PULL_REQUEST_SETTING] === true;
  const environmentId = show ? (environment?.id ?? null) : null;
  const { pullRequest } = useEnvironmentPullRequest(environmentId);
  if (environmentId === null || pullRequest === null) return null;
  return (
    <PullRequestRow environmentId={environmentId} pullRequest={pullRequest} />
  );
}
