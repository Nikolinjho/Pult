import {
  memo,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { Icon } from "@/components/ui/icon";
import { TreeItem, TreeView } from "@/components/ui/tree-view";
import type { TreeNode } from "@/components/ui/file-tree";
import { COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { usePrefersReducedMotion } from "@/components/ui/hooks/use-media-query";
import { applyFolderDepth } from "./folder-depth.js";
import { useFolderDepth, type DepthPreview } from "./use-folder-depth.js";

type TreeState = {
  ru: boolean;
  searching: boolean;
  reducedMotion: boolean;
  expanded: Set<string>;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  onOpen: (path: string) => void;
};

function rows(
  nodes: TreeNode[],
  level: number,
  state: TreeState,
  preview: DepthPreview | null,
) {
  return nodes.map((node) =>
    node.kind === "directory" ? (
      <Folder
        key={node.path}
        node={node}
        level={level}
        state={state}
        ancestor={preview}
      />
    ) : (
      <File key={node.path} node={node} level={level} onOpen={state.onOpen} />
    ),
  );
}

const File = memo(function File({
  node,
  level,
  onOpen,
}: {
  node: TreeNode;
  level: number;
  onOpen: TreeState["onOpen"];
}) {
  return (
    <TreeItem
      id={node.path}
      level={level}
      label={node.name}
      title={node.path}
      className={COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS}
      onActivate={() => onOpen(node.path)}
    >
      <Icon
        name="FileText"
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="truncate">{node.name}</span>
    </TreeItem>
  );
});

function Folder({
  node,
  level,
  state,
  ancestor,
}: {
  node: TreeNode;
  level: number;
  state: TreeState;
  ancestor: DepthPreview | null;
}) {
  const { expanded, setExpanded, searching, ru, reducedMotion } = state;
  const [collapsedResult, setCollapsedResult] = useState<TreeNode | null>(null);
  const gesture = useFolderDepth(
    node,
    expanded,
    !searching && node.children.length > 0,
    ru,
    (plan, depth) =>
      setExpanded((current) =>
        applyFolderDepth(current, node.path, plan, depth),
      ),
  );
  const pending = ancestor ?? gesture.preview;
  const preview =
    pending?.plan.limited && pending.depth === pending.plan.base
      ? null
      : pending;
  const step = preview?.plan.levels.get(node.path) ?? Infinity;
  const fraction = preview
    ? Math.max(0, Math.min(1, preview.depth - step + 1))
    : Number(searching ? collapsedResult !== node : expanded.has(node.path));
  const open = fraction >= 0.5;
  const mounted = open || (preview && preview.peak > step - 1);
  const group = useMemo(
    () =>
      mounted ? rows(node.children, level + 1, state, preview) : undefined,
    [mounted, node.children, level, state, preview],
  );
  return (
    <TreeItem
      id={node.path}
      level={level}
      label={node.name}
      title={node.path}
      className={COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS}
      disclosure={gesture.disclosure(reducedMotion ? Number(open) : fraction)}
      expanded={open}
      onExpandedChange={(next) => {
        if (searching) {
          setCollapsedResult(next ? null : node);
          return;
        }
        setExpanded((current) => {
          const changed = new Set(current);
          if (next) changed.add(node.path);
          else changed.delete(node.path);
          return changed;
        });
      }}
      group={group}
    >
      <Icon
        name={open ? "FolderOpen" : "Folder"}
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="truncate">{node.name}</span>
      {gesture.status && (
        <span
          role="status"
          title={gesture.status}
          className="ml-auto max-w-1/2 truncate text-xs tabular-nums text-file-accent"
        >
          {gesture.status}
        </span>
      )}
    </TreeItem>
  );
}

export function FileTree({
  nodes,
  searching,
  ru,
  onOpen,
}: {
  nodes: TreeNode[];
  searching: boolean;
  ru: boolean;
  onOpen: TreeState["onOpen"];
}) {
  const [expanded, setExpanded] = useState(new Set<string>());
  const reducedMotion = usePrefersReducedMotion();
  if (nodes.length === 0) return null;
  const state = { expanded, setExpanded, searching, reducedMotion, ru, onOpen };
  return (
    <TreeView label={ru ? "Файлы" : "Files"}>
      {rows(nodes, 1, state, null)}
    </TreeView>
  );
}
