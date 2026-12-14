import { useDeferredValue, useMemo, useRef, useState } from "react";
import {
  BRANCH_PICKER_CONTENT_CLASS_NAME,
  BranchPickerNavigation,
  BranchPickerRow,
  BranchPickerSearch,
} from "@pult/shared-ui/branch-picker-primitives";
import { Button } from "@pult/shared-ui/button";
import {
  COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS,
  COARSE_POINTER_TEXT_SM_CLASS,
} from "@pult/shared-ui/coarse-pointer-sizing";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@pult/shared-ui/popover";
import type { InternalDoNotUseThreadMergeRequest as ThreadMergeRequest } from "@pult/plugin-sdk";
import type { ThreadRepository } from "../../contract.js";
import { mergeRequestsOfRepository } from "../merge-requests.js";

export function repositoryLabel(repository: ThreadRepository): string {
  return repository.projectName ?? repository.name;
}

export function filterRepositories(
  repositories: readonly ThreadRepository[],
  query: string,
): ThreadRepository[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return [...repositories];
  return repositories.filter(
    (repository) =>
      repositoryLabel(repository).toLowerCase().includes(needle) ||
      repository.path.toLowerCase().includes(needle),
  );
}

export function compactRepositoryParent(path: string): string {
  const separator = path.includes("\\") && !path.includes("/") ? "\\" : "/";
  const segments = path.split(separator).filter((segment) => segment !== "");
  const parent = segments.slice(0, -1);
  if (parent.length <= 2) {
    return `${path.startsWith(separator) ? separator : ""}${parent.join(separator)}`;
  }
  return `…${separator}${parent.slice(-2).join(separator)}`;
}

function RepositoryName({ repository }: { repository: ThreadRepository }) {
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <span className="shrink-0 truncate text-foreground">
        {repositoryLabel(repository)}
      </span>
      <span className="min-w-0 truncate text-muted-foreground">
        {compactRepositoryParent(repository.path)}
      </span>
    </span>
  );
}

export const MERGE_REQUEST_STATE_CLASS: Record<
  ThreadMergeRequest["state"],
  string
> = {
  open: "text-success-foreground",
  draft: "text-subtle-foreground",
  merged: "text-pr-merged",
  closed: "text-destructive-text",
};

const MERGE_REQUEST_STATE_LABEL: Record<ThreadMergeRequest["state"], string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
};

export function MergeRequestMark({
  mergeRequest,
}: {
  mergeRequest: ThreadMergeRequest;
}) {
  return (
    <span className="flex shrink-0 items-center gap-1 tabular-nums">
      <span
        className={cn(
          "font-medium",
          MERGE_REQUEST_STATE_CLASS[mergeRequest.state],
        )}
      >
        !{mergeRequest.iid}
      </span>
      {mergeRequest.needsAttention ? (
        <Icon
          name="X"
          aria-label="Needs you"
          className="size-3 shrink-0 text-destructive-text [&_path]:stroke-[2.75]"
        />
      ) : mergeRequest.pipelineRunning ? (
        <span
          aria-label="Pipeline running"
          className="flex size-3 shrink-0 items-center justify-center"
        >
          <span className="size-1.5 rounded-full bg-attention" />
        </span>
      ) : null}
    </span>
  );
}

function isLive(mergeRequest: ThreadMergeRequest): boolean {
  return mergeRequest.state === "open" || mergeRequest.state === "draft";
}

function MergeRequestName({
  mergeRequest,
}: {
  mergeRequest: ThreadMergeRequest;
}) {
  return (
    <span
      className={cn(
        "flex min-w-0 flex-1 items-baseline gap-2",
        !isLive(mergeRequest) && "opacity-60",
      )}
    >
      <MergeRequestMark mergeRequest={mergeRequest} />
      <span className="min-w-0 truncate text-foreground">
        {mergeRequest.title}
      </span>
      {isLive(mergeRequest) ? null : (
        <span className="shrink-0 text-muted-foreground">
          {MERGE_REQUEST_STATE_LABEL[mergeRequest.state]}
        </span>
      )}
    </span>
  );
}

export function filterMergeRequests(
  mergeRequests: readonly ThreadMergeRequest[],
  query: string,
): ThreadMergeRequest[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return [...mergeRequests];
  return mergeRequests.filter(
    (mergeRequest) =>
      mergeRequest.title.toLowerCase().includes(needle) ||
      mergeRequest.reference.toLowerCase().includes(needle) ||
      `!${mergeRequest.iid}`.includes(needle),
  );
}

interface PickerGroup {
  repository: ThreadRepository | null;
  mergeRequests: ThreadMergeRequest[];
}

export function groupPickerEntries(
  repositories: readonly ThreadRepository[],
  mergeRequests: readonly ThreadMergeRequest[],
  query: string,
): PickerGroup[] {
  const matchingRepositories = new Set(
    filterRepositories(repositories, query).map((entry) => entry.path),
  );
  const matchingMergeRequests = new Set(
    filterMergeRequests(mergeRequests, query).map((entry) => entry.key),
  );
  const claimed = new Set<string>();
  const groups: PickerGroup[] = [];
  for (const repository of repositories) {
    const own = mergeRequestsOfRepository(mergeRequests, repository.path);
    for (const entry of own) claimed.add(entry.key);
    const repositoryMatches = matchingRepositories.has(repository.path);
    const shown = repositoryMatches
      ? own
      : own.filter((entry) => matchingMergeRequests.has(entry.key));
    if (!repositoryMatches && shown.length === 0) continue;
    groups.push({ repository, mergeRequests: shown });
  }
  const rest = mergeRequests.filter(
    (entry) => !claimed.has(entry.key) && matchingMergeRequests.has(entry.key),
  );
  if (rest.length > 0) groups.push({ repository: null, mergeRequests: rest });
  return groups;
}

function TriggerLabel({
  repository,
  mergeRequest,
}: {
  repository: ThreadRepository | null;
  mergeRequest: ThreadMergeRequest | null;
}) {
  return (
    <span
      className="flex min-w-0 items-center gap-2"
      title={repository?.path ?? mergeRequest?.reference}
    >
      <Icon
        name={
          repository === null
            ? "GitPullRequestArrow"
            : repository.isWorktree
              ? "GitBranch"
              : "FolderOpen"
        }
        className={cn(
          "text-muted-foreground",
          COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS,
        )}
      />
      {repository === null ? null : (
        <span className="shrink-0 truncate text-foreground">
          {repositoryLabel(repository)}
        </span>
      )}
      {mergeRequest === null ? (
        repository === null ? null : (
          <span className="min-w-0 truncate text-muted-foreground">
            {compactRepositoryParent(repository.path)}
          </span>
        )
      ) : (
        <span className="flex min-w-0 items-baseline gap-1.5">
          <MergeRequestMark mergeRequest={mergeRequest} />
          {repository === null ? (
            <span className="min-w-0 truncate text-foreground">
              {mergeRequest.title}
            </span>
          ) : null}
        </span>
      )}
    </span>
  );
}

export function RepositoryPicker({
  repository,
  repositories,
  mergeRequests = [],
  mergeRequest = null,
  onPick,
  onPickMergeRequest,
}: {
  repository: ThreadRepository | null;
  repositories: readonly ThreadRepository[];
  mergeRequests?: readonly ThreadMergeRequest[];
  mergeRequest?: ThreadMergeRequest | null;
  onPick: (path: string) => void;
  onPickMergeRequest?: (mergeRequest: ThreadMergeRequest) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const groups = useMemo(
    () => groupPickerEntries(repositories, mergeRequests, deferredQuery),
    [deferredQuery, mergeRequests, repositories],
  );
  const choosable = repositories.length + mergeRequests.length > 1;
  const count = repositories.length > 1 ? repositories.length : mergeRequests.length;
  const label =
    repositories.length === 0
      ? "Merge request"
      : mergeRequests.length === 0
        ? "Repository"
        : "Repository and merge request";
  const highlight =
    mergeRequest === null ? repository?.path : `mr:${mergeRequest.key}`;
  const updateOpen = (next: boolean) => {
    if (!next) setQuery("");
    setOpen(next);
  };
  const trigger = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      role={choosable ? "combobox" : undefined}
      aria-expanded={choosable ? open : undefined}
      className={cn(
        "h-8 w-full min-w-0 justify-between gap-2 rounded-lg border border-border bg-transparent px-2.5 font-normal max-md:pointer-coarse:h-10",
        COARSE_POINTER_TEXT_SM_CLASS,
        !choosable && "pointer-events-none",
      )}
    >
      <TriggerLabel repository={repository} mergeRequest={mergeRequest} />
      {choosable ? (
        <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
          <span className="text-2xs tabular-nums">{count}</span>
          <Icon
            name="ChevronDown"
            className={COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS}
          />
        </span>
      ) : null}
    </Button>
  );
  const pickMergeRequest = (entry: ThreadMergeRequest) => {
    onPickMergeRequest?.(entry);
    updateOpen(false);
  };
  return (
    <div className="px-4 pt-3" data-testid="git-repository-picker">
      {choosable ? (
        <Popover open={open} onOpenChange={updateOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={6}
            collisionPadding={16}
            mobileTitle={label}
            autoFocusRef={inputRef}
            className={cn(BRANCH_PICKER_CONTENT_CLASS_NAME, "md:w-96")}
          >
            <BranchPickerNavigation highlight={highlight} query={deferredQuery}>
              <BranchPickerSearch
                inputRef={inputRef}
                query={query}
                onQueryChange={setQuery}
                ariaLabel={`Search ${repositories.length === 0 ? "merge requests" : "repositories"}`}
                placeholder={
                  repositories.length === 0
                    ? "Search merge requests"
                    : "Search repositories"
                }
              />
              <div
                className="min-h-0 max-h-[60vh] overflow-y-auto overscroll-contain p-1"
                onWheel={(event) => event.stopPropagation()}
              >
                {groups.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    {repositories.length === 0
                      ? "No merge requests"
                      : "No repositories"}
                  </div>
                ) : (
                  groups.map((group) => (
                    <div key={group.repository?.id ?? "merge-requests"}>
                      {group.repository === null ? (
                        repositories.length === 0 ? null : (
                          <div className="px-2 pb-1 pt-2 text-2xs text-muted-foreground">
                            Other merge requests
                          </div>
                        )
                      ) : (
                        <BranchPickerRow
                          value={group.repository.path}
                          icon={
                            group.repository.isWorktree ? "GitBranch" : "FolderOpen"
                          }
                          selected={
                            mergeRequest === null &&
                            group.repository.path === repository?.path
                          }
                          title={group.repository.path}
                          onSelect={() => {
                            const repositoryPath = group.repository?.path;
                            if (repositoryPath === undefined) return;
                            onPick(repositoryPath);
                            updateOpen(false);
                          }}
                        >
                          <RepositoryName repository={group.repository} />
                        </BranchPickerRow>
                      )}
                      {group.mergeRequests.map((entry) => (
                        <div
                          key={entry.key}
                          className={group.repository === null ? undefined : "pl-5"}
                        >
                          <BranchPickerRow
                            value={`mr:${entry.key}`}
                            icon="GitPullRequestArrow"
                            selected={entry.key === mergeRequest?.key}
                            title={`${entry.reference} ${entry.title}`}
                            onSelect={() => pickMergeRequest(entry)}
                          >
                            <MergeRequestName mergeRequest={entry} />
                          </BranchPickerRow>
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </div>
            </BranchPickerNavigation>
          </PopoverContent>
        </Popover>
      ) : (
        trigger
      )}
    </div>
  );
}
