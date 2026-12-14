import { describe, expect, it } from "vitest";
import { parseGitDiffFiles } from "../git-diff-parsing";
import { buildFilePatch, countPatchLines } from "./build-file-patch";

describe("buildFilePatch", () => {
  it("достраивает заголовок git к ханкам изменённого файла", () => {
    const patch = buildFilePatch({
      path: "src/app.ts",
      previousPath: null,
      changeKind: "modified",
      hunks: "@@ -1 +1 @@\n-a\n+b",
    });
    expect(patch).toBe(
      "diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1 +1 @@\n-a\n+b\n",
    );
    const [file] = parseGitDiffFiles(patch);
    expect(file?.name).toBe("src/app.ts");
    expect(file?.hunks).toHaveLength(1);
  });

  it("помечает новый и удалённый файл через /dev/null", () => {
    const added = buildFilePatch({
      path: "src/new.ts",
      previousPath: null,
      changeKind: "added",
      hunks: "@@ -0,0 +1 @@\n+x\n",
    });
    expect(added).toContain("new file mode 100644\n--- /dev/null\n+++ b/src/new.ts");
    expect(parseGitDiffFiles(added)[0]?.type).toBe("new");
    const deleted = buildFilePatch({
      path: "src/old.ts",
      previousPath: null,
      changeKind: "deleted",
      hunks: "@@ -1 +0,0 @@\n-x\n",
    });
    expect(deleted).toContain("--- a/src/old.ts\n+++ /dev/null");
    expect(parseGitDiffFiles(deleted)[0]?.type).toBe("deleted");
  });

  it("переименование без ханков разбирается как чистое переименование", () => {
    const patch = buildFilePatch({
      path: "src/next.ts",
      previousPath: "src/prev.ts",
      changeKind: "renamed",
      hunks: "",
    });
    const [file] = parseGitDiffFiles(patch);
    expect(file?.prevName).toBe("src/prev.ts");
    expect(file?.name).toBe("src/next.ts");
    expect(file?.type).toBe("rename-pure");
  });

  it("переименование с правками сохраняет старый путь и ханки", () => {
    const [file] = parseGitDiffFiles(
      buildFilePatch({
        path: "src/next.ts",
        previousPath: "src/prev.ts",
        changeKind: "renamed",
        hunks: "@@ -1 +1 @@\n-a\n+b\n",
      }),
    );
    expect(file?.prevName).toBe("src/prev.ts");
    expect(file?.hunks).toHaveLength(1);
  });

  it("полный патч с заголовком возвращает как есть", () => {
    const full = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n";
    expect(
      buildFilePatch({
        path: "x",
        previousPath: null,
        changeKind: "modified",
        hunks: full,
      }),
    ).toBe(full);
  });
});

describe("countPatchLines", () => {
  it("считает добавленные и удалённые строки без заголовков файлов", () => {
    expect(
      countPatchLines("--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-a\n+b\n+c\n ctx\n"),
    ).toEqual({ additions: 2, deletions: 1 });
  });
});
