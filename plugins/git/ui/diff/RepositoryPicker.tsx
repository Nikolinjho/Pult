import { useDiffLanguage } from "@pult/shared-ui/git-diff/files-view";
import {
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pult/shared-ui/popover";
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
      repository.path.toLowerCase().includes(needle) ||
      ownerThreads(repository).some((thread) =>
        (thread.title ?? thread.id).toLowerCase().includes(needle),
      ),
  );
}

function ownerThreads(
  repository: ThreadRepository,
): { id: string; title: string | null }[] {
  return repository.origin.kind === "child" ? repository.origin.threads : [];
}

export function ownerLine(repository: ThreadRepository): string | null {
  const threads = ownerThreads(repository);
  const first = threads[0];
  if (first === undefined) return null;
  return `${threads.length} ${threads.length === 1 ? "thread" : "threads"} · ${first.title ?? first.id}`;
}

export function repositoryTriggerLabel(repository: ThreadRepository): string {
  return repository.origin.kind === "child" && repository.branchName !== null
    ? `${repositoryLabel(repository)} · ${repository.branchName}`
    : repositoryLabel(repository);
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
  const owners = ownerLine(repository);
  if (repository.origin.kind === "child") {
    return (
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 truncate text-foreground">
            {repositoryLabel(repository)}
          </span>
          {repository.branchName === null ? null : (
            <span className="min-w-0 truncate text-muted-foreground">
              {repository.branchName}
            </span>
          )}
        </span>
        {owners === null ? null : (
          <span className="min-w-0 truncate text-2xs text-muted-foreground">
            {owners}
          </span>
        )}
      </span>
    );
  }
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

const MERGE_REQUEST_STATE_LABEL_RU = {
  open: "Открыт",
  draft: "Черновик",
  merged: "Влит",
  closed: "Закрыт",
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
  const ru = useDiffLanguage() === "ru";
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
          aria-label={ru ? "Требует внимания" : "Needs you"}
          className="size-3 shrink-0 text-destructive-text [&_path]:stroke-[2.75]"
        />
      ) : mergeRequest.pipelineRunning ? (
        <span
          aria-label={ru ? "Pipeline выполняется" : "Pipeline running"}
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
  const ru = useDiffLanguage() === "ru";
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <MergeRequestMark mergeRequest={mergeRequest} />
      <span
        className={cn(
          "min-w-0 truncate",
          isLive(mergeRequest) ? "text-foreground" : "text-subtle-foreground",
        )}
      >
        {mergeRequest.title}
      </span>
      {isLive(mergeRequest) ? null : (
        <span className="shrink-0 text-muted-foreground">
          {
            (ru ? MERGE_REQUEST_STATE_LABEL_RU : MERGE_REQUEST_STATE_LABEL)[
              mergeRequest.state
            ]
          }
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
  section: "thread" | "child" | null;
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
    groups.push({
      section: repository.origin.kind === "child" ? "child" : "thread",
      repository,
      mergeRequests: shown,
    });
  }
  groups.sort(
    (left, right) =>
      Number(left.section === "child") - Number(right.section === "child"),
  );
  const rest = mergeRequests.filter(
    (entry) => !claimed.has(entry.key) && matchingMergeRequests.has(entry.key),
  );
  if (rest.length > 0)
    groups.push({ section: null, repository: null, mergeRequests: rest });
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
          {repositoryTriggerLabel(repository)}
        </span>
      )}
      {mergeRequest === null ? (
        repository === null || repository.origin.kind === "child" ? null : (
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
  action,
  onPick,
  onPickMergeRequest,
}: {
  repository: ThreadRepository | null;
  repositories: readonly ThreadRepository[];
  mergeRequests?: readonly ThreadMergeRequest[];
  mergeRequest?: ThreadMergeRequest | null;
  action?: ReactNode;
  onPick: (path: string) => void;
  onPickMergeRequest?: (mergeRequest: ThreadMergeRequest) => void;
}) {
  const ru = useDiffLanguage() === "ru";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const groups = useMemo(
    () => groupPickerEntries(repositories, mergeRequests, deferredQuery),
    [deferredQuery, mergeRequests, repositories],
  );
  const hasChildEntries = repositories.some(
    (entry) => entry.origin.kind === "child",
  );
  const choosable = repositories.length + mergeRequests.length > 1;
  const count =
    repositories.length > 1 ? repositories.length : mergeRequests.length;
  const label =
    repositories.length === 0
      ? ru
        ? "Merge request"
        : "Merge request"
      : mergeRequests.length === 0
        ? ru
          ? "Репозиторий"
          : "Repository"
        : ru
          ? "Репозиторий и merge request"
          : "Repository and merge request";
  const search =
    repositories.length === 0
      ? ru
        ? "Поиск merge requests"
        : "Search merge requests"
      : ru
        ? "Поиск репозиториев"
        : "Search repositories";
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
    <div
      className="flex items-center gap-2 px-4 pt-3"
      data-testid="git-repository-picker"
    >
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
                ariaLabel={search}
                placeholder={search}
              />
              <div
                className="min-h-0 max-h-[60vh] overflow-y-auto overscroll-contain p-1"
                onWheel={(event) => event.stopPropagation()}
              >
                {groups.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    {repositories.length === 0
                      ? ru
                        ? "Нет merge requests"
                        : "No merge requests"
                      : ru
                        ? "Нет репозиториев"
                        : "No repositories"}
                  </div>
                ) : (
                  groups.map((group, index) => (
                    <div key={group.repository?.id ?? "merge-requests"}>
                      {hasChildEntries &&
                      group.section !== null &&
                      groups[index - 1]?.section !== group.section ? (
                        <div className="px-2 pb-1 pt-2 text-2xs text-muted-foreground">
                          {group.section === "child"
                            ? ru
                              ? "Дочерние треды"
                              : "Child threads"
                            : ru
                              ? "Этот тред"
                              : "This thread"}
                        </div>
                      ) : null}
                      {group.repository === null ? (
                        repositories.length === 0 ? null : (
                          <div className="px-2 pb-1 pt-2 text-2xs text-muted-foreground">
                            {ru
                              ? "Другие merge requests"
                              : "Other merge requests"}
                          </div>
                        )
                      ) : (
                        <BranchPickerRow
                          value={group.repository.path}
                          icon={
                            group.repository.isWorktree
                              ? "GitBranch"
                              : "FolderOpen"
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
                          className={
                            group.repository === null ? undefined : "pl-5"
                          }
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
      {action}
    </div>
  );
}
