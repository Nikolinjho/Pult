import { useMemo, useState } from "react";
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
import { buildTree, filterTree } from "@/components/ui/file-tree";
import { FileTree } from "./app/FileTree.js";
import { filesContract } from "./contract.js";

function WorkspaceTree({ environmentId }: { environmentId: string }) {
  const ru = useUiPreference("appearance.language") === "ru";
  const navigate = usePultNavigate();
  const [query, setQuery] = useState("");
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
          ? "У треда пока нет workspace."
          : "This thread has no workspace folder yet."
        : filtered.nodes.length === 0
          ? query.trim()
            ? ru
              ? "Совпадений нет. Измени или очисти запрос."
              : "No matches. Change or clear the search."
            : ru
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
          <Icon name="RotateCcw" aria-hidden />
        </Button>
      </div>
      {tree.data?.root && (
        <span
          className="truncate px-2 text-xs text-muted-foreground max-md:pointer-coarse:break-words max-md:pointer-coarse:whitespace-normal"
          title={tree.data.root}
        >
          {tree.data.root}
        </span>
      )}
      {status && (
        <span
          role={tree.error ? "alert" : "status"}
          className={
            tree.error
              ? "p-2 text-destructive-text"
              : "p-2 text-muted-foreground"
          }
        >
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
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <FileTree
          nodes={filtered.nodes}
          searching={query.trim() !== ""}
          ru={ru}
          onOpen={(path) =>
            navigate.experimental_openFilePreview({
              target: { kind: "workspace", environmentId, path },
              location: null,
            })
          }
        />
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
          ? "У треда пока нет workspace."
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
