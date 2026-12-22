import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  buildChronologicalThreadList,
  getProjectThreadItemDescendants,
  type ProjectThreadItem,
  type ProjectThreadNode,
} from "@pult/client-core";
import {
  TreeItem,
  TreeView,
  treeLevelTextClass,
} from "@pult/shared-ui/tree-view";
import { useLanguage, useTranslate } from "@/lib/i18n";
import type { ThreadListEntry } from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { ProjectSelector } from "@/components/pickers/ProjectSelector";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { EmptyStatePanel } from "@pult/shared-ui/empty-state";
import { Icon, type IconName } from "@pult/shared-ui/icon";
import { Input } from "@pult/shared-ui/input";
import { Pill } from "@pult/shared-ui/pill";
import { ThreadUnarchiveButton } from "@/components/thread/ThreadUnarchiveButton";
import { useUnarchiveThread } from "@/hooks/mutations/thread-state-mutations";
import {
  hasThreadSearchableQuery,
  useArchivedThreads,
  useThreadSearch,
  type UseArchivedThreadsFilters,
} from "@/hooks/queries/thread-queries";
import { useSidebarNavigation } from "@/hooks/queries/sidebar-navigation-query";
import type { ArchivedThreadsKindFilter } from "@/hooks/queries/query-keys";
import { getThreadRoutePath } from "@/lib/route-paths";
import { formatRelativeTime } from "@/lib/relative-time";
import { getThreadDisplayTitle } from "@/lib/thread-title";
import {
  ThreadTitle,
  useResolveThreadTitle,
} from "@/components/thread/ThreadTitleMentions";
import { CHILD_THREAD_NOUN } from "@/lib/child-thread-copy";

const ALL_PROJECTS = "all";
const ARCHIVED_THREAD_SEARCH_LIMIT = 50;

const KIND_OPTIONS: ReadonlyArray<{
  label: string;
  value: ArchivedThreadsKindFilter;
}> = [
  { label: "All threads", value: "all" },
  { label: "Threads", value: "root" },
  { label: "Child threads", value: "child" },
];

interface ArchiveFilterMenuProps<T extends string> {
  icon: IconName;
  name: string;
  label: string;
  options: ReadonlyArray<{ label: string; value: T }>;
  onChange: (value: T) => void;
  value: T;
}

function ArchiveFilterMenu<T extends string>({
  icon,
  label,
  name,
  onChange,
  options,
  value,
}: ArchiveFilterMenuProps<T>) {
  const t = useTranslate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`${t(name)}: ${t(label)}`}
          className="h-8 min-w-36 justify-between gap-2 px-3 text-xs font-normal"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Icon name={icon} className="size-3.5 shrink-0" />
            <span className="truncate">{t(label)}</span>
          </span>
          <Icon name="ChevronDown" className="size-3.5 shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {options.map((option) => (
          <DropdownMenuItem
            key={option.value}
            role="menuitemradio"
            aria-checked={option.value === value}
            onSelect={() => onChange(option.value)}
          >
            <span className="min-w-0 flex-1 truncate">{t(option.label)}</span>
            {option.value === value ? (
              <Icon name="Check" className="size-3.5" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function filterArchivedThreadsBySearch(
  threads: ThreadListEntry[],
  search: string,
  resolveTitle: (title: string) => string,
): ThreadListEntry[] {
  const normalizedSearch = search.trim().toLocaleLowerCase();
  if (normalizedSearch.length === 0) return threads;
  return threads.filter((thread) => {
    const title = getThreadDisplayTitle(thread);
    return [title, resolveTitle(title)].some((text) =>
      text.toLocaleLowerCase().includes(normalizedSearch),
    );
  });
}

function ArchivedThreadRow({
  node,
  initiallyExpanded,
  pendingId,
  onUnarchive,
}: {
  node: ProjectThreadNode;
  initiallyExpanded: boolean;
  pendingId: string | undefined;
  onUnarchive: (id: string) => void;
}) {
  const { thread, children, depth } = node;
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const t = useTranslate();
  const [now] = useState(Date.now);
  const language = useLanguage();
  const navigate = useNavigate();
  const resolveTitle = useResolveThreadTitle();
  const title = getThreadDisplayTitle(thread);
  const to = getThreadRoutePath({
    projectId: thread.projectId,
    threadId: thread.id,
  });
  return (
    <TreeItem
      id={thread.id}
      level={depth + 1}
      label={resolveTitle(title)}
      expanded={children.length > 0 ? expanded : undefined}
      onExpandedChange={setExpanded}
      onActivate={() => void navigate(to)}
      className="min-h-14 gap-2 py-2.5 pr-3"
      group={
        expanded &&
        children.map((child) => (
          <ArchivedThreadRow
            key={child.node.thread.id}
            node={child.node}
            initiallyExpanded={initiallyExpanded}
            pendingId={pendingId}
            onUnarchive={onUnarchive}
          />
        ))
      }
    >
      <Link
        className="min-w-0 flex-1"
        to={to}
        onClick={(event) => event.stopPropagation()}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ThreadTitle
            title={title}
            className={treeLevelTextClass(depth + 1)}
          />
          {depth === 0 && thread.parentThreadId !== null && (
            <Pill variant="outline" className="shrink-0">
              <span className="inline-flex items-center gap-1 align-middle">
                <Icon name="ChildThread" className="size-3" aria-hidden />
                <span className="max-md:sr-only">{t(CHILD_THREAD_NOUN)}</span>
              </span>
            </Pill>
          )}
          {children.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {children.length}
            </span>
          )}
        </span>
        {thread.archivedAt !== null && (
          <span className="mt-0.5 block text-xs text-subtle-foreground">
            {t("Archived {time}").replace(
              "{time}",
              formatRelativeTime({
                timestamp: thread.archivedAt,
                now,
                language,
              }),
            )}
          </span>
        )}
      </Link>
      <ThreadUnarchiveButton
        variant="secondary"
        isPending={pendingId === thread.id}
        onUnarchive={(event) => {
          event.stopPropagation();
          onUnarchive(thread.id);
        }}
      />
    </TreeItem>
  );
}

export function ArchivedThreadsSettingsSection() {
  const t = useTranslate();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<ArchivedThreadsKindFilter>("all");
  const [projectId, setProjectId] = useState(ALL_PROJECTS);
  const sidebarNavigation = useSidebarNavigation();
  const searchIsActive = hasThreadSearchableQuery(search);
  const archivedThreadsQuery = useArchivedThreads(
    {
      ...(projectId === ALL_PROJECTS ? {} : { projectId }),
      kind,
    } satisfies UseArchivedThreadsFilters,
    { enabled: !searchIsActive },
  );
  const threadSearch = useThreadSearch({
    active: searchIsActive,
    limitPerGroup: ARCHIVED_THREAD_SEARCH_LIMIT,
    query: search,
  });
  const unarchiveThread = useUnarchiveThread();
  const resolveTitle = useResolveThreadTitle();

  const projects = useMemo(() => {
    if (!sidebarNavigation.data) return [];
    return [
      sidebarNavigation.data.personalProject,
      ...sidebarNavigation.data.projects,
    ];
  }, [sidebarNavigation.data]);
  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id, project.name])),
    [projects],
  );

  const archivedThreads = useMemo(() => {
    const threads = searchIsActive
      ? (threadSearch.data?.archived.results.map((result) => result.thread) ??
        [])
      : (archivedThreadsQuery.data?.pages ?? []).flat();
    const filteredThreads = threads.filter(
      (thread) =>
        thread.archivedAt !== null &&
        (projectId === ALL_PROJECTS || thread.projectId === projectId) &&
        (kind === "all" ||
          (thread.parentThreadId !== null) === (kind === "child")),
    );
    return searchIsActive
      ? filteredThreads
      : filterArchivedThreadsBySearch(filteredThreads, search, resolveTitle);
  }, [
    archivedThreadsQuery.data,
    kind,
    projectId,
    search,
    searchIsActive,
    threadSearch.data,
    resolveTitle,
  ]);

  const groupedThreads = useMemo(() => {
    const groups = new Map<string, ProjectThreadItem[]>();
    const roots = buildChronologicalThreadList(archivedThreads, () => 0);
    for (const root of roots) {
      const projectId = root.node.thread.projectId;
      const group = groups.get(projectId);
      if (group) group.push(root);
      else groups.set(projectId, [root]);
    }
    return Array.from(groups, ([id, roots]) => ({
      id,
      roots,
      count: getProjectThreadItemDescendants(roots).length,
    }));
  }, [archivedThreads]);
  const initiallyExpanded = search.trim().length > 0 || kind === "child";

  const selectedKindLabel =
    KIND_OPTIONS.find((option) => option.value === kind)?.label ??
    "All threads";
  const isInitialLoading = searchIsActive
    ? threadSearch.isDebouncing ||
      (threadSearch.isLoading && threadSearch.data === undefined)
    : archivedThreadsQuery.isPending;

  return (
    <section className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-foreground">
          {t("Archived threads")}
        </h2>
        <p className="mt-1 text-xs text-subtle-foreground">
          {t("Find and restore archived threads from across your projects.")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Icon
            name="Search"
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle-foreground"
          />
          <Input
            aria-label={t("Search archived threads")}
            className="h-8 pl-8 text-xs"
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("Search archived threads…")}
            value={search}
          />
        </div>
        <ArchiveFilterMenu
          icon="SlidersHorizontal"
          name="Thread type"
          label={selectedKindLabel}
          onChange={setKind}
          options={KIND_OPTIONS}
          value={kind}
        />
        <ProjectSelector
          projects={projects}
          value={projectId}
          onChange={(value) => setProjectId(value ?? ALL_PROJECTS)}
          allProjectsValue={ALL_PROJECTS}
          variant="outline"
          modal={false}
          className="min-w-36 justify-between gap-2 px-3 font-normal"
        />
      </div>

      {isInitialLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {t("Loading archived threads…")}
        </p>
      ) : archivedThreads.length === 0 ? (
        <EmptyStatePanel className="py-8">
          {search.trim().length > 0
            ? t("No archived threads match your search.")
            : t("No archived threads match these filters.")}
        </EmptyStatePanel>
      ) : (
        <div className="space-y-6">
          {groupedThreads.map(({ id, roots, count }) => {
            const name = projectNames.get(id) ?? t("Unknown project");
            return (
              <section key={id} className="space-y-2">
                <div className="flex items-center gap-2 px-0.5 text-xs font-medium text-muted-foreground">
                  <Icon name="Folder" className="size-3.5" />
                  <h3 className="min-w-0 flex-1 truncate">{name}</h3>
                  <span>
                    {t("Threads")} · {count}
                  </span>
                </div>
                <TreeView
                  key={String(initiallyExpanded)}
                  label={name}
                  className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card"
                >
                  {roots.map(({ node }) => (
                    <ArchivedThreadRow
                      key={node.thread.id}
                      node={node}
                      initiallyExpanded={initiallyExpanded}
                      pendingId={
                        unarchiveThread.isPending
                          ? unarchiveThread.variables?.id
                          : undefined
                      }
                      onUnarchive={(id) => unarchiveThread.mutate({ id })}
                    />
                  ))}
                </TreeView>
              </section>
            );
          })}
        </div>
      )}

      {!searchIsActive && archivedThreadsQuery.hasNextPage ? (
        <Button
          type="button"
          variant="ghost"
          className="h-9 w-full text-sm font-normal text-muted-foreground"
          disabled={archivedThreadsQuery.isFetchingNextPage}
          onClick={() => void archivedThreadsQuery.fetchNextPage()}
        >
          {archivedThreadsQuery.isFetchingNextPage
            ? t("Loading…")
            : t("Load more")}
        </Button>
      ) : null}
    </section>
  );
}
