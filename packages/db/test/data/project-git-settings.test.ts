import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT_GIT_SETTINGS } from "@pult/domain";
import { noopNotifier } from "../../src/notifier.js";
import {
  createProject,
  deleteProject,
  ensurePersonalProject,
  markProjectDeleted,
} from "../../src/data/projects.js";
import { createEnvironment } from "../../src/data/environments.js";
import {
  findProjectForRepositoryPaths,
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

  describe("findProjectForRepositoryPaths", () => {
    it("находит проект по пути основного чекаута на этом хосте", () => {
      const { db, host, project } = setup();
      expect(
        findProjectForRepositoryPaths(db, {
          hostId: host.id,
          paths: ["/work/elsewhere", "/work/git-project"],
        }),
      ).toEqual({ id: project.id, name: "git-project" });
    });

    it("находит проект по пути окружения-ворктри", () => {
      const { db, host, project } = setup();
      createEnvironment(db, noopNotifier, {
        projectId: project.id,
        hostId: host.id,
        path: "/worktrees/git-project-7",
        providerOwnsPath: true,
        status: "ready",
      });
      expect(
        findProjectForRepositoryPaths(db, {
          hostId: host.id,
          paths: ["/clones/git-project", "/worktrees/git-project-7"],
        }),
      ).toEqual({ id: project.id, name: "git-project" });
    });

    it("не находит проект на другом хосте, удалённый проект и снесённое окружение", () => {
      const { db, host, project } = setup();
      const otherHost = upsertHost(db, noopNotifier, { name: "other-host" });
      expect(
        findProjectForRepositoryPaths(db, {
          hostId: otherHost.id,
          paths: ["/work/git-project"],
        }),
      ).toBeNull();

      createEnvironment(db, noopNotifier, {
        projectId: project.id,
        hostId: host.id,
        path: "/worktrees/gone",
        providerOwnsPath: true,
        status: "destroyed",
      });
      expect(
        findProjectForRepositoryPaths(db, {
          hostId: host.id,
          paths: ["/worktrees/gone"],
        }),
      ).toBeNull();

      markProjectDeleted(db, noopNotifier, { projectId: project.id });
      expect(
        findProjectForRepositoryPaths(db, {
          hostId: host.id,
          paths: ["/work/git-project"],
        }),
      ).toBeNull();
    });

    it("не считает личный проект владельцем репозитория", () => {
      const { db, host } = setup();
      const personal = ensurePersonalProject(db);
      createEnvironment(db, noopNotifier, {
        projectId: personal.id,
        hostId: host.id,
        path: "/work/scratch",
        providerOwnsPath: false,
        status: "ready",
      });
      expect(
        findProjectForRepositoryPaths(db, {
          hostId: host.id,
          paths: ["/work/scratch"],
        }),
      ).toBeNull();
    });
  });
});
