import {
  getProjectGitSettings,
  listProjectDefaultBranchRefreshes,
  listProjectDefaultBranchRefreshesByProjectIds,
  listProjectGitSettingsByProjectIds,
  listProjectSourcesByProjectIds,
  listPublicProjects,
  recordProjectDefaultBranchRefresh,
} from "@pult/db";
import {
  DEFAULT_BRANCH_REFRESH_INTERVAL_MS,
  DEFAULT_PROJECT_GIT_SETTINGS,
  isLocalPathProjectSource,
  type DefaultBranchRefreshTrigger,
  type ProjectCheckoutRefreshStatus,
  type ProjectDefaultBranchStatus,
  type ProjectGitSettings,
} from "@pult/domain";
import type { WorkSessionDeps } from "../../types.js";
import { callHostOnlineRpc } from "../hosts/online-rpc.js";
import { productionErrorLogFields } from "../lib/error-log-fields.js";

const REFRESH_TIMEOUT_MS = 2 * 60 * 1000;
export const DEFAULT_BRANCH_SCHEDULE_TICK_MS = 60 * 1000;

const inFlight = new Map<string, Promise<void>>();

export function buildProjectDefaultBranchStatus(args: {
  projectId: string;
  settings: ProjectGitSettings;
  checkouts: ProjectCheckoutRefreshStatus[];
  now: number;
}): ProjectDefaultBranchStatus {
  const intervalMs =
    DEFAULT_BRANCH_REFRESH_INTERVAL_MS[
      args.settings.defaultBranchRefreshInterval
    ];
  const enabled = args.settings.keepDefaultBranchFresh;
  let nextRunAt: number | null = null;
  if (enabled && intervalMs !== null) {
    const oldest = args.checkouts.reduce<number | null>(
      (min, checkout) =>
        min === null ? checkout.checkedAt : Math.min(min, checkout.checkedAt),
      null,
    );
    nextRunAt = oldest === null ? args.now : oldest + intervalMs;
  }
  return {
    projectId: args.projectId,
    enabled,
    interval: args.settings.defaultBranchRefreshInterval,
    nextRunAt,
    checkouts: args.checkouts,
  };
}

export function readProjectDefaultBranchStatus(
  deps: Pick<WorkSessionDeps, "db">,
  projectId: string,
): ProjectDefaultBranchStatus {
  return buildProjectDefaultBranchStatus({
    projectId,
    settings: getProjectGitSettings(deps.db, { projectId }),
    checkouts: listProjectDefaultBranchRefreshes(deps.db, { projectId }),
    now: Date.now(),
  });
}

export function listProjectDefaultBranchStatuses(
  deps: Pick<WorkSessionDeps, "db">,
): ProjectDefaultBranchStatus[] {
  const projectIds = listPublicProjects(deps.db).map((project) => project.id);
  const settings = listProjectGitSettingsByProjectIds(deps.db, { projectIds });
  const refreshes = listProjectDefaultBranchRefreshesByProjectIds(deps.db, {
    projectIds,
  });
  const now = Date.now();
  return projectIds.map((projectId) =>
    buildProjectDefaultBranchStatus({
      projectId,
      settings: settings.get(projectId) ?? DEFAULT_PROJECT_GIT_SETTINGS,
      checkouts: refreshes.get(projectId) ?? [],
      now,
    }),
  );
}

async function refreshCheckout(
  deps: WorkSessionDeps,
  args: {
    projectId: string;
    hostId: string;
    path: string;
    trigger: DefaultBranchRefreshTrigger;
  },
): Promise<void> {
  const key = `${args.projectId}:${args.hostId}`;
  const running = inFlight.get(key);
  if (running !== undefined) return running;
  const run = (async () => {
    try {
      const result = await callHostOnlineRpc(deps, {
        hostId: args.hostId,
        command: { type: "host.refresh_default_branch", path: args.path },
        timeoutMs: REFRESH_TIMEOUT_MS,
      });
      recordProjectDefaultBranchRefresh(deps.db, {
        projectId: args.projectId,
        status: {
          hostId: args.hostId,
          path: args.path,
          ...result,
          trigger: args.trigger,
          checkedAt: Date.now(),
        },
      });
      deps.hub.notifyProject(args.projectId, ["project-git-changed"]);
    } catch (error) {
      deps.logger.debug(
        {
          projectId: args.projectId,
          hostId: args.hostId,
          ...productionErrorLogFields(error),
        },
        "Skipped default branch refresh",
      );
    }
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, run);
  return run;
}

export async function refreshProjectDefaultBranch(
  deps: WorkSessionDeps,
  args: {
    projectId: string;
    trigger: DefaultBranchRefreshTrigger;
    hostId: string | null;
  },
): Promise<ProjectDefaultBranchStatus> {
  const settings = getProjectGitSettings(deps.db, {
    projectId: args.projectId,
  });
  if (args.trigger === "before_worktree" && !settings.keepDefaultBranchFresh) {
    return readProjectDefaultBranchStatus(deps, args.projectId);
  }
  const sources = listProjectSourcesByProjectIds(deps.db, [args.projectId])
    .filter(isLocalPathProjectSource)
    .filter((source) => args.hostId === null || source.hostId === args.hostId);
  await Promise.all(
    sources.map((source) =>
      refreshCheckout(deps, {
        projectId: args.projectId,
        hostId: source.hostId,
        path: source.path,
        trigger: args.trigger,
      }),
    ),
  );
  return readProjectDefaultBranchStatus(deps, args.projectId);
}

export async function runScheduledDefaultBranchRefreshes(
  deps: WorkSessionDeps,
  now = Date.now(),
): Promise<void> {
  const due = listProjectDefaultBranchStatuses(deps).filter(
    (status) => status.nextRunAt !== null && status.nextRunAt <= now,
  );
  for (const status of due) {
    await refreshProjectDefaultBranch(deps, {
      projectId: status.projectId,
      trigger: "schedule",
      hostId: null,
    });
  }
}

export function startDefaultBranchRefreshSchedule(deps: WorkSessionDeps): {
  stop: () => void;
} {
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void runScheduledDefaultBranchRefreshes(deps)
      .catch((error: unknown) => {
        deps.logger.warn(
          productionErrorLogFields(error),
          "Default branch refresh schedule failed",
        );
      })
      .finally(() => {
        running = false;
      });
  };
  const interval = setInterval(tick, DEFAULT_BRANCH_SCHEDULE_TICK_MS);
  interval.unref();
  return { stop: () => clearInterval(interval) };
}
