// @vitest-environment jsdom

import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PluginSidebarThread } from "@pult/plugin-sdk/app";
import {
  loadPluginApp,
  renderSlot,
  type PluginRpcTestHandlers,
} from "@pult/plugin-sdk/testing/app";
import {
  makeWorkspaceStatus,
  makeWorkspaceWorkingTree,
} from "../../testing.js";
import { gitRpcContract } from "../../rpc-contract.js";
import type { GitStatusRow } from "../../contract.js";

const app = await loadPluginApp(() => import("../../app.js"));
afterEach(cleanup);

function thread(environmentId: string | null, id: string): PluginSidebarThread {
  return {
    id,
    projectId: "proj_row",
    title: "Row",
    titleFallback: null,
    displayTitle: "Row",
    parentThreadId: null,
    snoozedUntil: null,
    parentNotifications: "auto",
    lifecycleOwnerThreadId: null,
    sourceThreadId: null,
    sectionId: null,
    originKind: null,
    originPluginId: null,
    providerId: "codex",
    status: "idle",
    runtimeStatus: "idle",
    queuedWork: "none",
    hasPendingInteraction: false,
    activity: {
      workflows: 0,
      backgroundAgents: 0,
      backgroundCommands: 0,
      planMode: 0,
    },
    indicator: "none",
    indicatorLabel: null,
    isUnread: false,
    isPinned: false,
    pinnedAt: null,
    pinSortKey: null,
    isArchived: false,
    archivedAt: null,
    href: `/projects/proj_row/threads/${id}`,
    isHidden: false,
    environment:
      environmentId === null
        ? null
        : {
            id: environmentId,
            name: null,
            branchName: "feature/row",
            path: "/work/row",
            isWorktree: true,
            providerId: null,
            workspaceDisplayKind: "other",
          },
    host: null,
    createdAt: 1,
    updatedAt: 1,
    lastReadAt: 1,
    latestAttentionAt: 1,
  };
}

const registration = app.threadRowMetadata.find(
  (slot) => slot.id === "diff-size",
)!;

interface RowProps {
  rows: readonly PluginSidebarThread[];
}

function Rows({ rows }: RowProps) {
  const data = registration.useData?.({ threads: rows });
  const Item = registration.component;
  return rows.map((row) => (
    <div key={row.id} data-testid={row.id}>
      <Item thread={row} data={data} />
    </div>
  ));
}

function renderRows(
  rows: readonly PluginSidebarThread[],
  statuses: Record<string, GitStatusRow>,
) {
  return renderSlot(
    { component: Rows },
    { rows },
    {
      rpc: {
        status: ({ keys }) =>
          Object.fromEntries(keys.map((key) => [key, statuses[key]!])),
      } as PluginRpcTestHandlers<typeof gitRpcContract>,
      experimental_rpcContract: gitRpcContract,
      pluginId: "pult--git",
    },
  );
}

function changed(insertions: number, deletions: number): GitStatusRow {
  return {
    outcome: "available",
    workspace: makeWorkspaceStatus({
      workingTree: makeWorkspaceWorkingTree({
        state: "dirty_uncommitted",
        hasUncommittedChanges: true,
        insertions,
        deletions,
        fileCount: 2,
      }),
    }),
  };
}

describe("размер диффа в строке треда", () => {
  it("регистрирует слот diff-size после пулл-реквеста", () => {
    expect(registration).toMatchObject({ id: "diff-size", order: 20 });
  });

  it("читает статус всех окружений одним запросом и рисует +/- только для изменённых", async () => {
    const view = renderRows(
      [
        thread("env_changed", "thr_changed"),
        thread("env_clean", "thr_clean"),
        thread("env_changed", "thr_same_env"),
        thread(null, "thr_no_env"),
      ],
      {
        env_changed: changed(42, 7),
        env_clean: { outcome: "available", workspace: makeWorkspaceStatus() },
      },
    );
    const badges = await waitFor(() =>
      screen.getAllByRole("img", { name: "Changes: 2 files, +42 -7" }),
    );
    expect(badges).toHaveLength(2);
    expect(screen.getByTestId("thr_changed").textContent).toBe("+42 -7");
    expect(screen.getByTestId("thr_same_env").textContent).toBe("+42 -7");
    expect(screen.getByTestId("thr_clean").textContent).toBe("");
    expect(screen.getByTestId("thr_no_env").textContent).toBe("");
    expect(view.inspection.rpcCalls).toMatchObject([
      { method: "status", input: { keys: ["env_changed", "env_clean"] } },
    ]);
  });

  it("ничего не рисует, когда окружение не git", async () => {
    renderRows([thread("env_plain", "thr_plain")], {
      env_plain: {
        outcome: "not_applicable",
        reason: "non_git_environment",
        message: "Not a git repository.",
      },
    });
    await waitFor(() =>
      expect(screen.getByTestId("thr_plain").textContent).toBe(""),
    );
  });
});
