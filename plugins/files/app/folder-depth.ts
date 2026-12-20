import type { TreeNode } from "@/components/ui/file-tree";

const MAX_PREVIEW_ROWS = 400;

export function planFolderDepth(root: TreeNode, expanded: ReadonlySet<string>) {
  const levels = new Map<string, number>();
  const visible = new Set<string>();
  let rows = 0;
  let base = 0;
  let max = 0;
  let layer = [{ node: root, reachable: true }];
  while (layer.length) {
    for (const { node } of layer) rows += node.children.length;
    if (rows > MAX_PREVIEW_ROWS) break;
    max++;
    const next: typeof layer = [];
    for (const { node, reachable } of layer) {
      const open = reachable && expanded.has(node.path);
      if (open) {
        visible.add(node.path);
        base = max;
      }
      levels.set(node.path, max);
      for (const child of node.children) {
        if (child.kind === "directory" && child.children.length)
          next.push({ node: child, reachable: open });
      }
    }
    layer = next;
  }
  for (const [path, level] of levels) {
    if (!visible.has(path) && level <= base) levels.set(path, base + 1);
  }
  return { base, max, levels, limited: layer.length > 0 };
}

export type DepthPlan = ReturnType<typeof planFolderDepth>;

export function applyFolderDepth(
  expanded: Set<string>,
  root: string,
  plan: DepthPlan,
  depth: number,
) {
  if (depth === plan.base) return expanded;
  const next = new Set(expanded);
  for (const path of expanded) {
    if (path === root || path.startsWith(root + "/")) next.delete(path);
  }
  for (const [path, step] of plan.levels) {
    if (step <= depth) next.add(path);
  }
  return next;
}
