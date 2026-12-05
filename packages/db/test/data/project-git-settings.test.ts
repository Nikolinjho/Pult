import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT_GIT_SETTINGS } from "@pult/domain";
import { noopNotifier } from "../../src/notifier.js";
import { createProject, deleteProject } from "../../src/data/projects.js";
import {
  getProjectGitSettings,
  listProjectDefaultBranchRefreshes,
  listProjectGitSettingsByProjectIds,
  recordProjectDefaultBranchRefresh,
  updateProjectGitSettings,
} from "../../src/data/project-git-settings.js";
import { upsertHost } from "../../src/data/hosts.js";
import { createMigratedConnection } from "../../src/testing.js";

function setup() {
  const db = createMigratedConnection();
  const host = upsertHost(db, noopNotifier, { name: "git-host" });
  const { project } = createProject(db, noopNotifier, {
    name: "git-project",
    source: { type: "local_path", hostId: host.id, path: "/work/git-project" },
  });
  return { db, host, project };
}

describe("project-git-settings", () => {
  it("отдаёт значения по умолчанию, пока настройки не сохранены", () => {
    const { db, project } = setup();
    expect(getProjectGitSettings(db, { projectId: project.id })).toEqual(
      DEFAULT_PROJECT_GIT_SETTINGS,
    );
  });

  it("частичное обновление сохраняет остальные значения", () => {
    const { db, project } = setup();
    updateProjectGitSettings(db, {
      projectId: project.id,
      update: { defaultBranchCommits: "branch" },
    });
    updateProjectGitSettings(db, {
      projectId: project.id,
      update: { keepDefaultBranchFresh: false },
    });
    expect(getProjectGitSettings(db, { projectId: project.id })).toEqual({
      ...DEFAULT_PROJECT_GIT_SETTINGS,
      defaultBranchCommits: "branch",
      keepDefaultBranchFresh: false,
    });
    expect(
      listProjectGitSettingsByProjectIds(db, {
        projectIds: [project.id, "proj_missing"],
      }).get("proj_missing"),
    ).toEqual(DEFAULT_PROJECT_GIT_SETTINGS);
  });

  it("помнит время последнего обновления, пока следующие проверки пропускаются", () => {
    const { db, host, project } = setup();
    const base = {
      hostId: host.id,
      path: "/work/git-project",
      defaultBranch: "main",
      message: null,
      trigger: "schedule" as const,
    };
    recordProjectDefaultBranchRefresh(db, {
      projectId: project.id,
      status: { ...base, outcome: "updated", newCommits: 3, checkedAt: 100 },
    });
    recordProjectDefaultBranchRefresh(db, {
      projectId: project.id,
      status: {
        ...base,
        outcome: "skipped_diverged",
        newCommits: 0,
        checkedAt: 200,
      },
    });
    expect(listProjectDefaultBranchRefreshes(db, { projectId: project.id }))
      .toEqual([
        {
          ...base,
          outcome: "skipped_diverged",
          newCommits: 0,
          checkedAt: 200,
          lastUpdatedAt: 100,
        },
      ]);
  });

  it("удаляется вместе с проектом", () => {
    const { db, host, project } = setup();
    updateProjectGitSettings(db, {
      projectId: project.id,
      update: { defaultBranchCommits: "allow" },
    });
    recordProjectDefaultBranchRefresh(db, {
      projectId: project.id,
      status: {
        hostId: host.id,
        path: "/work/git-project",
        defaultBranch: "main",
        outcome: "up_to_date",
        newCommits: 0,
        message: null,
        trigger: "manual",
        checkedAt: 1,
      },
    });
    deleteProject(db, noopNotifier, project.id);
    expect(
      listProjectDefaultBranchRefreshes(db, { projectId: project.id }),
    ).toEqual([]);
  });
});
