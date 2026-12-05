import { useEffect, useRef } from "react";
import { experimental_Icon as Icon } from "@pult/plugin-sdk/app";
import { isNonImeKey } from "@/lib/ime-keyboard";
import { cn } from "@/lib/utils";
import type { MergeRequest, WatchState } from "../../contract";
import {
  needsMe,
  pipelineChip,
  relativeTime,
  type MergeRequestGroup,
} from "./format";
import { Chip } from "./parts";

export function MergeRequestList({
  groups,
  selectedKey,
  watchStates,
  now,
  isCollapsed,
  onToggleGroup,
  onSelect,
  onOpenDiscussions,
}: {
  groups: readonly MergeRequestGroup[];
  selectedKey: string | null;
  watchStates: Readonly<Record<string, WatchState>>;
  now: number;
  isCollapsed: (groupId: string) => boolean;
  onToggleGroup: (groupId: string) => void;
  onSelect: (key: string) => void;
  onOpenDiscussions: (mergeRequest: MergeRequest) => void;
}) {
  return (
    <div role="list" aria-label="Merge requests">
      {groups.map((group) => {
        const collapsed = isCollapsed(group.id);
        return (
          <section key={group.id} aria-label={group.name}>
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={() => onToggleGroup(group.id)}
              className="sticky top-0 z-10 flex w-full items-center gap-2 border-b border-border bg-background px-3 py-2 text-left text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <Icon
                name="ChevronDown"
                className={cn(
                  "size-3.5 shrink-0 transition-transform",
                  collapsed && "-rotate-90",
                )}
              />
              <span className="truncate">{group.name}</span>
              {group.projectPath !== null ? (
                <span className="truncate font-normal text-subtle-foreground">
                  {group.projectPath}
                </span>
              ) : null}
              <span className="ml-auto flex shrink-0 items-center gap-1.5 text-2xs font-normal tabular-nums">
                <span>{group.mergeRequests.length}</span>
                {group.needsMeCount > 0 ? (
                  <span
                    className="text-destructive-text"
                    aria-label={`${group.needsMeCount} need you`}
                  >
                    ✕ {group.needsMeCount}
                  </span>
                ) : null}
              </span>
            </button>
            {collapsed
              ? null
              : group.mergeRequests.map((mergeRequest) => (
                  <MergeRequestRow
                    key={mergeRequest.key}
                    mergeRequest={mergeRequest}
                    selected={mergeRequest.key === selectedKey}
                    watching={watchStates[mergeRequest.key]?.watching === true}
                    now={now}
                    onSelect={() => onSelect(mergeRequest.key)}
                    onOpenDiscussions={() => onOpenDiscussions(mergeRequest)}
                  />
                ))}
          </section>
        );
      })}
    </div>
  );
}

function MergeRequestRow({
  mergeRequest,
  selected,
  watching,
  now,
  onSelect,
  onOpenDiscussions,
}: {
  mergeRequest: MergeRequest;
  selected: boolean;
  watching: boolean;
  now: number;
  onSelect: () => void;
  onOpenDiscussions: () => void;
}) {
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
        if (isNonImeKey(event, "Enter") || isNonImeKey(event, " ")) {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "grid cursor-pointer grid-cols-[1fr_auto] gap-3 border-b border-border py-2 pr-3 pl-8 outline-none focus-visible:bg-state-hover",
        selected ? "bg-state-active" : "hover:bg-state-hover",
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          {needsMe(mergeRequest) ? (
            <span
              className="shrink-0 text-xs font-bold text-destructive-text"
              aria-label="Needs you"
            >
              ✕
            </span>
          ) : null}
          <span className="truncate text-sm font-medium text-foreground">
            {mergeRequest.title}
          </span>
        </div>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">
          <span className="tabular-nums">!{mergeRequest.iid}</span>
          {" · "}
          {mergeRequest.sourceBranch}
          {byOther
            ? ` · by ${mergeRequest.author.name || mergeRequest.author.username}`
            : ""}
          {reviewRequested ? (
            <>
              {" · "}
              <span className="font-medium text-foreground">
                review requested
              </span>
            </>
          ) : null}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {mergeRequest.state === "draft" ? <Chip>Draft</Chip> : null}
          {pipeline !== null ? (
            <Chip tone={pipeline.tone}>
              {pipeline.glyph.length > 0 ? (
                <span aria-hidden="true">{pipeline.glyph}</span>
              ) : null}
              {pipeline.label}
            </Chip>
          ) : null}
          {mergeRequest.approvals.required > 0 ||
          mergeRequest.approvals.given > 0 ? (
            <Chip
              tone={
                mergeRequest.approvals.required > 0 &&
                mergeRequest.approvals.given >= mergeRequest.approvals.required
                  ? "success"
                  : "muted"
              }
              label={`Approvals ${mergeRequest.approvals.given} of ${mergeRequest.approvals.required}`}
            >
              ✓ {mergeRequest.approvals.given}/{mergeRequest.approvals.required}
            </Chip>
          ) : null}
          {mergeRequest.unresolvedDiscussions > 0 ? (
            <Chip
              tone="danger"
              onClick={onOpenDiscussions}
              label={`${mergeRequest.unresolvedDiscussions} unresolved discussions`}
            >
              {mergeRequest.unresolvedDiscussions} unresolved ›
            </Chip>
          ) : null}
          {watching ? <Chip tone="warning">Watching</Chip> : null}
        </div>
      </div>
      <div className="text-right text-xs whitespace-nowrap text-subtle-foreground tabular-nums">
        {relativeTime(mergeRequest.updatedAt, now)}
      </div>
    </div>
  );
}
