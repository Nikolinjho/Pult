import { usePanelLanguage } from "./language";
import { useEffect, useRef } from "react";
import { experimental_Icon as Icon } from "@pult/plugin-sdk/app";
import { isNonImeKey } from "@/lib/ime-keyboard";
import { cn } from "@/lib/utils";
import type {
  Application,
  MergeRequest,
  ViewedProgress,
  WatchState,
} from "../../contract";
import { describeApprovals, formatApprovals } from "../../merge-request-view";
import {
  applicationLabel,
  approvalsTone,
  needsMe,
  olderGroupId,
  pipelineChip,
  relativeTime,
  type MergeRequestGroup,
} from "./format";
import { Chip } from "./parts";
import type { CollapsedGroups } from "./useCollapsedGroups";

export function MergeRequestList({
  groups,
  grouped,
  applications,
  selectedKey,
  watchStates,
  viewed,
  now,
  collapsed,
  onSelect,
  onOpenDiscussions,
}: {
  groups: readonly MergeRequestGroup[];
  grouped: boolean;
  applications: ReadonlyMap<string, Application>;
  selectedKey: string | null;
  watchStates: Readonly<Record<string, WatchState>>;
  viewed: Readonly<Record<string, ViewedProgress | null>>;
  now: number;
  collapsed: CollapsedGroups;
  onSelect: (key: string) => void;
  onOpenDiscussions: (mergeRequest: MergeRequest) => void;
}) {
  const { t, ru } = usePanelLanguage();
  const rows = (mergeRequests: readonly MergeRequest[]) =>
    mergeRequests.map((mergeRequest) => (
      <MergeRequestRow
        key={mergeRequest.key}
        mergeRequest={mergeRequest}
        applicationLabel={
          grouped ? null : applicationLabel(mergeRequest, applications)
        }
        selected={mergeRequest.key === selectedKey}
        watching={watchStates[mergeRequest.key]?.watching === true}
        viewed={viewed[mergeRequest.key] ?? null}
        now={now}
        onSelect={() => onSelect(mergeRequest.key)}
        onOpenDiscussions={() => onOpenDiscussions(mergeRequest)}
      />
    ));
  return (
    <div role="list" aria-label={t("Merge requests")}>
      {groups.map((group) => {
        const isCollapsed = grouped && collapsed.isCollapsed(group.id);
        const olderId = olderGroupId(group.id);
        const olderOpen = collapsed.isFoldedOpen(olderId);
        const total = group.recent.length + group.older.length;
        const body = (
          <>
            {rows(group.recent)}
            {group.older.length > 0 ? (
              <>
                <button
                  type="button"
                  aria-expanded={olderOpen}
                  onClick={() => collapsed.setFoldedOpen(olderId, !olderOpen)}
                  className={cn(
                    "flex w-full items-center gap-1.5 border-b border-border py-1.5 pr-3 text-left text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground",
                    grouped ? "pl-8" : "pl-4",
                  )}
                >
                  <Icon
                    name="ChevronDown"
                    className={cn(
                      "size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
                      !olderOpen && "-rotate-90",
                    )}
                  />
                  <span>
                    {t("Older")} ({group.older.length})
                  </span>
                </button>
                {olderOpen ? rows(group.older) : null}
              </>
            ) : null}
          </>
        );
        if (!grouped)
          return (
            <section key={group.id} aria-label={t("Merge requests")}>
              {body}
            </section>
          );
        return (
          <section
            key={group.id}
            aria-label={group.name}
            className="border-t border-border first:border-t-0"
          >
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => collapsed.setCollapsed(group.id, !isCollapsed)}
              className="sticky top-0 z-10 flex w-full items-center gap-2 border-b border-border bg-sidebar px-3 py-2 text-left hover:bg-state-hover"
            >
              <Icon
                name="ChevronDown"
                className={cn(
                  "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                  isCollapsed && "-rotate-90",
                )}
              />
              <span
                className="min-w-0 truncate text-sm font-medium text-foreground"
                title={group.name}
              >
                {group.name}
              </span>
              {group.projectPath !== null ? (
                <span
                  className="min-w-0 truncate text-xs text-subtle-foreground"
                  title={group.projectPath}
                >
                  {group.projectPath}
                </span>
              ) : null}
              <span className="ml-auto flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground tabular-nums">
                <span
                  aria-label={
                    ru ? `Всего MR — ${total}` : `${total} merge requests`
                  }
                >
                  {total}
                </span>
                {group.needsMeCount > 0 ? (
                  <span
                    className="text-destructive-text"
                    aria-label={
                      ru
                        ? `Требуют внимания — ${group.needsMeCount}`
                        : `${group.needsMeCount} need you`
                    }
                  >
                    ✕ {group.needsMeCount}
                  </span>
                ) : null}
              </span>
            </button>
            {isCollapsed ? null : body}
          </section>
        );
      })}
    </div>
  );
}

function MergeRequestRow({
  mergeRequest,
  applicationLabel: application,
  selected,
  watching,
  viewed,
  now,
  onSelect,
  onOpenDiscussions,
}: {
  mergeRequest: MergeRequest;
  applicationLabel: string | null;
  selected: boolean;
  watching: boolean;
  viewed: ViewedProgress | null;
  now: number;
  onSelect: () => void;
  onOpenDiscussions: () => void;
}) {
  const { t, ru } = usePanelLanguage();
  const rowRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (selected) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const pipeline = pipelineChip(mergeRequest);
  const reviewRequested = mergeRequest.attention.includes("review_requested");
  const byOther = !mergeRequest.relations.includes("authored");
  return (
    <div
      ref={rowRef}
      role="listitem"
      aria-current={selected ? "true" : undefined}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (isNonImeKey(event, "Enter") || isNonImeKey(event, " ")) {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-border py-2 pr-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        application === null ? "pl-8" : "pl-4",
        selected ? "bg-state-active" : "hover:bg-state-hover",
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          {needsMe(mergeRequest) ? (
            <span
              className="shrink-0 text-xs font-bold text-destructive-text"
              aria-label={t("Needs you")}
            >
              ✕
            </span>
          ) : null}
          <span className="truncate text-sm font-medium text-foreground">
            {mergeRequest.title}
          </span>
        </div>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">
          {application !== null ? (
            <>
              <span className="font-medium text-foreground">{application}</span>
              {" · "}
            </>
          ) : null}
          <span className="tabular-nums">!{mergeRequest.iid}</span>
          {" · "}
          {mergeRequest.sourceBranch}
          {byOther
            ? ` · ${ru ? "" : "by "}${mergeRequest.author.name || mergeRequest.author.username}`
            : ""}
          {reviewRequested ? (
            <>
              {" · "}
              <span className="font-medium text-foreground">
                {t("review requested")}
              </span>
            </>
          ) : null}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {mergeRequest.state === "draft" ? <Chip>{t("Draft")}</Chip> : null}
          {pipeline !== null ? (
            <Chip tone={pipeline.tone}>
              {pipeline.glyph.length > 0 ? (
                <span aria-hidden="true">{pipeline.glyph}</span>
              ) : null}
              {t(pipeline.label)}
            </Chip>
          ) : null}
          {mergeRequest.approvals.required > 0 ||
          mergeRequest.approvals.given > 0 ? (
            <Chip
              tone={approvalsTone(mergeRequest.approvals)}
              label={describeApprovals(mergeRequest.approvals, ru)}
            >
              {mergeRequest.approvals.required > 0 ? "✓ " : ""}
              {formatApprovals(mergeRequest.approvals)}
            </Chip>
          ) : null}
          {mergeRequest.unresolvedDiscussions > 0 ? (
            <Chip
              tone="danger"
              onClick={onOpenDiscussions}
              label={
                ru
                  ? `Открытых обсуждений — ${mergeRequest.unresolvedDiscussions}`
                  : `${mergeRequest.unresolvedDiscussions} unresolved discussions`
              }
            >
              {mergeRequest.unresolvedDiscussions} {t("unresolved")} ›
            </Chip>
          ) : null}
          {viewed !== null && viewed.viewed > 0 ? (
            <Chip
              tone={viewed.viewed === viewed.total ? "success" : "muted"}
              label={
                ru
                  ? `Просмотрено файлов — ${viewed.viewed} из ${viewed.total}`
                  : `${viewed.viewed} of ${viewed.total} files viewed`
              }
            >
              {viewed.viewed}/{viewed.total} {t("viewed")}
            </Chip>
          ) : null}
          {watching ? <Chip tone="warning">{t("Watching")}</Chip> : null}
        </div>
      </div>
      <div className="text-right text-xs whitespace-nowrap text-subtle-foreground tabular-nums">
        {relativeTime(mergeRequest.updatedAt, now, ru)}
      </div>
    </div>
  );
}
