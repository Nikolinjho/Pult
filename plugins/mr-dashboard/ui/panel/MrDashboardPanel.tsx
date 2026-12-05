import { Button } from "@/components/ui/button";
import { EmptyStatePanel } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  errorText,
  useDashboard,
  useMrDashboardMutation,
  useNeedsMeCount,
} from "../queries";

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

export function MrDashboardPanel() {
  const dashboard = useDashboard({ relation: "all", applicationId: null });
  const data = dashboard.data;
  return (
    <div className="h-full overflow-y-auto p-4 md:p-5">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        {data === undefined ? (
          dashboard.error !== null ? (
            <p className="text-xs text-destructive" role="alert">
              {errorText(dashboard.error)}
            </p>
          ) : (
            <div className="space-y-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )
        ) : (
          <>
            {data.sourceErrors.map((entry) => (
              <p
                key={entry.sourceId}
                className="text-xs text-destructive"
                role="alert"
              >
                {entry.error.message}
              </p>
            ))}
            {!data.hasSources ? (
              <EmptyStatePanel>
                Add a GitLab source in Settings → MR dashboard, or run{" "}
                <code className="font-mono text-xs">pult mr source add</code>.
              </EmptyStatePanel>
            ) : data.mergeRequests.length === 0 ? (
              <EmptyStatePanel>
                {data.lastSyncedAt === null
                  ? "Syncing merge requests…"
                  : "No merge requests."}
              </EmptyStatePanel>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {data.mergeRequests.map((mergeRequest) => {
                  const application = data.applications.find(
                    (app) => app.id === mergeRequest.applicationId,
                  );
                  return (
                    <li
                      key={mergeRequest.key}
                      className="flex items-center gap-3 px-3 py-2 text-sm"
                    >
                      <a
                        href={mergeRequest.webUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 flex-1 truncate text-foreground hover:underline"
                      >
                        {mergeRequest.title}
                      </a>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        !{mergeRequest.iid}
                      </span>
                      <span className="w-32 shrink-0 truncate text-right text-xs text-muted-foreground">
                        {application?.name ?? "Other"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
