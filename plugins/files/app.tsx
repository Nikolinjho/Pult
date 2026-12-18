import { useMemo, useState, type ReactNode } from "react";
import {
  definePluginApp,
  experimental_useRpcQuery as useRpcQuery,
  experimental_useTabVisible as useTabVisible,
  experimental_useUiPreference as useUiPreference,
  usePultNavigate,
  type ExperimentalThreadTabProps,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Icon } from "@/components/ui/icon";
import { TreeItem, TreeView } from "@/components/ui/tree-view";
import { buildTree, filterTree, type TreeNode } from "@/components/ui/file-tree";
import { filesContract } from "./contract.js";

function WorkspaceTree({ environmentId }: { environmentId: string }) {
  const ru = useUiPreference("appearance.language") === "ru";
  const navigate = usePultNavigate();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(new Set<string>());
  const tree = useRpcQuery({
    contract: filesContract,
    method: "tree",
    input: { environmentId },
    enabled: useTabVisible(),
  });
  const nodes = useMemo(() => buildTree(tree.data?.entries ?? []), [tree.data]);
  const filtered = useMemo(() => filterTree(nodes, query), [nodes, query]);
  const search = ru ? "Поиск файлов" : "Search files";
  const refresh = ru ? "Обновить дерево файлов" : "Refresh file tree";
  function rows(items: TreeNode[], level: number): ReactNode {
    return items.map((node) => {
      const folder = node.kind === "directory";
      const open = expanded.has(node.path) || filtered.expand.has(node.path);
      return (
        <TreeItem
          key={node.path}
          id={node.path}
          level={level}
          label={node.name}
          title={node.path}
          expanded={folder ? open : undefined}
          onExpandedChange={(next) =>
            setExpanded((current) => {
              const changed = new Set(current);
              if (next) changed.add(node.path);
              else changed.delete(node.path);
              return changed;
            })
          }
          onActivate={
            folder
              ? undefined
              : () =>
                  navigate.experimental_openFilePreview({
                    target: {
                      kind: "workspace",
                      environmentId,
                      path: node.path,
                    },
                    location: null,
                  })
          }
          group={folder && open ? rows(node.children, level + 1) : undefined}
        >
          <Icon
            name={folder ? (open ? "FolderOpen" : "Folder") : "FileText"}
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
          />
          <span className="truncate">{node.name}</span>
        </TreeItem>
      );
    });
  }
  const status = tree.error
    ? ru
      ? "Не удалось загрузить файлы. Обнови список."
      : "Could not load files. Refresh to retry."
    : tree.isLoading
      ? ru
        ? "Загрузка файлов…"
        : "Loading files…"
      : tree.data?.root === null
        ? ru
          ? "У треда пока нет рабочей папки."
          : "This thread has no workspace folder yet."
        : filtered.nodes.length === 0
          ? ru
            ? "Файлов не найдено"
            : "No files found"
          : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 text-sm">
      <div className="flex items-center gap-1">
        <Input
          type="search"
          className="min-w-0 flex-1"
          value={query}
          aria-label={search}
          placeholder={search}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={refresh}
          disabled={tree.isFetching}
          onClick={() => void tree.refetch()}
        >
          <Icon name="RefreshCw" aria-hidden />
        </Button>
      </div>
      {tree.data?.root && (
        <span
          className="truncate px-2 text-xs text-muted-foreground"
          title={tree.data.root}
        >
          {tree.data.root}
        </span>
      )}
      {status && (
        <span role="status" className="p-2 text-muted-foreground">
          {status}
        </span>
      )}
      {tree.data?.truncated && (
        <span className="px-2 text-xs text-muted-foreground">
          {ru
            ? "Показаны первые 10 000 объектов."
            : "Only the first 10,000 entries are shown."}
        </span>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <TreeView label={ru ? "Файлы" : "Files"}>
          {rows(filtered.nodes, 1)}
        </TreeView>
      </div>
    </div>
  );
}

export function FilesTab({ environment }: ExperimentalThreadTabProps) {
  const ru = useUiPreference("appearance.language") === "ru";
  if (!environment)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        {ru
          ? "У треда пока нет рабочей папки."
          : "This thread has no workspace folder yet."}
      </p>
    );
  return <WorkspaceTree key={environment.id} environmentId={environment.id} />;
}

export default definePluginApp((app) => {
  app.slots.experimental_tab({
    context: { kind: "thread" },
    availability: "fixed",
    id: "files",
    title: "Files",
    icon: "FolderOpen",
    layout: "flush",
    component: FilesTab,
  });
});
