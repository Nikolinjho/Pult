import { usePanelLanguage } from "./language";
import { useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { usePultNavigate } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { Application, JobTrace, MergeRequest } from "../../contract";
import { errorText, useJobTrace, useMrDashboardMutation } from "../queries";
import { formatDuration } from "./format";
import { useAskAgent, type PanelNavigate } from "./parts";
import { Breadcrumb, ViewBar } from "./ViewBar";

export function jobHeadline(trace: Pick<JobTrace, "job">, ru = false): string {
  const { job } = trace;
  const duration = formatDuration(job.durationSeconds, ru);
  if (ru && job.status === "failed")
    return duration ? `ошибка через ${duration}` : "ошибка";
  if (ru && job.status === "success")
    return duration ? `успешно за ${duration}` : "успешно";
  switch (job.status) {
    case "failed":
      return duration.length > 0 ? `failed after ${duration}` : "failed";
    case "success":
      return duration.length > 0 ? `passed in ${duration}` : "passed";
    default:
      return job.status;
  }
}

export function JobLogView({
  mergeRequestKey,
  jobId,
  mergeRequest,
  application,
  onNavigate,
}: {
  mergeRequestKey: string;
  jobId: number;
  mergeRequest: MergeRequest | null;
  application: Application | null;
  onNavigate: PanelNavigate;
}) {
  const { t, ru } = usePanelLanguage();
  const trace = useJobTrace(mergeRequestKey, jobId);
  const retry = useMrDashboardMutation("retryJob");
  const agent = useAskAgent();
  const navigate = usePultNavigate();
  const job = trace.data?.job ?? null;
  const lines = useMemo(
    () => (trace.data?.tail ?? "").replace(/\n+$/, "").split("\n"),
    [trace.data?.tail],
  );
  const failed = useMemo(
    () => new Set(trace.data?.failedLines ?? []),
    [trace.data?.failedLines],
  );
  const firstFailedRef = useRef<HTMLDivElement | null>(null);
  const firstFailed = trace.data?.failedLines[0] ?? null;
  useEffect(() => {
    firstFailedRef.current?.scrollIntoView({ block: "center" });
  }, [firstFailed]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar
        breadcrumb={
          <Breadcrumb
            parent={`${application?.name ?? mergeRequest?.projectPath ?? t("Merge request")} › !${mergeRequest?.iid ?? ""}`}
            onParent={() => onNavigate({ view: "list", key: mergeRequestKey })}
            trail={[t("Pipeline")]}
            current={job?.name ?? (ru ? `Задание ${jobId}` : `Job ${jobId}`)}
          />
        }
      >
        <Button
          size="sm"
          variant="outline"
          disabled={agent.isPending || job === null}
          onClick={() => {
            void agent.ask({
              key: mergeRequestKey,
              threadId: null,
              request: { kind: "job", jobId },
              openThread: false,
            });
          }}
        >
          {t("Ask agent to fix")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={retry.isPending || job === null}
          onClick={() => {
            retry
              .mutate({ key: mergeRequestKey, jobId })
              .then((result) => {
                toast.success(
                  ru
                    ? `Повторный запуск ${result.job.name}`
                    : `Retrying ${result.job.name}`,
                );
                if (result.job.id !== jobId)
                  onNavigate({
                    view: "job",
                    key: mergeRequestKey,
                    jobId: result.job.id,
                  });
              })
              .catch((error: unknown) => toast.error(errorText(error)));
          }}
        >
          {t("Retry")}
        </Button>
        {job !== null ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate.openUrl(job.webUrl)}
          >
            {t("Open on site ↗")}
          </Button>
        ) : null}
      </ViewBar>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {trace.data === undefined ? (
          trace.error !== null ? (
            <p className="text-xs text-destructive-text" role="alert">
              {errorText(trace.error)}
            </p>
          ) : (
            <Skeleton className="h-64 w-full" />
          )
        ) : (
          <div className="overflow-hidden rounded-lg border border-border">
            <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-1.5 font-mono text-xs text-muted-foreground">
              <span className="min-w-0 wrap-anywhere">
                {trace.data.job.name} · {t(jobHeadline(trace.data, ru))}
              </span>
              <span className="ml-auto min-w-0 font-sans wrap-anywhere">
                {trace.data.job.stage}
              </span>
            </div>
            <div
              role="region"
              aria-label={
                ru
                  ? `Лог задания ${trace.data.job.name}`
                  : `Job log: ${trace.data.job.name}`
              }
              tabIndex={0}
              className="overflow-x-auto font-mono text-xs leading-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              {trace.data.truncated ? (
                <div className="px-3 text-subtle-foreground">
                  {t("… earlier output omitted")}
                </div>
              ) : null}
              {lines.map((line, index) => (
                <div
                  key={index}
                  ref={index === firstFailed ? firstFailedRef : undefined}
                  className={cn(
                    "grid grid-cols-[3rem_1fr]",
                    failed.has(index) && "bg-surface-destructive",
                  )}
                >
                  <span className="pr-2 text-right text-subtle-foreground select-none tabular-nums">
                    {index + 1}
                  </span>
                  <span
                    className={cn(
                      "pr-3 whitespace-pre",
                      failed.has(index) && "text-destructive-text",
                    )}
                  >
                    {line.length === 0 ? " " : line}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
