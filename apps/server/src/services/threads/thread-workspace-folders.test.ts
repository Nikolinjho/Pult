import { describe, expect, it } from "vitest";
import type { ThreadWorkspaceFolder } from "@pult/server-contract";
import { matchWorkspaceFolders } from "./thread-workspace-folders.js";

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
  "/work/storefront-worktrees/catalog-sorting",
  "feat/catalog-sorting",
);
const rulesWorktree = worktree(
  "legacy",
  "storefront",
  "/work/storefront-worktrees/catalog-sorting-rules",
  "chore/catalog-sorting-agent-rules",
);
const folders = [customer, customerNext, gateway, cardWorktree, rulesWorktree];

describe("каталоги для работы в треде", () => {
  it("выбор проекта добавляет его checkout без остальных worktree", () => {
    expect(matchWorkspaceFolders(folders, new Set(["legacy"]), [])).toEqual([
      customer,
    ]);
  });

  it("находит worktree по реальному пути внутри него и различает рядом лежащие worktree", () => {
    expect(
      matchWorkspaceFolders(folders, new Set(), [
        "/work/storefront-worktrees/catalog-sorting-rules/src",
      ]),
    ).toEqual([rulesWorktree]);
  });

  it("при вложенных checkout выбирает ближайший корень", () => {
    const nested = checkout("audit", "audit", "/work/storefront/tools/audit");
    expect(
      matchWorkspaceFolders([...folders, nested], new Set(), [
        "/work/storefront/tools/audit/src",
      ]),
    ).toEqual([nested]);
  });
});
