import { usePanelLanguage } from "./language";
import { useState } from "react";
import { experimental_Icon as Icon } from "@pult/plugin-sdk/app";
import {
  ListViewMenu,
  ListViewMenuRadioItem,
  ListViewSortItems,
} from "@/components/ui/list-view-menu";
import { DropdownMenuGroup } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { TreeItem, TreeView } from "@/components/ui/tree-view";
import { cn } from "@/lib/utils";
import {
  ACTIVITY_ENTRIES_MAX,
  type ActivityComment,
  type ActivityEntry,
  type ActivityEvent,
  type ActivityEventKind,
  type ActivityFilter,
  type ActivityNote,
  type MergeRequest,
} from "../../contract";
import { filterActivity } from "../../merge-request-view";
import { errorText, useMergeRequestActivity } from "../queries";
import { relativeTime } from "./format";
import { GitlabMarkdown } from "./GitlabMarkdown";
import {
  useActivityView,
  type ActivitySort,
  type ActivityView,
} from "./usePanelPreferences";

export const ACTIVITY_FILTERS: readonly {
  value: ActivityFilter;
  label: string;
}[] = [
  { value: "all", label: "All activity" },
  { value: "comments", label: "Comments only" },
  { value: "history", label: "History only" },
];

const ACTIVITY_SORTS: readonly { value: ActivitySort; label: string }[] = [
  { value: "oldest", label: "Oldest first" },
  { value: "newest", label: "Newest first" },
];

const EVENT_ICONS: Record<ActivityEventKind, string> = {
  commits: "Code",
  approved: "CircleCheck",
  unapproved: "CircleX",
  draft: "GitPullRequestDraft",
  ready: "GitPullRequest",
  merged: "GitMerge",
  closed: "GitPullRequestClosed",
  reopened: "GitPullRequest",
  title: "Edit",
  description: "Edit",
  reviewers: "UserRound",
  assignees: "UserRound",
  branch: "GitBranch",
  resolved: "Check",
  other: "Info",
};

const EVENT_TONES: Partial<Record<ActivityEventKind, string>> = {
  approved: "text-success-foreground",
  merged: "text-pr-merged",
  unapproved: "text-muted-foreground",
};

export function visibleActivity(
  entries: readonly ActivityEntry[],
  view: ActivityView,
): ActivityEntry[] {
  const filtered = filterActivity(entries, view.filter);
  return view.sort === "newest" ? filtered.reverse() : filtered;
}

function authorName(user: { name: string; username: string }): string {
  return user.name || user.username;
}

function EventRow({ event, now }: { event: ActivityEvent; now: number }) {
  const { ru } = usePanelLanguage();
  return (
    <li className="flex gap-2 px-1.5 py-1">
      <Icon
        name={EVENT_ICONS[event.kind]}
        className={cn(
          "mt-0.5 size-3.5 shrink-0",
          EVENT_TONES[event.kind] ?? "text-subtle-foreground",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-baseline gap-1 text-xs text-muted-foreground">
          <span className="min-w-0 wrap-anywhere">
            <span className="font-medium text-foreground">
              {authorName(event.author)}
            </span>{" "}
            {event.text}
          </span>
          <span className="ml-auto shrink-0 text-subtle-foreground tabular-nums">
            {relativeTime(event.createdAt, now, ru)}
          </span>
        </p>
        {event.commits.length > 0 ? (
          <ul className="mt-0.5 space-y-0.5">
            {event.commits.map((commit) => (
              <li
                key={commit.sha}
                className="flex min-w-0 items-baseline gap-1.5 text-xs"
              >
                <code className="shrink-0 font-mono text-subtle-foreground">
                  {commit.sha}
                </code>
                <span className="min-w-0 wrap-anywhere text-foreground">
                  {commit.title}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </li>
  );
}

function ReplyItem({
  note,
  mergeRequest,
  now,
}: {
  note: ActivityNote;
  mergeRequest: MergeRequest;
  now: number;
}) {
  const { ru } = usePanelLanguage();
  return (
    <TreeItem
      id={`reply:${note.id}`}
      level={2}
      label={
        ru
          ? `Ответ от ${authorName(note.author)}`
          : `Reply from ${authorName(note.author)}`
      }
      className="items-start"
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-1 text-xs wrap-anywhere text-muted-foreground">
          <span className="font-medium text-foreground">
            {authorName(note.author)}
          </span>
          <span className="ml-auto shrink-0 tabular-nums">
            {relativeTime(note.createdAt, now, ru)}
          </span>
        </span>
        <GitlabMarkdown
          body={note.body}
          mergeRequest={mergeRequest}
          size="compact"
          className="text-foreground"
        />
      </span>
    </TreeItem>
  );
}

function CommentCard({
  comment,
  mergeRequest,
  now,
  onOpen,
}: {
  comment: ActivityComment;
  mergeRequest: MergeRequest;
  now: number;
  onOpen: (comment: ActivityComment) => void;
}) {
  const { t, ru } = usePanelLanguage();
  const [open, setOpen] = useState(false);
  const repliesLabel = ru
    ? `Ответы (${comment.repliesCount})`
    : `${comment.repliesCount} ${comment.repliesCount === 1 ? "reply" : "replies"}`;
  const hiddenReplies = comment.repliesCount - comment.replies.length;
  const moreLabel = ru
    ? `Ещё на сайте — ${hiddenReplies}`
    : `${hiddenReplies} more on the site`;
  return (
    <li className="rounded-lg bg-muted/40">
      <button
        type="button"
        onClick={() => onOpen(comment)}
        className="flex w-full min-w-0 flex-wrap items-center gap-1.5 rounded-t-lg px-2 pt-2 text-left text-xs text-muted-foreground hover:text-foreground"
      >
        <Icon
          name="MessageSquare"
          className="size-3.5 shrink-0 text-subtle-foreground"
        />
        <span className="min-w-0 font-medium wrap-anywhere text-foreground">
          {authorName(comment.note.author)}
        </span>
        {comment.position !== null ? (
          <code className="min-w-0 font-mono wrap-anywhere text-subtle-foreground">
            {comment.position.path}:{comment.position.line}
          </code>
        ) : null}
        {comment.resolvable ? (
          <span
            className={cn(
              "shrink-0",
              comment.resolved ? "text-subtle-foreground" : "text-warning-text",
            )}
          >
            {comment.resolved ? t("Resolved") : t("Unresolved")}
          </span>
        ) : null}
        <span className="ml-auto shrink-0 tabular-nums">
          {relativeTime(comment.createdAt, now, ru)} ›
        </span>
      </button>
      <GitlabMarkdown
        body={comment.note.body}
        mergeRequest={mergeRequest}
        size="compact"
        className="cursor-pointer px-2 pt-1 pb-2"
        onActivate={() => onOpen(comment)}
      />
      {comment.repliesCount > 0 ? (
        <TreeView label={t("Replies")} className="px-1 pb-1">
          <TreeItem
            id="replies"
            level={1}
            label={repliesLabel}
            expanded={open}
            onExpandedChange={setOpen}
            className="text-xs text-muted-foreground"
            group={
              <>
                {comment.replies.map((reply) => (
                  <ReplyItem
                    key={reply.id}
                    note={reply}
                    mergeRequest={mergeRequest}
                    now={now}
                  />
                ))}
                {hiddenReplies > 0 ? (
                  <TreeItem
                    id="replies:more"
                    level={2}
                    label={moreLabel}
                    className="text-xs text-muted-foreground"
                  >
                    {moreLabel}
                  </TreeItem>
                ) : null}
              </>
            }
          >
            {repliesLabel}
          </TreeItem>
        </TreeView>
      ) : null}
    </li>
  );
}

function ActivityOptions({
  view,
  onChange,
}: {
  view: ActivityView;
  onChange: (view: ActivityView) => void;
}) {
  const { t, ru } = usePanelLanguage();
  return (
    <ListViewMenu
      language={ru ? "ru" : "en"}
      label={t("Activity")}
      side="bottom"
      align="end"
      sideOffset={4}
      pages={[
        {
          id: "sort",
          label: t("Sort by"),
          icon: "ArrowUpDown",
          render: () => (
            <ListViewSortItems
              language={ru ? "ru" : "en"}
              options={ACTIVITY_SORTS.map((item) => ({
                ...item,
                label: t(item.label),
              }))}
              value={view.sort}
              direction={null}
              onChange={(sort) => onChange({ ...view, sort })}
            />
          ),
        },
        {
          id: "filter",
          label: t("Filter"),
          icon: "SlidersHorizontal",
          render: () => (
            <DropdownMenuGroup aria-label={t("Filter")}>
              {ACTIVITY_FILTERS.map((option) => (
                <ListViewMenuRadioItem
                  key={option.value}
                  checked={view.filter === option.value}
                  onSelect={() => onChange({ ...view, filter: option.value })}
                >
                  {t(option.label)}
                </ListViewMenuRadioItem>
              ))}
            </DropdownMenuGroup>
          ),
        },
      ]}
    />
  );
}

const EMPTY_TEXT: Record<ActivityFilter, string> = {
  all: "No activity yet",
  comments: "No comments",
  history: "No history",
};

export function ActivitySection({
  mergeRequest,
  now,
  onOpenComment,
}: {
  mergeRequest: MergeRequest;
  now: number;
  onOpenComment: (comment: ActivityComment) => void;
}) {
  const { t } = usePanelLanguage();
  const activity = useMergeRequestActivity(mergeRequest.key);
  const { view, setView } = useActivityView();
  const filterLabel =
    ACTIVITY_FILTERS.find((option) => option.value === view.filter)?.label ??
    "";
  const entries =
    activity.data === undefined
      ? []
      : visibleActivity(activity.data.entries, view);
  return (
    <section aria-label={t("Activity")}>
      <div className="mt-4 mb-1.5 flex items-center gap-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("Activity")}
        </h3>
        {view.filter !== "all" ? (
          <span className="text-xs text-subtle-foreground">
            · {t(filterLabel)}
          </span>
        ) : null}
        <span className="ml-auto">
          <ActivityOptions view={view} onChange={setView} />
        </span>
      </div>
      {activity.data === undefined ? (
        activity.error !== null ? (
          <p className="text-xs text-destructive-text" role="alert">
            {errorText(activity.error)}
          </p>
        ) : (
          <div className="space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        )
      ) : entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t(EMPTY_TEXT[view.filter])}
        </p>
      ) : (
        <>
          {!activity.data.complete ? (
            <p className="mb-1.5 text-xs text-muted-foreground">
              {t(
                "Only the first {count} discussions are shown. Newer activity is on the site.",
              ).replace("{count}", String(ACTIVITY_ENTRIES_MAX))}
            </p>
          ) : null}
          <ol aria-label={t("Activity entries")} className="space-y-1">
            {entries.map((entry) =>
              entry.type === "event" ? (
                <EventRow key={entry.id} event={entry} now={now} />
              ) : (
                <CommentCard
                  key={entry.id}
                  comment={entry}
                  mergeRequest={mergeRequest}
                  now={now}
                  onOpen={onOpenComment}
                />
              ),
            )}
          </ol>
        </>
      )}
    </section>
  );
}
