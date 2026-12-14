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
import type { ThreadRepository } from "../../contract.js";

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

export function RepositoryPicker({
  repository,
  repositories,
  onPick,
}: {
  repository: ThreadRepository;
  repositories: readonly ThreadRepository[];
  onPick: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = useMemo(
    () => filterRepositories(repositories, deferredQuery),
    [deferredQuery, repositories],
  );
  const choosable = repositories.length > 1;
  const updateOpen = (next: boolean) => {
    if (!next) setQuery("");
    setOpen(next);
  };
  const trigger = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label="Repository"
      role={choosable ? "combobox" : undefined}
      aria-expanded={choosable ? open : undefined}
      className={cn(
        "h-8 w-full min-w-0 justify-between gap-2 rounded-lg border border-border bg-transparent px-2.5 font-normal max-md:pointer-coarse:h-10",
        COARSE_POINTER_TEXT_SM_CLASS,
        !choosable && "pointer-events-none",
      )}
    >
      <span className="flex min-w-0 items-center gap-2" title={repository.path}>
        <Icon
          name={repository.isWorktree ? "GitBranch" : "FolderOpen"}
          className={cn(
            "text-muted-foreground",
            COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS,
          )}
        />
        <RepositoryName repository={repository} />
      </span>
      {choosable ? (
        <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
          <span className="text-2xs tabular-nums">{repositories.length}</span>
          <Icon
            name="ChevronDown"
            className={COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS}
          />
        </span>
      ) : null}
    </Button>
  );
  return (
    <div className="px-4 pt-3" data-testid="git-repository-picker">
      {choosable ? (
        <Popover open={open} onOpenChange={updateOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={6}
            collisionPadding={16}
            mobileTitle="Repository"
            autoFocusRef={inputRef}
            className={cn(BRANCH_PICKER_CONTENT_CLASS_NAME, "md:w-96")}
          >
            <BranchPickerNavigation
              highlight={repository.path}
              query={deferredQuery}
            >
              <BranchPickerSearch
                inputRef={inputRef}
                query={query}
                onQueryChange={setQuery}
                ariaLabel="Search repositories"
                placeholder="Search repositories"
              />
              <div
                className="min-h-0 max-h-[60vh] overflow-y-auto overscroll-contain p-1"
                onWheel={(event) => event.stopPropagation()}
              >
                {shown.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    No repositories
                  </div>
                ) : (
                  shown.map((entry) => (
                    <BranchPickerRow
                      key={entry.id}
                      value={entry.path}
                      icon={entry.isWorktree ? "GitBranch" : "FolderOpen"}
                      selected={entry.path === repository.path}
                      title={entry.path}
                      onSelect={() => {
                        onPick(entry.path);
                        updateOpen(false);
                      }}
                    >
                      <RepositoryName repository={entry} />
                    </BranchPickerRow>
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
