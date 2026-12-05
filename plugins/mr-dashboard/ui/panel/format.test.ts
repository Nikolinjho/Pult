import { describe, expect, it } from "vitest";
import type { Application } from "../../contract";
import { mergeRequestFixture } from "../row/fixtures";
import {
  formatDuration,
  groupByApplication,
  lineInPatch,
  pipelineChip,
  relativeTime,
  withCollapsed,
} from "./format";
import { discussionTarget } from "./MergeRequestDetail";

const NOW = Date.parse("2026-12-01T12:00:00.000Z");

const APP: Application = {
  id: "src_a:shop/storefront",
  sourceId: "src_a",
  projectPath: "shop/storefront",
  name: "Storefront",
  projectId: "proj_store",
  origin: "project",
  showInDashboard: true,
  watchByDefault: false,
};

describe("форматирование панели", () => {
  it("группы идут в порядке приложений, неизвестные и без приложения — в Other", () => {
    const groups = groupByApplication(
      [
        mergeRequestFixture({ key: "a", applicationId: null }),
        mergeRequestFixture({ key: "b", attention: ["review_requested"] }),
        mergeRequestFixture({ key: "c", applicationId: "src_a:hidden/app" }),
      ],
      [APP],
    );
    expect(
      groups.map((group) => [
        group.id,
        group.mergeRequests.map((mr) => mr.key),
        group.needsMeCount,
      ]),
    ).toEqual([
      ["src_a:shop/storefront", ["b"], 1],
      ["other", ["a", "c"], 0],
    ]);
  });

  it("чип pipeline учитывает слияние и конфликты раньше статуса", () => {
    const failed = {
      id: 1,
      status: "failed" as const,
      webUrl: "https://gitlab.example.com/p/1",
    };
    expect(
      pipelineChip({ state: "merged", hasConflicts: true, pipeline: failed }),
    ).toMatchObject({ label: "Merged" });
    expect(
      pipelineChip({ state: "open", hasConflicts: true, pipeline: failed }),
    ).toMatchObject({ label: "Conflicts", tone: "danger" });
    expect(
      pipelineChip({ state: "open", hasConflicts: false, pipeline: null }),
    ).toBeNull();
  });

  it("строка попадает в дифф только внутри новых строк ханков", () => {
    const patch = "@@ -10,3 +12,4 @@\n a\n+b\n c\n d\n@@ -40 +50,0 @@\n-x\n";
    expect(lineInPatch(patch, 12)).toBe(true);
    expect(lineInPatch(patch, 15)).toBe(true);
    expect(lineInPatch(patch, 16)).toBe(false);
    expect(lineInPatch(patch, 50)).toBe(false);
  });

  it("время и длительность коротко", () => {
    expect(relativeTime("2026-12-01T11:48:00.000Z", NOW)).toBe("12m");
    expect(relativeTime("2026-11-30T10:00:00.000Z", NOW)).toBe("yesterday");
    expect(relativeTime("garbage", NOW)).toBe("");
    expect(formatDuration(220)).toBe("3m 40s");
    expect(formatDuration(34)).toBe("34s");
    expect(formatDuration(null)).toBe("");
  });

  it("свёртка группы не дублирует ключи", () => {
    expect(withCollapsed(["x", "y"], "y", true)).toEqual(["x", "y"]);
    expect(withCollapsed(["x", "y"], "x", false)).toEqual(["y"]);
  });

  it("обсуждение ведёт на сайт без позиции, без треда или по настройке", () => {
    const discussion = {
      position: { path: "a.ts", line: 3 },
      noteWebUrl: "https://gitlab.example.com/n#note_1",
    };
    const link = {
      projectId: "p",
      thread: { threadId: "t", title: "T", environmentId: "e" },
    };
    expect(
      discussionTarget({
        discussion,
        display: { openComments: "pult-diff" },
        link,
      }),
    ).toEqual({ kind: "diff" });
    for (const input of [
      { discussion, display: { openComments: "source-site" as const }, link },
      { discussion: { ...discussion, position: null }, display: null, link },
      { discussion, display: null, link: { projectId: "p", thread: null } },
      { discussion, display: null, link: null },
    ])
      expect(discussionTarget(input)).toEqual({
        kind: "site",
        url: discussion.noteWebUrl,
      });
  });
});
