import { describe, expect, it } from "vitest";
import {
  createDiffStateStore,
  DIFF_CARD_HEADER_HEIGHT_PX,
  estimateCardHeight,
  GIT_DIFF_AUTO_COLLAPSE_FILE_THRESHOLD,
  resolveDiffFileCardInitialState,
  restoreDiffScrollOffset,
} from "./diff-files-store";
import { makeDiffFileEntry as buildEntry } from "./diff-file-fixtures";

it("ограничивает историю Diff и сохраняет недавно изменённые настройки", () => {
  const values = createDiffStateStore("");
  values.write("first", "a");
  for (let index = 0; index < 63; index++) values.write(String(index), "b");
  values.write("first", "edited");
  values.write("next", "c");
  expect(values.read("first")).toBe("edited");
  expect(values.read("0")).toBe("");
  expect(values.read("next")).toBe("c");
});

describe("прокрутка длинного Diff между тредами", () => {
  const measured = new Map([
    ["expanded:earlier", 2900],
    ["expanded:current", 9100],
  ]);
  const position = { key: "expanded:current", offset: 3140 };

  function restore(keys: string[]) {
    return restoreDiffScrollOffset(
      position,
      measured,
      keys.length,
      (index) => keys[index] ?? index,
      () => 40,
      8,
    );
  }

  it("сохраняет место внутри файла с учётом замеров и добавленных выше строк", () => {
    expect(restore(["expanded:earlier", "expanded:current"])).toBe(6048);
    expect(
      restore(["collapsed:new", "expanded:earlier", "expanded:current"]),
    ).toBe(6088);
    expect(restore(["expanded:current"])).toBe(3148);
  });

  it("открывает начало списка, если файл исчез или его свернули", () => {
    expect(restore(["expanded:earlier"])).toBe(0);
    expect(restore(["collapsed:current"])).toBe(0);
  });
});

describe("resolveDiffFileCardInitialState", () => {
  it("collapses by default once the file count exceeds the threshold", () => {
    const fileCount = GIT_DIFF_AUTO_COLLAPSE_FILE_THRESHOLD + 1;
    expect(
      resolveDiffFileCardInitialState({ entry: buildEntry(), fileCount })
        .collapsed,
    ).toBe(true);
  });

  it("expands by default for a small diff", () => {
    expect(
      resolveDiffFileCardInitialState({
        entry: buildEntry(),
        fileCount: GIT_DIFF_AUTO_COLLAPSE_FILE_THRESHOLD,
      }).collapsed,
    ).toBe(false);
  });

  it("collapses deleted files by default even in a small diff", () => {
    expect(
      resolveDiffFileCardInitialState({
        entry: buildEntry({ changeKind: "deleted" }),
        fileCount: 1,
      }).collapsed,
    ).toBe(true);
  });
});

describe("estimateCardHeight", () => {
  it("returns the header floor for a zero-change entry", () => {
    const heightWithChanges = estimateCardHeight({
      entry: buildEntry({ additions: 5, deletions: 5 }),
      collapsed: false,
    });
    const heightWithoutChanges = estimateCardHeight({
      entry: buildEntry(),
      collapsed: false,
    });
    expect(heightWithoutChanges).toBeLessThan(heightWithChanges);
  });

  it("grows with the changed-line count", () => {
    const small = estimateCardHeight({
      entry: buildEntry({ additions: 2 }),
      collapsed: false,
    });
    const larger = estimateCardHeight({
      entry: buildEntry({ additions: 40 }),
      collapsed: false,
    });
    expect(larger).toBeGreaterThan(small);
  });

  it("scales with every changed line of an auto-loaded file", () => {
    const estimate = (additions: number, deletions = 0) =>
      estimateCardHeight({
        entry: buildEntry({ additions, deletions }),
        collapsed: false,
      });
    expect(estimate(300, 100) - estimate(100)).toBe(
      3 * (estimate(200) - estimate(100)),
    );
  });

  it("estimates the notice height for files that do not load automatically", () => {
    const onDemand = estimateCardHeight({
      entry: buildEntry({ additions: 600, loadMode: "on_demand" }),
      collapsed: false,
    });
    const tooLarge = estimateCardHeight({
      entry: buildEntry({ additions: 30_000, loadMode: "too_large" }),
      collapsed: false,
    });
    const small = estimateCardHeight({
      entry: buildEntry({ additions: 5 }),
      collapsed: false,
    });
    expect(tooLarge).toBe(onDemand);
    expect(onDemand).toBeLessThan(small);
  });

  it("estimates the header floor for a collapsed card regardless of change count", () => {
    const entry = buildEntry({ additions: 500, deletions: 500 });
    const expanded = estimateCardHeight({ entry, collapsed: false });
    const collapsed = estimateCardHeight({ entry, collapsed: true });

    expect(collapsed).toBe(DIFF_CARD_HEADER_HEIGHT_PX);
    expect(collapsed).toBeLessThan(expanded);
  });
});
