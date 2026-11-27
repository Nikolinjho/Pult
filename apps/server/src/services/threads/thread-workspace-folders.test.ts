import { describe, expect, it } from "vitest";
import type { ThreadWorkspaceFolder } from "@pult/server-contract";
import {
  itemContextTexts,
  matchWorkspaceFolders,
} from "./thread-workspace-folders.js";

function checkout(
  projectId: string,
  name: string,
  path: string,
): ThreadWorkspaceFolder {
  return {
    id: path,
    kind: "checkout",
    projectId,
    name,
    path,
    hostId: "mac",
    branchName: null,
  };
}

function worktree(
  projectId: string,
  name: string,
  path: string,
  branchName: string | null,
): ThreadWorkspaceFolder {
  return {
    id: path,
    kind: "worktree",
    projectId,
    name,
    path,
    hostId: "mac",
    branchName,
  };
}

const customer = checkout("legacy", "storefront", "/work/storefront");
const customerNext = checkout(
  "next",
  "storefront-next",
  "/work/storefront-next",
);
const gateway = checkout("gateway", "Gateway", "/work/orders-gateway");
const cardWorktree = worktree(
  "legacy",
  "storefront",
  "/work/storefront-worktrees/compact-card-v2",
  "feat/compact-card-v2",
);
const rulesWorktree = worktree(
  "legacy",
  "storefront",
  "/work/storefront-worktrees/compact-card-v2-rules",
  "chore/compact-card-v2-agent-rules",
);
const folders = [customer, customerNext, gateway, cardWorktree, rulesWorktree];

describe("matchWorkspaceFolders", () => {
  it("adds folders mentioned across turns and matches the checkout name", () => {
    expect(
      matchWorkspaceFolders(folders, [
        "Смотрим storefront",
        "Затем orders-gateway",
        "Ещё раз storefront",
      ]),
    ).toEqual([customer, gateway]);
  });

  it("does not match a shorter repository name inside a longer name", () => {
    expect(
      matchWorkspaceFolders(folders, [
        "Посмотри storefront next и storefront-experimental",
      ]),
    ).toEqual([customerNext]);
  });

  it("matches a worktree by its folder name but not by the project name alone", () => {
    expect(matchWorkspaceFolders(folders, ["Работаем в storefront"])).toEqual(
      [customer],
    );
    expect(
      matchWorkspaceFolders(folders, ["Ветка лежит в compact-card-v2"]),
    ).toEqual([cardWorktree]);
  });

  it("matches a worktree from a file path inside it without matching a sibling with a longer name", () => {
    expect(
      matchWorkspaceFolders(folders, [
        "/work/storefront-worktrees/compact-card-v2-rules/.claude/rules/fsd.md",
      ]),
    ).toEqual([rulesWorktree]);
  });

  it("matches a checkout from an absolute path even when its folder name is never written", () => {
    expect(
      matchWorkspaceFolders(folders, ["cwd /work/orders-gateway/src"]),
    ).toEqual([gateway]);
  });
});

describe("itemContextTexts", () => {
  it("reads paths from tool items and the text of agent replies", () => {
    expect(
      itemContextTexts({
        type: "agentMessage",
        id: "m",
        text: "Готово в compact-card-v2",
      }),
    ).toEqual(["Готово в compact-card-v2"]);
    expect(
      itemContextTexts({
        type: "commandExecution",
        id: "c",
        command: "git status",
        cwd: "/work/storefront-worktrees/compact-card-v2",
        status: "completed",
        approvalStatus: null,
      }),
    ).toEqual(["/work/storefront-worktrees/compact-card-v2", "git status"]);
    expect(
      itemContextTexts({
        type: "fileChange",
        id: "f",
        changes: [
          {
            path: "/work/a.ts",
            kind: "update",
            movePath: "/work/b.ts",
          },
        ],
        status: "completed",
        approvalStatus: null,
      }),
    ).toEqual(["/work/a.ts", "/work/b.ts"]);
    expect(
      itemContextTexts({
        type: "toolCall",
        id: "t",
        tool: "Edit",
        arguments: { file_path: "/work/c.ts", old_string: "/work/ignored" },
        status: "completed",
      }),
    ).toEqual(["/work/c.ts"]);
  });
});
