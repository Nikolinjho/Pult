import { describe, expect, it } from "vitest";
import { toFileChangeWithStats } from "../src/diff/file-change-diff.js";

describe("toFileChangeWithStats", () => {
  it("считает добавленные и удалённые строки в diff", () => {
    expect(
      toFileChangeWithStats({
        path: "garden/plan.md",
        kind: "update",
        diff: "--- a/garden/plan.md\n+++ b/garden/plan.md\n@@ -1,2 +1,3 @@\n # Plan\n-peas\n+beans\n+mint\n",
      }),
    ).toMatchObject({ movePath: null, diffStats: { added: 2, removed: 1 } });
  });

  it("считает строки нового и удалённого файла, если вместо diff пришло содержимое", () => {
    expect(
      toFileChangeWithStats({ path: "new.md", kind: "add", diff: "a\n-b\n" })
        .diffStats,
    ).toEqual({ added: 2, removed: 0 });
    expect(
      toFileChangeWithStats({ path: "old.md", kind: "delete", diff: "a\n+b\n" })
        .diffStats,
    ).toEqual({ added: 0, removed: 2 });
  });

  it("сохраняет отсутствие diff", () => {
    expect(
      toFileChangeWithStats({
        path: "draft.md",
        kind: "update",
        movePath: "final.md",
      }),
    ).toEqual({
      path: "draft.md",
      kind: "update",
      movePath: "final.md",
      diff: null,
      diffStats: { added: 0, removed: 0 },
    });
  });
});
