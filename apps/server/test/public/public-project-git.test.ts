import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT_GIT_SETTINGS } from "@pult/domain";
import {
  reportQueuedCommandSuccess,
  waitForQueuedCommand,
} from "../helpers/commands.js";
import { readJson } from "../helpers/json.js";
import {
  seedEnvironment,
  seedHostSession,
  seedPrimaryHost,
  seedProjectWithSource,
} from "../helpers/seed.js";
import { ensurePersonalProject } from "@pult/db";
import { withTestHarness } from "../helpers/test-app.js";
import { runScheduledDefaultBranchRefreshes } from "../../src/services/projects/default-branch-refresh.js";

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

describe("project git settings and default branch refresh", () => {
  it("отдаёт значения по умолчанию и сохраняет частичное обновление", async () => {
    await withTestHarness(async (harness) => {
      const { host } = seedHostSession(harness.deps, { id: "host-git-a" });
      seedPrimaryHost(harness.deps, host.id);
      const { project } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        path: "/work/git-a",
      });

      const initial = await harness.app.request(
        `/api/v1/projects/${project.id}/git-settings`,
      );
      await expect(readJson(initial)).resolves.toEqual(
        DEFAULT_PROJECT_GIT_SETTINGS,
      );

      const updated = await harness.app.request(
        `/api/v1/projects/${project.id}/git-settings`,
        jsonInit("PATCH", { defaultBranchCommits: "branch" }),
      );
      await expect(readJson(updated)).resolves.toEqual({
        ...DEFAULT_PROJECT_GIT_SETTINGS,
        defaultBranchCommits: "branch",
      });

      const rejected = await harness.app.request(
        `/api/v1/projects/${project.id}/git-settings`,
        jsonInit("PATCH", { branchNamePattern: "fixed-name" }),
      );
      expect(rejected.status).toBe(400);
    });
  });

  it("Pull now опрашивает checkout и сохраняет результат", async () => {
    await withTestHarness(async (harness) => {
      const { host } = seedHostSession(harness.deps, { id: "host-git-b" });
      seedPrimaryHost(harness.deps, host.id);
      const { project, source } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        path: "/work/git-b",
      });

      const pull = harness.app.request(
        `/api/v1/projects/${project.id}/default-branch/pull`,
        jsonInit("POST", {}),
      );
      const refresh = await waitForQueuedCommand(
        harness,
        ({ command }) =>
          command.type === "host.refresh_default_branch" &&
          command.path === source.path,
      );
      await reportQueuedCommandSuccess(harness, refresh, {
        defaultBranch: "main",
        outcome: "updated",
        newCommits: 3,
        message: null,
      });
      const status = (await readJson(await pull)) as {
        nextRunAt: number;
        checkouts: { checkedAt: number }[];
      };
      expect(status).toMatchObject({
        projectId: project.id,
        enabled: true,
        interval: "15m",
        checkouts: [
          {
            hostId: host.id,
            path: source.path,
            defaultBranch: "main",
            outcome: "updated",
            newCommits: 3,
            trigger: "manual",
          },
        ],
      });
      expect(status.nextRunAt).toBe(
        status.checkouts[0]!.checkedAt + 15 * 60 * 1000,
      );
    });
  });

  it("не трогает checkout перед worktree, если обновление выключено", async () => {
    await withTestHarness(async (harness) => {
      const { host } = seedHostSession(harness.deps, { id: "host-git-c" });
      seedPrimaryHost(harness.deps, host.id);
      const { project } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        path: "/work/git-c",
      });
      await harness.app.request(
        `/api/v1/projects/${project.id}/git-settings`,
        jsonInit("PATCH", { keepDefaultBranchFresh: false }),
      );

      const response = await harness.app.request(
        `/api/v1/projects/${project.id}/default-branch/pull`,
        jsonInit("POST", { trigger: "before_worktree", hostId: host.id }),
      );
      await expect(readJson(response)).resolves.toEqual({
        projectId: project.id,
        enabled: false,
        interval: "15m",
        nextRunAt: null,
        checkouts: [],
      });
      await runScheduledDefaultBranchRefreshes(harness.deps);
      const listed = await harness.app.request(
        "/api/v1/project-default-branches",
      );
      await expect(readJson(listed)).resolves.toContainEqual(
        expect.objectContaining({ projectId: project.id, nextRunAt: null }),
      );
    });
  });

  it("находит проект репозитория по путям его ворктри на хосте треда", async () => {
    await withTestHarness(async (harness) => {
      const { host } = seedHostSession(harness.deps, { id: "host-git-r" });
      seedPrimaryHost(harness.deps, host.id);
      const { project: storefront } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        name: "Storefront",
        path: "/work/storefront",
      });
      const { project: billing } = seedProjectWithSource(harness.deps, {
        hostId: host.id,
        name: "Billing",
        path: "/work/billing",
      });
      seedEnvironment(harness.deps, {
        hostId: host.id,
        projectId: billing.id,
        path: "/worktrees/billing-3",
      });
      seedEnvironment(harness.deps, {
        hostId: host.id,
        projectId: ensurePersonalProject(harness.deps.db).id,
        path: "/work/notes",
      });
      const resolve = (body: unknown) =>
        harness.app.request(
          "/api/v1/project-repositories/resolve",
          jsonInit("POST", body),
        );

      await expect(
        readJson(
          await resolve({
            hostId: host.id,
            worktreePaths: ["/work/storefront", "/worktrees/storefront-1"],
          }),
        ),
      ).resolves.toEqual({ project: { id: storefront.id, name: "Storefront" } });
      await expect(
        readJson(
          await resolve({
            hostId: host.id,
            worktreePaths: ["/clones/billing", "/worktrees/billing-3"],
          }),
        ),
      ).resolves.toEqual({ project: { id: billing.id, name: "Billing" } });
      for (const worktreePaths of [["/work/notes"], ["/work/unknown"]]) {
        await expect(
          readJson(await resolve({ hostId: host.id, worktreePaths })),
        ).resolves.toEqual({ project: null });
      }
      expect(
        (await resolve({ hostId: host.id, worktreePaths: [] })).status,
      ).toBe(400);
    });
  });
});
