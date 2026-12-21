import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import {
  ancestorsOf,
  buildTree,
  filterTree,
  type FlatEntry,
  type TreeNode,
} from "../lib/file-tree.js";
import { copy } from "../lib/editor-commands.js";
import {
  clampTreeHeight,
  MIN_TREE_HEIGHT,
  readStoredTreeHeight,
  storeTreeHeight,
} from "../lib/file-tree-height.js";
import { ContextMenu, type ContextMenuState } from "./ContextMenu.js";
import { TreeItem, TreeView } from "@/components/ui/tree-view";
import { cn } from "@/lib/utils";
import { isNonImeKey } from "@/lib/ime-keyboard";

export interface FileTreePanelProps {
  ru: boolean;
  onRetry: () => void;
  entries: readonly FlatEntry[];
  root: string;
  isLoading: boolean;
  error: string | null;
  truncated: boolean;
  activePath: string;
  background: string | null;
  onOpenFile: (path: string) => void;
  onClose: () => void;
}

export function FileTreePanel({
  ru,
  onRetry,
  background,
  entries,
  root,
  isLoading,
  error,
  truncated,
  activePath,
  onOpenFile,
  onClose,
}: FileTreePanelProps) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set(ancestorsOf(activePath)),
  );
  const [collapsedMatches, setCollapsedMatches] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [requested, setRequested] = useState(readStoredTreeHeight);
  const dragStart = useRef<number | null>(null);
  const pendingHeight = useRef<number | null>(null);
  const [available, setAvailable] = useState(() => window.innerHeight);
  const height = clampTreeHeight(requested, available);

  useLayoutEffect(() => {
    const parent = panelRef.current?.parentElement;
    if (!parent) return;
    const read = () => parent.clientHeight;
    setAvailable(read());
    return observeSharedResize(parent, { read, write: setAvailable });
  }, []);

  const openMenu = (
    trigger: HTMLElement,
    path: string,
    x: number,
    y: number,
  ) => {
    const name = path.split("/").at(-1) ?? path;
    setMenu({
      trigger,
      x,
      y,
      items: [
        {
          label: ru ? "Скопировать абсолютный путь" : "Copy absolute path",
          onSelect: () =>
            void copy(
              root === ""
                ? path
                : root.includes("\\")
                  ? `${root}\\${path.replace(/\//g, "\\")}`
                  : `${root}/${path}`,
              ru ? "Абсолютный путь скопирован" : "Absolute path copied",
              ru,
            ),
        },
        {
          label: ru ? "Скопировать относительный путь" : "Copy relative path",
          onSelect: () =>
            void copy(
              path,
              ru ? "Относительный путь скопирован" : "Relative path copied",
              ru,
            ),
        },
        {
          label: ru ? "Скопировать имя файла" : "Copy filename",
          onSelect: () =>
            void copy(
              name,
              ru ? "Имя файла скопировано" : "Filename copied",
              ru,
            ),
        },
      ],
    });
  };

  const tree = useMemo(() => buildTree(entries), [entries]);
  const filtered = useMemo(() => filterTree(tree, query), [tree, query]);

  useEffect(() => {
    setExpanded((current) => {
      const next = new Set(current);
      for (const ancestor of ancestorsOf(activePath)) next.add(ancestor);
      return next;
    });
  }, [activePath]);

  useEffect(() => {
    panelRef.current
      ?.querySelector('[role="treeitem"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activePath, entries.length]);

  const effectiveExpanded = useMemo(() => {
    if (filtered.expand.size === 0) return expanded;
    const matches = new Set(filtered.expand);
    for (const path of collapsedMatches) matches.delete(path);
    return matches;
  }, [expanded, filtered.expand, collapsedMatches]);

  const toggle = (path: string) => {
    const update = query.trim() ? setCollapsedMatches : setExpanded;
    update((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <div
      ref={panelRef}
      style={{
        height,
        ...(background === null ? {} : { backgroundColor: background }),
      }}
      className={cn(
        "flex shrink-0 flex-col",
        background === null && "bg-surface-recessed",
      )}
    >
      <div className="flex h-9 shrink-0 items-center gap-1.5 bg-surface-raised px-4">
        <input
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCollapsedMatches(new Set());
          }}
          onKeyDown={(event) => {
            if (!isNonImeKey(event, "Escape")) return;
            event.stopPropagation();
            if (query !== "") setQuery("");
            else onClose();
          }}
          placeholder={ru ? "Фильтр файлов…" : "Filter files…"}
          aria-label={ru ? "Фильтр файлов" : "Filter files"}
          spellCheck={false}
          className={cn(
            "h-6 min-w-0 flex-1 rounded-sm bg-state-hover px-2 text-sm text-foreground",
            "placeholder:text-muted-foreground",
            "focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none",
          )}
        />
        <button
          type="button"
          onClick={onClose}
          title={ru ? "Скрыть файлы" : "Hide files"}
          aria-label={ru ? "Скрыть файлы" : "Hide files"}
          className={cn(
            "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md",
            "text-muted-foreground transition-colors hover:bg-state-hover hover:text-foreground",
            "focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none",
          )}
        >
          <svg viewBox="0 0 24 24" fill="none" className="size-3.5" aria-hidden>
            <path
              d="M18 6L6 18M6 6l12 12"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1"
        onKeyDown={(event) => {
          if (
            event.key !== "ContextMenu" &&
            !(event.shiftKey && event.key === "F10")
          )
            return;
          const item = event.target;
          if (!(item instanceof HTMLElement) || !item.dataset.treeItemId)
            return;
          event.preventDefault();
          event.stopPropagation();
          const rect = item.getBoundingClientRect();
          openMenu(item, item.dataset.treeItemId, rect.left + 8, rect.top + 8);
        }}
      >
        {error !== null ? (
          <Message tone="error">
            {ru ? "Не удалось загрузить файлы." : "Could not load files."}{" "}
            {error}{" "}
            <button
              type="button"
              className="cursor-pointer rounded-sm underline underline-offset-2 focus-visible:ring-1 focus-visible:ring-ring"
              onClick={onRetry}
            >
              {ru ? "Повторить" : "Retry"}
            </button>
          </Message>
        ) : isLoading ? (
          <Message>{ru ? "Загрузка файлов…" : "Loading files…"}</Message>
        ) : filtered.nodes.length === 0 ? (
          <Message>
            {query.trim() === ""
              ? ru
                ? "Файлов нет"
                : "No files"
              : ru
                ? `По запросу «${query}» ничего не найдено`
                : `No files match “${query}”`}
          </Message>
        ) : (
          <TreeView label={ru ? "Файлы" : "Files"}>
            <Rows
              activePath={activePath}
              expanded={effectiveExpanded}
              level={1}
              nodes={filtered.nodes}
              onContextMenu={(event, node) => {
                event.preventDefault();
                const item =
                  event.currentTarget.closest<HTMLElement>('[role="treeitem"]');
                if (item)
                  openMenu(item, node.path, event.clientX, event.clientY);
              }}
              onOpenFile={onOpenFile}
              onToggle={toggle}
            />
          </TreeView>
        )}
        {truncated && error === null ? (
          <Message>
            {ru
              ? `Показаны первые ${entries.length.toLocaleString("ru")} объектов.`
              : `Showing the first ${entries.length.toLocaleString("en")} entries.`}
          </Message>
        ) : null}
      </div>
      <ContextMenu state={menu} onClose={closeMenu} />
      <ResizeHandle
        ru={ru}
        height={height}
        maxHeight={clampTreeHeight(available, available)}
        onResizeStart={() => {
          dragStart.current = height;
        }}
        onResize={(delta) => {
          const next = clampTreeHeight(
            (dragStart.current ?? height) + delta,
            available,
          );
          pendingHeight.current = next;
          setRequested(next);
        }}
        onResizeEnd={() => {
          dragStart.current = null;
          if (pendingHeight.current !== null)
            storeTreeHeight(pendingHeight.current);
          pendingHeight.current = null;
        }}
      />
    </div>
  );
}

function ResizeHandle({
  ru,
  height,
  maxHeight,
  onResize,
  onResizeEnd,
  onResizeStart,
}: {
  ru: boolean;
  height: number;
  maxHeight: number;
  onResize: (deltaY: number) => void;
  onResizeEnd: () => void;
  onResizeStart: () => void;
}) {
  const dividerRef = useRef<HTMLDivElement | null>(null);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    const pointerId = event.pointerId;
    const startY = event.clientY;
    const divider = dividerRef.current;
    if (divider !== null) divider.dataset.dragging = "true";
    onResizeStart();
    target.setPointerCapture(pointerId);

    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      onResize(moveEvent.clientY - startY);
    };
    const finish = (finishEvent: PointerEvent) => {
      if (finishEvent.pointerId !== pointerId) return;
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", finish);
      target.removeEventListener("pointercancel", finish);
      if (target.hasPointerCapture(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
      if (divider !== null) delete divider.dataset.dragging;
      onResizeEnd();
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", finish);
    target.addEventListener("pointercancel", finish);
  };

  return (
    <div
      ref={dividerRef}
      role="separator"
      aria-label={ru ? "Изменить высоту дерева файлов" : "Resize the file tree"}
      aria-valuemin={MIN_TREE_HEIGHT}
      aria-valuemax={maxHeight}
      aria-valuenow={height}
      aria-orientation="horizontal"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp") onResize(-KEYBOARD_RESIZE_STEP_PX);
        else if (event.key === "ArrowDown") onResize(KEYBOARD_RESIZE_STEP_PX);
        else return;
        event.preventDefault();
        onResizeEnd();
      }}
      className={cn(
        "relative z-10 h-px shrink-0 cursor-row-resize bg-border transition-colors",
        "hover:bg-ring/40 data-[dragging]:bg-ring/40",
        "focus-visible:bg-ring focus-visible:outline-none",
      )}
    >
      <div
        aria-hidden
        onPointerDown={handlePointerDown}
        className="absolute -top-1.5 left-0 h-3 w-full cursor-row-resize touch-none bg-transparent"
      />
    </div>
  );
}

const KEYBOARD_RESIZE_STEP_PX = 24;

function Rows({
  activePath,
  expanded,
  level,
  nodes,
  onContextMenu,
  onOpenFile,
  onToggle,
}: {
  activePath: string;
  expanded: ReadonlySet<string>;
  level: number;
  nodes: readonly TreeNode[];
  onContextMenu: (event: React.MouseEvent, node: TreeNode) => void;
  onOpenFile: (path: string) => void;
  onToggle: (path: string) => void;
}) {
  return (
    <>
      {nodes.map((node) => {
        const isDirectory = node.kind === "directory";
        const isOpen = isDirectory && expanded.has(node.path);
        const isActive = !isDirectory && node.path === activePath;
        return (
          <TreeItem
            key={node.path}
            id={node.path}
            level={level}
            label={node.name}
            title={node.path}
            expanded={isDirectory ? isOpen : undefined}
            onExpandedChange={() => onToggle(node.path)}
            onActivate={() => onOpenFile(node.path)}
            onContextMenu={(event) => onContextMenu(event, node)}
            selected={isActive}
            className={cn(
              "h-6 rounded-none text-sm",
              isActive ? "font-medium text-file-accent" : "text-foreground",
            )}
            group={
              isDirectory ? (
                <Rows
                  activePath={activePath}
                  expanded={expanded}
                  level={level + 1}
                  nodes={node.children}
                  onContextMenu={onContextMenu}
                  onOpenFile={onOpenFile}
                  onToggle={onToggle}
                />
              ) : undefined
            }
          >
            <span className="truncate">{node.name}</span>
          </TreeItem>
        );
      })}
    </>
  );
}

function Message({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: "error";
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "break-words px-3 py-2 text-sm",
        tone === "error" ? "text-destructive-text" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}
