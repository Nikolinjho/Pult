import { useEffect, useMemo, useRef, useState } from "react";
import type { PluginNavPanelProps } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { EmptyStatePanel } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type {
  Application,
  Dashboard,
  MergeRequestRelationFilter,
} from "../../contract";
import {
  errorText,
  useDashboard,
  useMrDashboardMutation,
  useNeedsMeCount,
  useSettingsView,
  useWatchStates,
} from "../queries";
import { DiscussionView } from "./DiscussionView";
import {
  OTHER_GROUP_ID,
  RELATION_FILTERS,
  groupByApplication,
  type MergeRequestGroup,
} from "./format";
import { JobLogView } from "./JobLogView";
import { MergeRequestDetail } from "./MergeRequestDetail";
import { MergeRequestList } from "./MergeRequestList";
import { usePanelNavigate } from "./parts";
import { FIRST_DISCUSSION, parsePanelRoute } from "./route";
import { useCollapsedGroups, type CollapsedGroups } from "./useCollapsedGroups";

const NOW_TICK_MS = 60_000;

export function MrDashboardHeader() {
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
      {sync.isPending ? "Syncing…" : "Sync"}
    </Button>
  );
}

export function useMrDashboardBadge() {
  const count = useNeedsMeCount();
  if (count === null || count === 0) return null;
  return {
    count,
    tone: "warning" as const,
    label: `${count} merge request${count === 1 ? "" : "s"} need you`,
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

function groupIdOf(
  key: string,
  dashboard: Dashboard | undefined,
): string | null {
  const mergeRequest = dashboard?.mergeRequests.find(
    (entry) => entry.key === key,
  );
  if (mergeRequest === undefined) return null;
  return mergeRequest.applicationId !== null &&
    dashboard!.applications.some((app) => app.id === mergeRequest.applicationId)
    ? mergeRequest.applicationId
    : OTHER_GROUP_ID;
}

export function MrDashboardPanel({ subPath }: PluginNavPanelProps) {
  const route = useMemo(() => parsePanelRoute(subPath), [subPath]);
  const navigateTo = usePanelNavigate();
  const [relation, setRelation] = useState<MergeRequestRelationFilter>("all");
  const dashboard = useDashboard({ relation, applicationId: null });
  const everything = useDashboard({ relation: "all", applicationId: null });
  const settings = useSettingsView();
  const now = useNow();
  const collapsed = useCollapsedGroups();
  const data = dashboard.data;
  const applications = data?.applications ?? [];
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

  const routeGroup =
    route.view === "list" && route.key !== null
      ? groupIdOf(route.key, everything.data)
      : null;
  const revealedKey = useRef<string | null>(null);
  const routeGroupCollapsed =
    routeGroup !== null && collapsed.isCollapsed(routeGroup);
  const { setCollapsed } = collapsed;
  useEffect(() => {
    if (route.key === null || revealedKey.current === route.key) return;
    if (routeGroup === null) return;
    revealedKey.current = route.key;
    if (routeGroupCollapsed) setCollapsed(routeGroup, false);
  }, [route.key, routeGroup, routeGroupCollapsed, setCollapsed]);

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
      : groupByApplication(data.mergeRequests, applications);
  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "flex flex-wrap items-center gap-2 border-b border-border px-4 py-2",
          selected !== null && "hidden @3xl:flex",
        )}
      >
        <Tabs
          value={relation}
          onValueChange={(value) => {
            const next = RELATION_FILTERS.find(
              (entry) => entry.value === value,
            );
            if (next !== undefined) setRelation(next.value);
          }}
        >
          <TabsList>
            {RELATION_FILTERS.map((filter) => (
              <TabsTrigger key={filter.value} value={filter.value}>
                {filter.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {data?.syncing === true ? (
          <span className="ml-auto text-xs text-muted-foreground">
            Syncing…
          </span>
        ) : null}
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
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            "min-h-0 min-w-0 flex-1 overflow-y-auto",
            selected !== null && "hidden @3xl:block",
          )}
        >
          <ListBody
            dashboard={data}
            error={dashboard.error === null ? null : errorText(dashboard.error)}
            groups={groups}
            relation={relation}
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
        <aside
          aria-label="Merge request details"
          className={cn(
            "min-h-0 overflow-y-auto border-border bg-background @3xl:w-96 @3xl:flex-none @3xl:border-l",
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
            <p className="p-4 text-xs text-muted-foreground">
              Select a merge request to see its pipeline, approvals and
              discussions.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

function ListBody({
  dashboard,
  error,
  groups,
  relation,
  selectedKey,
  now,
  collapsed,
  onSelect,
  onOpenDiscussions,
}: {
  dashboard: Dashboard | undefined;
  error: string | null;
  groups: MergeRequestGroup[];
  relation: MergeRequestRelationFilter;
  selectedKey: string | null;
  now: number;
  collapsed: CollapsedGroups;
  onSelect: (key: string) => void;
  onOpenDiscussions: (key: string) => void;
}) {
  const keys = useMemo(
    () => groups.flatMap((group) => group.mergeRequests.map((mr) => mr.key)),
    [groups],
  );
  const watchStates = useWatchStates(keys);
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
          Add a GitLab source in Settings → MR dashboard, or run{" "}
          <code className="font-mono text-xs">pult mr source add</code>.
        </EmptyStatePanel>
      </div>
    );
  if (groups.length === 0)
    return (
      <div className="p-4">
        <EmptyStatePanel>
          {dashboard.lastSyncedAt === null
            ? "Syncing merge requests…"
            : relation === "all"
              ? "No merge requests."
              : "No merge requests match this filter."}
        </EmptyStatePanel>
      </div>
    );
  return (
    <MergeRequestList
      groups={groups}
      selectedKey={selectedKey}
      watchStates={watchStates}
      now={now}
      isCollapsed={collapsed.isCollapsed}
      onToggleGroup={(groupId) =>
        collapsed.setCollapsed(groupId, !collapsed.isCollapsed(groupId))
      }
      onSelect={onSelect}
      onOpenDiscussions={(mergeRequest) => onOpenDiscussions(mergeRequest.key)}
    />
  );
}
