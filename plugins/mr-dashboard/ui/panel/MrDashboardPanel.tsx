import { experimental_useUiPreference as useUiPreference } from "@pult/plugin-sdk/app";
import { DiffLanguageContext } from "@pult/shared-ui/git-diff/files-view";
import {
  PanelLanguageContext,
  panelLanguage,
  usePanelLanguage,
} from "./language";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { PluginNavPanelProps } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { EmptyStatePanel } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import { toast } from "sonner";
import type {
  Application,
  Dashboard,
  MergeRequestRelationFilter,
} from "../../contract";
import {
  errorText,
  useDashboard,
  useMrDashboardMutation,
  useNeedsMe,
  useSettingsView,
  useViewedProgress,
  useWatchStates,
} from "../queries";
import { DiscussionView } from "./DiscussionView";
import { describeNeedsMe, isOlderThan } from "../../merge-request-view";
import {
  RELATION_FILTERS,
  groupMergeRequests,
  olderGroupId,
  type MergeRequestGroup,
} from "./format";
import { ApplicationFilter, ListViewOptions } from "./ListToolbar";
import { PaneResizeHandle } from "@/components/ui/pane-resize-handle";
import {
  DETAIL_PANE_WIDTH,
  detailPaneDragLimits,
  useListView,
  usePaneWidth,
} from "./usePanelPreferences";
import { JobLogView } from "./JobLogView";
import { ReviewView } from "./ReviewView";
import { MergeRequestDetail } from "./MergeRequestDetail";
import { MergeRequestList } from "./MergeRequestList";
import { usePanelNavigate } from "./parts";
import { FIRST_DISCUSSION, parsePanelRoute } from "./route";
import { useCollapsedGroups, type CollapsedGroups } from "./useCollapsedGroups";

const NOW_TICK_MS = 60_000;

export function MrDashboardHeader() {
  const { t } = panelLanguage(useUiPreference("appearance.language"));
  const sync = useMrDashboardMutation("sync");
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={sync.isPending}
      onClick={() => {
        sync.mutate(null).catch(() => {});
      }}
    >
      {sync.isPending ? t("Syncing…") : t("Sync")}
    </Button>
  );
}

export function useMrDashboardBadge() {
  const { ru } = panelLanguage(useUiPreference("appearance.language"));
  const summary = useNeedsMe();
  if (summary === null || summary.count === 0) return null;
  const breakdown = describeNeedsMe(summary, ru);
  return {
    count: summary.count,
    tone: "warning" as const,
    label: ru
      ? `Требуют внимания — ${summary.count} MR${breakdown ? `. ${breakdown}` : ""}`
      : `${summary.count} merge request${summary.count === 1 ? "" : "s"} need you${breakdown.length > 0 ? `: ${breakdown}` : ""}`,
  };
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), NOW_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function MrDashboardPanel(props: PluginNavPanelProps) {
  const language = useUiPreference("appearance.language");
  return (
    <PanelLanguageContext.Provider value={panelLanguage(language)}>
      <DiffLanguageContext.Provider value={language}>
        <DashboardContent {...props} />
      </DiffLanguageContext.Provider>
    </PanelLanguageContext.Provider>
  );
}

function DashboardContent({ subPath }: PluginNavPanelProps) {
  const { t } = usePanelLanguage();
  const route = useMemo(() => parsePanelRoute(subPath), [subPath]);
  const navigateTo = usePanelNavigate();
  const [relation, setRelation] = useState<MergeRequestRelationFilter>("all");
  const { view, setView } = useListView();
  const pane = usePaneWidth();
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [detailMax, setDetailMax] = useState<number>(DETAIL_PANE_WIDTH.max);
  const observePanel = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    return observeSharedResize(element, {
      read: (entry) =>
        detailPaneDragLimits(
          entry?.contentRect ?? element.getBoundingClientRect(),
        ).max,
      write: setDetailMax,
    });
  }, []);
  const dashboard = useDashboard({
    relation,
    applicationIds:
      view.applicationIds === null ? null : [...view.applicationIds],
    sort: view.sort,
  });
  const everything = useDashboard({
    relation: "all",
    applicationIds: null,
    sort: "updated",
    includeHiddenMerged: true,
  });
  const settings = useSettingsView();
  const setDisplay = useMrDashboardMutation("setDisplay");
  const display = settings.data?.display;
  const hideMerged = display?.hideMerged ?? false;
  const now = useNow();
  const collapsed = useCollapsedGroups();
  const olderThanDays = settings.data?.display.collapseOlderThanDays ?? 0;
  const data = dashboard.data;
  const applications =
    data?.applications ?? everything.data?.applications ?? [];
  const applicationById = (id: string | null): Application | null =>
    id === null ? null : (applications.find((app) => app.id === id) ?? null);
  const selected =
    route.key === null
      ? null
      : (everything.data?.mergeRequests.find(
          (entry) => entry.key === route.key,
        ) ??
        data?.mergeRequests.find((entry) => entry.key === route.key) ??
        null);

  const routed =
    route.view === "list" && route.key !== null
      ? (everything.data?.mergeRequests.find(
          (entry) =>
            entry.key === route.key &&
            (!hideMerged || entry.state !== "merged"),
        ) ?? null)
      : null;
  const routeGroup =
    routed === null ? null : view.grouped ? routed.applicationId : "all";
  const routeOlder =
    routed !== null && isOlderThan(routed, olderThanDays, now)
      ? olderGroupId(routeGroup ?? "all")
      : null;
  const revealedKey = useRef<string | null>(null);
  const routeGroupCollapsed =
    routeGroup !== null && view.grouped && collapsed.isCollapsed(routeGroup);
  const routeOlderClosed =
    routeOlder !== null && !collapsed.isFoldedOpen(routeOlder);
  const { setCollapsed, setFoldedOpen } = collapsed;
  useEffect(() => {
    if (route.key === null || revealedKey.current === route.key) return;
    if (routeGroup === null) return;
    revealedKey.current = route.key;
    if (routeGroupCollapsed) setCollapsed(routeGroup, false);
    if (routeOlderClosed && routeOlder !== null)
      setFoldedOpen(routeOlder, true);
  }, [
    route.key,
    routeGroup,
    routeGroupCollapsed,
    routeOlder,
    routeOlderClosed,
    setCollapsed,
    setFoldedOpen,
  ]);

  if (route.view === "discussion")
    return (
      <DiscussionView
        mergeRequestKey={route.key}
        discussionId={route.discussionId}
        fallback={selected}
        application={applicationById(selected?.applicationId ?? null)}
        display={settings.data?.display ?? null}
        now={now}
        onNavigate={navigateTo}
      />
    );
  if (route.view === "review")
    return (
      <ReviewView
        mergeRequestKey={route.key}
        tab={route.tab}
        mergeRequest={selected}
        application={applicationById(selected?.applicationId ?? null)}
        now={now}
        onNavigate={navigateTo}
      />
    );
  if (route.view === "job")
    return (
      <JobLogView
        mergeRequestKey={route.key}
        jobId={route.jobId}
        mergeRequest={selected}
        application={applicationById(selected?.applicationId ?? null)}
        onNavigate={navigateTo}
      />
    );

  const groups =
    data === undefined
      ? []
      : groupMergeRequests(data.mergeRequests, applications, {
          grouped: view.grouped,
          olderThanDays,
          now,
        });
  const detailWidth = Math.min(dragWidth ?? pane.width, detailMax);
  return (
    <div ref={observePanel} className="@container flex h-full min-h-0">
      <div
        data-testid="mr-list-column"
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col",
          selected !== null && "hidden @3xl:flex",
        )}
      >
        <div
          data-testid="mr-list-toolbar"
          className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-1.5"
        >
          <Tabs
            className="min-w-0"
            value={relation}
            onValueChange={(value) => {
              const next = RELATION_FILTERS.find(
                (entry) => entry.value === value,
              );
              if (next !== undefined) setRelation(next.value);
            }}
          >
            <TabsList
              aria-label={t("Merge requests")}
              className="h-auto min-h-7 max-w-full flex-wrap justify-start p-0.5"
            >
              {RELATION_FILTERS.map((filter) => (
                <TabsTrigger
                  key={filter.value}
                  value={filter.value}
                  className="px-2 py-0.5 text-xs transition-colors"
                >
                  {t(filter.label)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <ApplicationFilter
            view={view}
            applications={applications}
            onChange={setView}
          />
          <div className="ml-auto flex items-center gap-1.5">
            {data?.syncing === true ? (
              <span className="text-xs text-muted-foreground">
                {t("Syncing…")}
              </span>
            ) : null}
            <ListViewOptions
              view={view}
              onChange={setView}
              hideMerged={hideMerged}
              onToggleHideMerged={
                display === undefined
                  ? null
                  : () => {
                      if (setDisplay.isPending) return;
                      setDisplay
                        .mutate({ hideMerged: !hideMerged })
                        .catch((cause: unknown) =>
                          toast.error(errorText(cause)),
                        );
                    }
              }
            />
          </div>
        </div>
        {data !== undefined && data.sourceErrors.length > 0 ? (
          <div
            className="space-y-1 border-b border-border px-4 py-2"
            role="alert"
          >
            {data.sourceErrors.map((entry) => (
              <p key={entry.sourceId} className="text-xs text-destructive-text">
                {entry.error.message}
              </p>
            ))}
          </div>
        ) : null}
        <div className="min-h-0 flex-1 scroll-pt-10 overflow-y-auto">
          <ListBody
            dashboard={data}
            error={dashboard.error === null ? null : errorText(dashboard.error)}
            groups={groups}
            grouped={view.grouped}
            applications={applications}
            filtered={
              hideMerged || relation !== "all" || view.applicationIds !== null
            }
            selectedKey={selected?.key ?? null}
            now={now}
            collapsed={collapsed}
            onSelect={(key) => navigateTo({ view: "list", key })}
            onOpenDiscussions={(key) =>
              navigateTo({
                view: "discussion",
                key,
                discussionId: FIRST_DISCUSSION,
              })
            }
          />
        </div>
      </div>
      <PaneResizeHandle
        label={t("Resize merge request details")}
        axis="x"
        pane="after"
        size={detailWidth}
        limits={{ min: DETAIL_PANE_WIDTH.min, max: detailMax }}
        dragLimits={detailPaneDragLimits}
        className="hidden @3xl:block"
        onPreview={setDragWidth}
        onCommit={pane.setWidth}
      />
      <aside
        aria-label={t("Merge request details")}
        style={{ "--mr-detail-width": `${detailWidth}px` } as CSSProperties}
        className={cn(
          "min-h-0 overflow-y-auto bg-background @3xl:w-(--mr-detail-width) @3xl:flex-none",
          selected === null ? "hidden @3xl:block" : "flex-1",
        )}
      >
        {selected !== null ? (
          <MergeRequestDetail
            key={selected.key}
            mergeRequest={selected}
            application={applicationById(selected.applicationId)}
            display={settings.data?.display ?? null}
            now={now}
            onNavigate={navigateTo}
            onBack={() => navigateTo({ view: "list", key: null })}
          />
        ) : (
          <p className="px-4 py-3 text-xs text-muted-foreground">
            {t(
              "Select a merge request to see its pipeline, approvals and discussions.",
            )}
          </p>
        )}
      </aside>
    </div>
  );
}

function ListBody({
  dashboard,
  error,
  groups,
  grouped,
  applications,
  filtered,
  selectedKey,
  now,
  collapsed,
  onSelect,
  onOpenDiscussions,
}: {
  dashboard: Dashboard | undefined;
  error: string | null;
  groups: MergeRequestGroup[];
  grouped: boolean;
  applications: readonly Application[];
  filtered: boolean;
  selectedKey: string | null;
  now: number;
  collapsed: CollapsedGroups;
  onSelect: (key: string) => void;
  onOpenDiscussions: (key: string) => void;
}) {
  const { t } = usePanelLanguage();
  const keys = useMemo(
    () =>
      groups.flatMap((group) =>
        [...group.recent, ...group.older].map((mr) => mr.key),
      ),
    [groups],
  );
  const applicationMap = useMemo(
    () => new Map(applications.map((app) => [app.id, app])),
    [applications],
  );
  const watchStates = useWatchStates(keys);
  const viewed = useViewedProgress(keys);
  if (dashboard === undefined)
    return error !== null ? (
      <p className="p-4 text-xs text-destructive-text" role="alert">
        {error}
      </p>
    ) : (
      <div className="space-y-2 p-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  if (!dashboard.hasSources)
    return (
      <div className="p-4">
        <EmptyStatePanel>
          {t("Add a GitLab source in Settings → MR dashboard, or run")}{" "}
          <code className="font-mono text-xs">pult mr source add</code>.
        </EmptyStatePanel>
      </div>
    );
  if (groups.length === 0)
    return (
      <div className="p-4">
        <EmptyStatePanel>
          {dashboard.lastSyncedAt === null
            ? t("Syncing merge requests…")
            : filtered
              ? t("No merge requests match this filter.")
              : t("No merge requests.")}
        </EmptyStatePanel>
      </div>
    );
  return (
    <MergeRequestList
      groups={groups}
      grouped={grouped}
      applications={applicationMap}
      selectedKey={selectedKey}
      watchStates={watchStates}
      viewed={viewed}
      now={now}
      collapsed={collapsed}
      onSelect={onSelect}
      onOpenDiscussions={(mergeRequest) => onOpenDiscussions(mergeRequest.key)}
    />
  );
}
