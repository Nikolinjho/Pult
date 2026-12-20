import { useEffect, useRef } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type {
  PluginInstallJob,
  PluginInstallJobState,
} from "@pult/server-contract";
import { useTranslate, type Translate } from "@/lib/i18n";
import { appToast } from "@/components/ui/app-toast";
import { usePluginNotificationAction } from "@/components/plugin/PluginNotificationDescription";
import {
  applyInstalledPlugin,
  invalidatePluginCatalogSearch,
  invalidatePluginList,
} from "@/hooks/cache-owners/plugin-cache-owner";
import {
  isActivePluginInstallJob,
  useCancelPluginInstallJob,
  usePluginInstallJobs,
  type ActivePluginInstallJob,
} from "@/hooks/queries/plugin-install-job-queries";

function toastId(job: PluginInstallJob): string {
  return `plugin-install:${job.id}`;
}

function progressTitle(job: ActivePluginInstallJob, t: Translate): string {
  switch (job.state) {
    case "queued":
      return t("Plugin installation queued");
    case "running":
      return t("Installing plugin…");
    case "cancelling":
      return t("Cancelling installation…");
  }
}

export function reportPluginInstallJobs({
  jobs,
  seenStates,
  queryClient,
  cancelJob,
  action,
  t,
}: {
  t: Translate;
  jobs: readonly PluginInstallJob[];
  seenStates: Map<string, PluginInstallJobState>;
  queryClient: QueryClient;
  cancelJob: (jobId: string) => void;
  action: ReturnType<typeof usePluginNotificationAction>;
}): void {
  for (const job of jobs) {
    const previous = seenStates.get(job.id);
    seenStates.set(job.id, job.state);
    if (previous === job.state) continue;
    const id = toastId(job);
    if (isActivePluginInstallJob(job)) {
      appToast.loading(progressTitle(job, t), {
        id,
        description: job.displayName,
        ...(job.state === "cancelling"
          ? {}
          : {
              action: {
                label: t("Cancel"),
                onClick: (event) => {
                  event.preventDefault();
                  cancelJob(job.id);
                },
              },
            }),
      });
      continue;
    }
    if (previous === undefined) continue;
    if (job.state === "succeeded") {
      applyInstalledPlugin({ queryClient, plugin: job.plugin });
      void invalidatePluginList({ queryClient });
      invalidatePluginCatalogSearch({ queryClient });
      const name = job.plugin.name ?? job.plugin.id;
      if (job.plugin.sourceNotice === null) {
        appToast.success(t("Plugin installed"), {
          id,
          description: name,
          action: action(job.plugin.id, "app"),
        });
      } else {
        appToast.warning(
          t("{name} installed").replace("{name}", () => name),
          {
            id,
            description: job.plugin.sourceNotice,
            action: action(job.plugin.id, "app"),
          },
        );
      }
    } else if (job.state === "failed") {
      appToast.error(t("Plugin installation failed"), {
        id,
        description: `${job.displayName} — ${job.error}`,
        ...(job.target.kind === "catalog"
          ? { action: action(job.target.entryId, "catalog") }
          : {}),
      });
    } else {
      appToast.message(t("Plugin install cancelled"), {
        id,
        description: job.displayName,
      });
    }
  }
}

export function PluginInstallJobsHost() {
  const t = useTranslate();
  const action = usePluginNotificationAction();
  const queryClient = useQueryClient();
  const { data: jobs } = usePluginInstallJobs();
  const { mutate: cancelJob } = useCancelPluginInstallJob();
  const seenStates = useRef(new Map<string, PluginInstallJobState>());

  useEffect(() => {
    if (jobs === undefined) return;
    reportPluginInstallJobs({
      jobs,
      seenStates: seenStates.current,
      queryClient,
      cancelJob,
      action,
      t,
    });
  }, [cancelJob, jobs, queryClient, action, t]);

  return null;
}
