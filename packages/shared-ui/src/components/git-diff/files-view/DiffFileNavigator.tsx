import { useDiffLanguage } from "../diff-language";
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { isNonImeKey } from "../../../lib/ime-keyboard";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui/button";
import { COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS } from "../../ui/coarse-pointer-sizing";
import { DiffStatsTally } from "../../ui/diff-stats-tally";
import { Icon } from "../../ui/icon";
import { Input } from "../../ui/input";
import { createDiffStateStore, useDiffState } from "./diff-files-store";
import { diffFileExtension } from "./diff-file-filters";
import type { DiffNavigatorLayout } from "./diff-navigator-size";
import type { DiffFilesViewEntry } from "./types";

interface Folder<T> {
  path: string;
  folders: Map<string, Folder<T>>;
  files: T[];
}

function groupFiles<T extends DiffFilesViewEntry>(files: readonly T[]) {
  const root: Folder<T> = { path: "", folders: new Map(), files: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    let folder = root;
    for (const part of parts.slice(0, -1)) {
      let child = folder.folders.get(part);
      if (!child) {
        const path = folder.path ? `${folder.path}/${part}` : part;
        child = { path, folders: new Map(), files: [] };
        folder.folders.set(part, child);
      }
      folder = child;
    }
    folder.files.push(file);
  }
  return root;
}

const NAVIGATOR_ROW_CLASS =
  "flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-accent max-md:pointer-coarse:min-h-9";
const NAVIGATOR_NAME_CLASS =
  "min-w-0 truncate max-md:pointer-coarse:break-words max-md:pointer-coarse:whitespace-normal";

const scrollOffsets = createDiffStateStore(0);
const flatByDiff = createDiffStateStore(false);
const closedByDiff = createDiffStateStore<ReadonlySet<string>>(new Set());

interface NavigatorProps<T extends DiffFilesViewEntry> {
  diffIdentity: string;
  layout: DiffNavigatorLayout;
  size: number;
  fitContent: boolean;
  files: readonly T[];
  activePath: string | null;
  viewedRevisionByPath: ReadonlyMap<string, string>;
  onSelect: (entry: T) => void;
  fileFilter: string;
  onFileFilterChange: (value: string) => void;
  expanded: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

export function DiffFileNavigator<T extends DiffFilesViewEntry>({
  diffIdentity,
  layout,
  size,
  fitContent,
  files,
  activePath,
  viewedRevisionByPath,
  onSelect,
  fileFilter,
  onFileFilterChange,
  expanded: isOpen,
  onExpandedChange,
}: NavigatorProps<T>) {
  const ru = useDiffLanguage() === "ru";
  const [flat, setFlat] = useDiffState(flatByDiff, diffIdentity);
  const [closed, setClosed] = useDiffState(closedByDiff, diffIdentity);
  const listRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = scrollOffsets.read(diffIdentity);
    return () => {
      scrollOffsets.write(diffIdentity, list.scrollTop);
    };
  }, [diffIdentity, isOpen]);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const root = useMemo(() => groupFiles(files), [files]);

  function fileRow(file: T) {
    const name = flat
      ? file.path
      : file.path.slice(file.path.lastIndexOf("/") + 1);
    const extension = diffFileExtension(file.path).slice(1);
    return (
      <li key={file.path}>
        <button
          type="button"
          className={cn(
            NAVIGATOR_ROW_CLASS,
            activePath === file.path && "bg-accent font-medium",
          )}
          aria-current={activePath === file.path ? "location" : undefined}
          aria-label={
            ru
              ? `Показать изменения в ${file.path}`
              : `Show changes in ${file.path}`
          }
          title={file.path}
          onClick={() => {
            onSelect(file);
            if (onExpandedChange) {
              toggleRef.current?.focus({ preventScroll: true });
            }
          }}
        >
          {extension && extension.length <= 4 ? (
            <span
              aria-hidden="true"
              className="w-5 shrink-0 truncate text-center font-mono text-2xs font-medium uppercase text-primary"
            >
              {extension}
            </span>
          ) : (
            <Icon
              name="File"
              className="mx-0.5 size-4 shrink-0 text-muted-foreground"
            />
          )}
          <span className={cn("flex-1", NAVIGATOR_NAME_CLASS)}>{name}</span>
          <DiffStatsTally
            insertions={file.additions}
            deletions={file.deletions}
            className="shrink-0 text-2xs tabular-nums"
          />
          {viewedRevisionByPath.get(file.path) === file.revision ? (
            <span title={ru ? "Просмотрено" : "Viewed"}>
              <Icon name="Check" className="size-3 text-muted-foreground" />
            </span>
          ) : null}
        </button>
      </li>
    );
  }

  function folderRows(parent: Folder<T>): ReactNode {
    return (
      <>
        {[...parent.folders.values()].map((child) => {
          let folder = child;
          while (folder.files.length === 0 && folder.folders.size === 1) {
            const next = folder.folders.values().next().value;
            if (!next) break;
            folder = next;
          }
          const label = folder.path.slice(
            parent.path ? parent.path.length + 1 : 0,
          );
          const expanded = !closed.has(folder.path);
          return (
            <li key={folder.path}>
              <button
                type="button"
                className={NAVIGATOR_ROW_CLASS}
                aria-expanded={expanded}
                title={folder.path}
                onClick={() => {
                  const next = new Set(closed);
                  if (expanded) next.add(folder.path);
                  else next.delete(folder.path);
                  setClosed(next);
                }}
              >
                <Icon
                  name={expanded ? "FolderOpen" : "Folder"}
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <span className={NAVIGATOR_NAME_CLASS}>{label}</span>
              </button>
              {expanded ? (
                <ul className="ml-3 border-l border-border pl-1">
                  {folderRows(folder)}
                </ul>
              ) : null}
            </li>
          );
        })}
        {parent.files.map(fileRow)}
      </>
    );
  }

  const viewedCount = files.filter(
    (file) => viewedRevisionByPath.get(file.path) === file.revision,
  ).length;
  const viewedLabel = ru
    ? `Просмотрено ${viewedCount} из ${files.length}`
    : `Viewed ${viewedCount} of ${files.length}`;
  const title = (
    <>
      {ru ? "Файлы" : "Files"}{" "}
      <span className="text-muted-foreground">{files.length}</span>
    </>
  );

  return (
    <nav
      aria-label={ru ? "Изменённые файлы" : "Changed files"}
      data-layout={layout}
      style={
        layout === "side"
          ? { width: size }
          : isOpen
            ? fitContent
              ? { maxHeight: size }
              : { height: size }
            : undefined
      }
      className={cn(
        "flex min-h-0 shrink-0 flex-col gap-1.5 p-2 text-xs",
        layout === "side" && "max-h-full",
        !isOpen && "border-b border-border py-0",
      )}
    >
      <div className="flex items-center gap-1 px-1">
        {onExpandedChange ? (
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={isOpen}
            aria-label={
              ru
                ? `Файлы: ${files.length}. ${viewedLabel}`
                : `Files: ${files.length}. ${viewedLabel}`
            }
            className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-md text-left outline-none focus-visible:ring-1 focus-visible:ring-ring max-md:pointer-coarse:min-h-11"
            onClick={() => onExpandedChange(!isOpen)}
          >
            <Icon
              name="ChevronRight"
              aria-hidden
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                isOpen && "rotate-90",
              )}
            />
            <span className="shrink-0 font-medium">{title}</span>
            {isOpen ? null : (
              <>
                <span className="min-w-0 truncate text-muted-foreground">
                  {fileFilter}
                </span>
                {files.length ? (
                  <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">
                    {viewedLabel}
                  </span>
                ) : null}
              </>
            )}
          </button>
        ) : (
          <span className="mr-auto font-medium">{title}</span>
        )}
        {isOpen
          ? ([true, false] as const).map((list) => (
              <Button
                key={String(list)}
                type="button"
                variant="ghost"
                size="sm"
                className={COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS}
                aria-label={
                  list
                    ? ru
                      ? "Список файлов"
                      : "File list"
                    : ru
                      ? "Дерево папок"
                      : "Folder tree"
                }
                aria-pressed={list === flat}
                onClick={() => setFlat(list)}
              >
                <Icon name={list ? "ListBullets" : "ListTree"} />
              </Button>
            ))
          : null}
      </div>
      {isOpen ? (
        <>
          <div className="relative">
            <Input
              ref={filterRef}
              type="search"
              aria-label={
                ru
                  ? "Фильтр изменённых файлов по пути"
                  : "Filter changed files by path"
              }
              placeholder={
                ru ? "Найти файлы, например *.md" : "Find files, e.g. *.md"
              }
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={fileFilter}
              className="h-8 pr-7 text-xs pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
              onChange={(event) => {
                setClosed(new Set());
                onFileFilterChange(event.target.value);
              }}
              onKeyDown={(event) => {
                if (isNonImeKey(event, "Escape")) onFileFilterChange("");
              }}
            />
            {fileFilter ? (
              <button
                type="button"
                aria-label={ru ? "Сбросить фильтр файлов" : "Clear file filter"}
                className="absolute inset-y-0 right-1 px-1 text-muted-foreground"
                onClick={() => {
                  onFileFilterChange("");
                  filterRef.current?.focus();
                }}
              >
                <Icon name="X" className="size-3.5" />
              </button>
            ) : null}
          </div>
          <ul ref={listRef} className="min-h-0 flex-1 overflow-auto">
            {flat ? files.map(fileRow) : folderRows(root)}
          </ul>
          {files.length ? (
            <span className="shrink-0 border-t border-border pt-1.5 pl-1 text-2xs tabular-nums text-muted-foreground">
              {viewedLabel}
            </span>
          ) : null}
        </>
      ) : null}
    </nav>
  );
}
