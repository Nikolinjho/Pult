import { describe, expect, it } from "vitest";
import {
  featureBadgeLabel,
  featuresExploredAt,
  filterFeatures,
  groupFeatures,
  matchesFeatureQuery,
  newUnexploredCount,
  sectionCounts,
  sectionFromSubPath,
  toFeatureRows,
  type FeatureCatalogDeclaration,
} from "./model";

const SECTION_ORDER = ["Threads", "Code review", "Access"];

function feature(
  overrides: Partial<FeatureCatalogDeclaration> & { id: string },
): FeatureCatalogDeclaration {
  return {
    pluginId: "acme",
    section: "Threads",
    title: overrides.id,
    description: "Does a thing.",
    where: "Sidebar",
    cli: null,
    show: null,
    exploredOn: null,
    since: "2026-01-01",
    ...overrides,
  };
}

const BASELINE = Date.parse("2026-12-01T00:00:00Z");
const REMOTE = feature({
  id: "acme/remote",
  title: "Remote access",
  section: "Access",
  where: "Settings → Remote access",
  since: "2026-12-10",
  exploredOn: "settings:remote-access",
});
const DECLARATIONS = [
  feature({
    id: "acme/board",
    title: "Board",
    section: "Code review",
    since: "2026-12-05",
    exploredOn: "panel:acme/board",
  }),
  feature({
    id: "acme/snooze",
    title: "Snooze",
    description: "Hide a thread until later.",
    since: "2026-11-02",
  }),
  REMOTE,
];

describe("строки каталога", () => {
  const rows = toFeatureRows(DECLARATIONS, new Set(["acme/board"]), BASELINE);

  it("помечает New по дате открытия и explored по сохранённому списку", () => {
    expect(rows.map((row) => [row.id, row.isNew, row.explored])).toEqual([
      ["acme/board", true, true],
      ["acme/snooze", false, false],
      ["acme/remote", true, false],
    ]);
    expect(newUnexploredCount(rows)).toBe(1);
  });

  it("фильтрует по разделу, режиму и поиску", () => {
    const ids = (filter: Parameters<typeof filterFeatures>[1]) =>
      filterFeatures(rows, filter).map((row) => row.id);
    expect(ids({ section: "Access", mode: "all", query: "" })).toEqual([
      "acme/remote",
    ]);
    expect(ids({ section: null, mode: "new", query: "" })).toEqual([
      "acme/board",
      "acme/remote",
    ]);
    expect(ids({ section: null, mode: "todo", query: "" })).toEqual([
      "acme/snooze",
      "acme/remote",
    ]);
    expect(ids({ section: null, mode: "all", query: "until LATER" })).toEqual([
      "acme/snooze",
    ]);
    expect(ids({ section: "Access", mode: "todo", query: "board" })).toEqual(
      [],
    );
  });

  it("ищет по названию, описанию и месту, требуя все слова", () => {
    expect(matchesFeatureQuery(REMOTE, "settings remote")).toBe(true);
    expect(matchesFeatureQuery(REMOTE, "settings board")).toBe(false);
  });

  it("группирует по разделам в каноническом порядке и считает их", () => {
    expect(
      groupFeatures(rows, SECTION_ORDER).map((group) => [
        group.section,
        group.features.map((row) => row.id),
      ]),
    ).toEqual([
      ["Threads", ["acme/snooze"]],
      ["Code review", ["acme/board"]],
      ["Access", ["acme/remote"]],
    ]);
    expect(Object.fromEntries(sectionCounts(rows))).toEqual({
      "Code review": 1,
      Threads: 1,
      Access: 1,
    });
  });
});

describe("раздел из пути панели", () => {
  it.each([
    ["", null],
    ["Code%20review", "Code review"],
    ["Access/extra", "Access"],
    ["%E0%A4%A", null],
  ])("%s → %s", (subPath, section) => {
    expect(sectionFromSubPath(subPath)).toBe(section);
  });
});

describe("автоматическая отметка explored", () => {
  it("отмечает только фичи, чьё место открыто, и только ещё не отмеченные", () => {
    expect(
      featuresExploredAt(
        DECLARATIONS,
        [
          { kind: "panel", pluginId: "acme", path: "board" },
          { kind: "settings", section: "remote-access" },
        ],
        new Set(["acme/board"]),
      ),
    ).toEqual(["acme/remote"]);
    expect(
      featuresExploredAt(
        DECLARATIONS,
        [{ kind: "tab", pluginId: "acme", tabId: "board" }],
        new Set(),
      ),
    ).toEqual([]);
  });
});

it("подписывает бейдж с учётом числа", () => {
  expect(featureBadgeLabel(1)).toBe("1 new feature to explore");
  expect(featureBadgeLabel(3)).toBe("3 new features to explore");
});

it.each([
  [1, "1 новая функция"],
  [12, "12 новых функций"],
  [22, "22 новые функции"],
  [29, "29 новых функций"],
] as const)("согласует подпись счётчика новых функций (%i)", (count, label) => {
  expect(featureBadgeLabel(count, "ru")).toBe(label);
});
