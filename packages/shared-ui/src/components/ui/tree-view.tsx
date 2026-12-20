import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEventHandler,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { isNonImeKey } from "../../lib/ime-keyboard";
import { cn } from "../../lib/utils";
import { Icon } from "./icon";
import { LIST_HOVER_TRANSITION } from "./motion";

export const TREE_INDENT_STEP_PX = 16;
const TREE_BASE_PADDING_PX = 4;
const TREE_CHEVRON_SLOT_PX = 16;
const TREE_ITEM_SELECTOR = '[role="treeitem"]';

export function treeRowPaddingLeft(level: number): number {
  return TREE_BASE_PADDING_PX + (Math.max(level, 1) - 1) * TREE_INDENT_STEP_PX;
}

export function treeGuideLeft(parentLevel: number): number {
  return treeRowPaddingLeft(parentLevel) + TREE_CHEVRON_SLOT_PX / 2;
}

const TREE_LEVEL_TEXT_CLASS = [
  "text-sm font-medium text-foreground",
  "text-sm",
  "text-xs",
] as const;

export function treeLevelTextClass(level: number): string {
  const index = Math.min(Math.max(level, 1), TREE_LEVEL_TEXT_CLASS.length) - 1;
  return TREE_LEVEL_TEXT_CLASS[index]!;
}

export const TREE_ROW_CLASS =
  "flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 text-left";

export const TREE_ROW_INTERACTIVE_CLASS = cn(
  LIST_HOVER_TRANSITION,
  "cursor-pointer hover:bg-state-hover active:bg-state-active",
);

export const TREE_ROW_SELECTED_CLASS = "bg-state-active hover:bg-state-active";

const TREE_ROW_FOCUS_CLASS =
  "[:focus-visible>&]:ring-1 [:focus-visible>&]:ring-ring [:focus-visible>&]:ring-inset";

const TREE_GROUP_GUIDE_CLASS =
  "bg-[linear-gradient(var(--color-border),var(--color-border))] bg-[length:1px_100%] bg-no-repeat";

const TREE_CHEVRON_SLOT_CLASS =
  "inline-flex size-4 shrink-0 items-center justify-center text-subtle-foreground";

interface TreeFocusState {
  activeId: string | null;
  setActiveId: (id: string) => void;
  release: (id: string) => void;
}

const TreeFocusContext = createContext<TreeFocusState | null>(null);

function renderedItems(root: HTMLElement): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      TREE_ITEM_SELECTOR + ":not([data-tree-reveal][inert] *)",
    ),
  ];
}

function focusItem(item: Element | null | undefined): boolean {
  if (!(item instanceof HTMLElement)) return false;
  item.focus();
  return true;
}

export function TreeView({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const rootRef = useRef<HTMLUListElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const release = useCallback(
    (id: string) =>
      setActiveId((current) => (current === id ? null : current)),
    [],
  );
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const root = rootRef.current;
    if (root === null || !(event.target instanceof HTMLElement)) return;
    const current = event.target.closest<HTMLElement>(TREE_ITEM_SELECTOR);
    if (current === null || current !== event.target) return;
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    )
      return;
    const items = renderedItems(root);
    const index = items.indexOf(current);
    const target =
      event.key === "ArrowDown"
        ? items[index + 1]
        : event.key === "ArrowUp"
          ? items[index - 1]
          : event.key === "Home"
            ? items[0]
            : event.key === "End"
              ? items.at(-1)
              : undefined;
    event.preventDefault();
    focusItem(target);
  };
  return (
    <TreeFocusContext.Provider value={{ activeId, setActiveId, release }}>
      <ul
        ref={rootRef}
        role="tree"
        aria-label={label}
        tabIndex={activeId === null ? 0 : -1}
        onFocus={(event) => {
          if (event.target !== event.currentTarget) return;
          focusItem(event.currentTarget.querySelector(TREE_ITEM_SELECTOR));
        }}
        onKeyDown={onKeyDown}
        className={cn("outline-none", className)}
      >
        {children}
      </ul>
    </TreeFocusContext.Provider>
  );
}

export function TreeChevron({ expanded }: { expanded: boolean }) {
  return (
    <Icon
      name="ChevronRight"
      aria-hidden="true"
      className={cn(
        "size-3 transition-transform duration-150 motion-reduce:transition-none",
        expanded && "rotate-90",
      )}
    />
  );
}

export interface TreeDisclosure {
  handle: ReactNode;
  description: string;
  onKeyDown: (event: KeyboardEvent<HTMLLIElement>) => void;
  onBlur: FocusEventHandler<HTMLLIElement>;
  progress: number;
}

export function TreeItem({
  id,
  level,
  label,
  expanded,
  onExpandedChange,
  disclosure,
  onActivate,
  onContextMenu,
  selected = false,
  title,
  className,
  children,
  group,
}: {
  id: string;
  level: number;
  label: string;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  disclosure?: TreeDisclosure;
  onActivate?: () => void;
  onContextMenu?: (event: MouseEvent<HTMLDivElement>) => void;
  selected?: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
  group?: ReactNode;
}) {
  const focus = useContext(TreeFocusContext);
  const release = focus?.release;
  useLayoutEffect(() => () => release?.(id), [id, release]);
  const expandable = expanded !== undefined;
  const interactive = expandable || onActivate !== undefined;
  const toggle = () => onExpandedChange?.(!expanded);
  const activate = () => {
    if (expandable) toggle();
    else onActivate?.();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.target !== event.currentTarget) return;
    if (disclosure) {
      disclosure.onKeyDown(event);
      if (event.defaultPrevented) return;
    }
    const item = event.currentTarget;
    if (isNonImeKey(event, "Enter") || event.key === " ") {
      event.preventDefault();
      activate();
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (!expandable) return;
      if (expanded !== true) toggle();
      else
        focusItem(
          item.querySelector(
            disclosure
              ? `:scope > [data-tree-reveal] > [role="group"] > ${TREE_ITEM_SELECTOR}`
              : `:scope > [role="group"] > ${TREE_ITEM_SELECTOR}`,
          ),
        );
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (expandable && expanded === true) toggle();
      else focusItem(item.parentElement?.closest(TREE_ITEM_SELECTOR));
    }
  };
  const groupList =
    expandable && group !== undefined && (expanded || disclosure) ? (
      <ul
        role="group"
        style={{ backgroundPositionX: treeGuideLeft(level) }}
        className={cn(
          TREE_GROUP_GUIDE_CLASS,
          disclosure && "min-h-0 overflow-hidden",
        )}
      >
        {group}
      </ul>
    ) : null;
  return (
    <li
      role="treeitem"
      aria-level={level}
      aria-label={label}
      aria-expanded={expandable ? expanded : undefined}
      aria-description={disclosure?.description}
      onBlur={disclosure?.onBlur}
      aria-selected={selected}
      tabIndex={focus?.activeId === id ? 0 : -1}
      data-tree-item-id={id}
      onFocus={(event) => {
        if (event.target === event.currentTarget) focus?.setActiveId(id);
      }}
      onKeyDown={onKeyDown}
      className="outline-none"
    >
      <div
        data-tree-row=""
        title={title}
        onClick={interactive ? activate : undefined}
        onContextMenu={onContextMenu}
        style={{ paddingLeft: treeRowPaddingLeft(level) }}
        className={cn(
          TREE_ROW_CLASS,
          TREE_ROW_FOCUS_CLASS,
          interactive && TREE_ROW_INTERACTIVE_CLASS,
          selected && TREE_ROW_SELECTED_CLASS,
          className,
        )}
      >
        {disclosure?.handle ?? (
          <span aria-hidden="true" className={TREE_CHEVRON_SLOT_CLASS}>
            {expandable ? <TreeChevron expanded={expanded} /> : null}
          </span>
        )}
        {children}
      </div>
      {disclosure ? (
        <div
          data-tree-reveal=""
          inert={!expanded}
          aria-hidden={!expanded}
          className="grid overflow-hidden transition-[grid-template-rows,opacity] duration-150 ease-out motion-reduce:transition-none"
          style={{
            gridTemplateRows: disclosure.progress + "fr",
            opacity: disclosure.progress,
          }}
        >
          {groupList}
        </div>
      ) : (
        groupList
      )}
    </li>
  );
}
