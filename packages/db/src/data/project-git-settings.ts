import { and, asc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import {
  DEFAULT_PROJECT_GIT_SETTINGS,
  type ProjectCheckoutRefreshStatus,
  type ProjectGitSettings,
  type ProjectGitSettingsUpdate,
} from "@pult/domain";
import type { DbConnection } from "../connection.js";
import {
  environments,
  projectDefaultBranchRefreshes,
  projectGitSettings,
  projects,
  projectSources,
} from "../schema.js";

const settingsColumns = {
  defaultBranchCommits: projectGitSettings.defaultBranchCommits,
  branchNamePattern: projectGitSettings.branchNamePattern,
  keepDefaultBranchFresh: projectGitSettings.keepDefaultBranchFresh,
  defaultBranchRefreshInterval: projectGitSettings.defaultBranchRefreshInterval,
};

export function getProjectGitSettings(
  db: DbConnection,
  args: { projectId: string },
): ProjectGitSettings {
  const row = db
    .select(settingsColumns)
    .from(projectGitSettings)
    .where(eq(projectGitSettings.projectId, args.projectId))
    .get();
  return row ?? DEFAULT_PROJECT_GIT_SETTINGS;
}

export function listProjectGitSettingsByProjectIds(
  db: DbConnection,
  args: { projectIds: readonly string[] },
): Map<string, ProjectGitSettings> {
  const byProjectId = new Map<string, ProjectGitSettings>();
  for (const projectId of args.projectIds) {
    byProjectId.set(projectId, DEFAULT_PROJECT_GIT_SETTINGS);
  }
  if (args.projectIds.length === 0) return byProjectId;
  const rows = db
    .select({ projectId: projectGitSettings.projectId, ...settingsColumns })
    .from(projectGitSettings)
    .where(inArray(projectGitSettings.projectId, [...args.projectIds]))
    .all();
  for (const { projectId, ...settings } of rows) {
    byProjectId.set(projectId, settings);
  }
  return byProjectId;
}

export function updateProjectGitSettings(
  db: DbConnection,
  args: { projectId: string; update: ProjectGitSettingsUpdate },
): ProjectGitSettings {
  const next: ProjectGitSettings = {
    ...getProjectGitSettings(db, { projectId: args.projectId }),
    ...args.update,
  };
  const updatedAt = Date.now();
  db.insert(projectGitSettings)
    .values({ projectId: args.projectId, ...next, updatedAt })
    .onConflictDoUpdate({
      target: [projectGitSettings.projectId],
      set: { ...next, updatedAt },
    })
    .run();
  return next;
}

const refreshColumns = {
  hostId: projectDefaultBranchRefreshes.hostId,
  path: projectDefaultBranchRefreshes.path,
  defaultBranch: projectDefaultBranchRefreshes.defaultBranch,
  outcome: projectDefaultBranchRefreshes.outcome,
  newCommits: projectDefaultBranchRefreshes.newCommits,
  message: projectDefaultBranchRefreshes.message,
  trigger: projectDefaultBranchRefreshes.trigger,
  checkedAt: projectDefaultBranchRefreshes.checkedAt,
  lastUpdatedAt: projectDefaultBranchRefreshes.lastUpdatedAt,
};

export function listProjectDefaultBranchRefreshes(
  db: DbConnection,
  args: { projectId: string },
): ProjectCheckoutRefreshStatus[] {
  return db
    .select(refreshColumns)
    .from(projectDefaultBranchRefreshes)
    .where(eq(projectDefaultBranchRefreshes.projectId, args.projectId))
    .all();
}

export function listProjectDefaultBranchRefreshesByProjectIds(
  db: DbConnection,
  args: { projectIds: readonly string[] },
): Map<string, ProjectCheckoutRefreshStatus[]> {
  const byProjectId = new Map<string, ProjectCheckoutRefreshStatus[]>();
  if (args.projectIds.length === 0) return byProjectId;
  const rows = db
    .select({ projectId: projectDefaultBranchRefreshes.projectId, ...refreshColumns })
    .from(projectDefaultBranchRefreshes)
    .where(inArray(projectDefaultBranchRefreshes.projectId, [...args.projectIds]))
    .all();
  for (const { projectId, ...status } of rows) {
    const list = byProjectId.get(projectId) ?? [];
    list.push(status);
    byProjectId.set(projectId, list);
  }
  return byProjectId;
}

export function recordProjectDefaultBranchRefresh(
  db: DbConnection,
  args: { projectId: string; status: Omit<ProjectCheckoutRefreshStatus, "lastUpdatedAt"> },
): ProjectCheckoutRefreshStatus {
  const previous = db
    .select({ lastUpdatedAt: projectDefaultBranchRefreshes.lastUpdatedAt })
    .from(projectDefaultBranchRefreshes)
    .where(
      and(
        eq(projectDefaultBranchRefreshes.projectId, args.projectId),
        eq(projectDefaultBranchRefreshes.hostId, args.status.hostId),
      ),
    )
    .get();
  const lastUpdatedAt =
    args.status.outcome === "updated"
      ? args.status.checkedAt
      : (previous?.lastUpdatedAt ?? null);
  const row = { ...args.status, lastUpdatedAt };
  db.insert(projectDefaultBranchRefreshes)
    .values({ projectId: args.projectId, ...row })
    .onConflictDoUpdate({
      target: [
        projectDefaultBranchRefreshes.projectId,
        projectDefaultBranchRefreshes.hostId,
      ],
      set: row,
    })
    .run();
  return row;
}

export interface RepositoryProject {
  id: string;
  name: string;
}

const repositoryProjectColumns = { id: projects.id, name: projects.name };

function standardProjectFilter() {
  return and(eq(projects.kind, "standard"), isNull(projects.deletedAt));
}

export function findProjectForRepositoryPaths(
  db: DbConnection,
  args: { hostId: string; paths: readonly string[] },
): RepositoryProject | null {
  if (args.paths.length === 0) return null;
  const paths = [...args.paths];
  const bySource = db
    .select(repositoryProjectColumns)
    .from(projectSources)
    .innerJoin(projects, eq(projects.id, projectSources.projectId))
    .where(
      and(
        standardProjectFilter(),
        eq(projectSources.hostId, args.hostId),
        inArray(projectSources.path, paths),
      ),
    )
    .orderBy(asc(projects.sortKey), asc(projects.id))
    .limit(1)
    .get();
  if (bySource !== undefined) return bySource;
  return (
    db
      .select(repositoryProjectColumns)
      .from(environments)
      .innerJoin(projects, eq(projects.id, environments.projectId))
      .where(
        and(
          standardProjectFilter(),
          eq(environments.hostId, args.hostId),
          inArray(environments.path, paths),
          ne(environments.status, "destroyed"),
          or(
            isNull(environments.teardownStatus),
            ne(environments.teardownStatus, "removed"),
          ),
        ),
      )
      .orderBy(asc(projects.sortKey), asc(projects.id))
      .limit(1)
      .get() ?? null
  );
}
