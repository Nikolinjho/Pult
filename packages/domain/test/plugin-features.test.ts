import { describe, expect, it } from "vitest";
import {
  buildFeatureCatalog,
  countNewUnexploredFeatures,
  featureNewBaseline,
  isFeatureShowTarget,
  pluginFeatureDeclarationsSchema,
  resolveFeatureId,
  toFeatureCatalogDeclaration,
  withFeatureExplored,
  type FeatureCatalogDeclaration,
} from "../src/plugin-features.js";
import { pluginPackageJsonSchema } from "../src/plugin-manifest.js";
import { parseUiPreferenceValue } from "../src/ui-preferences.js";

const NOW = new Date("2026-12-14T12:00:00Z");

function declaration(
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

describe("объявления фич в манифесте", () => {
  const base = {
    name: "pult-plugin-acme",
    version: "1.0.0",
    pult: {
      name: "Acme",
      description: "Acme plugin.",
      branding: { icon: "Zap" },
      server: "./server.ts",
    },
  };

  it("принимает фичу со всеми полями и без необязательных", () => {
    const parsed = pluginPackageJsonSchema.safeParse({
      ...base,
      pult: {
        ...base.pult,
        experimental_features: [
          {
            id: "board",
            section: "Threads",
            title: "Board",
            description: "A board.",
            where: "Rail → Board",
            cli: "pult acme board",
            show: "plugin-page:acme/board",
            exploredOn: "panel:acme/board",
            since: "2026-12-01",
          },
          {
            id: "lines",
            section: "Code review",
            title: "Lines",
            description: "Lines.",
            where: "Diff",
            since: "2026-11-01",
          },
        ],
      },
    });
    expect(parsed.success).toBe(true);
  });

  it("отклоняет повторный id, кривую дату и лишние поля", () => {
    const feature = {
      id: "board",
      section: "Threads",
      title: "Board",
      description: "A board.",
      where: "Rail",
      since: "2026-12-01",
    };
    expect(
      pluginFeatureDeclarationsSchema.safeParse([feature, feature]).success,
    ).toBe(false);
    expect(
      pluginFeatureDeclarationsSchema.safeParse([
        { ...feature, since: "1 Dec 2026" },
      ]).success,
    ).toBe(false);
    expect(
      pluginFeatureDeclarationsSchema.safeParse([{ ...feature, extra: 1 }])
        .success,
    ).toBe(false);
    expect(
      pluginFeatureDeclarationsSchema.safeParse([
        { ...feature, exploredOn: "route:/settings" },
      ]).success,
    ).toBe(false);
  });

  it("пропускает только действия палитры команд как цель Show me", () => {
    expect(isFeatureShowTarget("app:thread.searchHistory")).toBe(true);
    expect(isFeatureShowTarget("app:thread.unknown")).toBe(false);
    expect(isFeatureShowTarget("settings:remote-access")).toBe(true);
    expect(isFeatureShowTarget("settings:plugin:acme")).toBe(true);
    expect(isFeatureShowTarget("plugin-page:acme/board")).toBe(true);
    expect(isFeatureShowTarget("plugin:acme/toggle-board")).toBe(true);
    expect(isFeatureShowTarget("https://example.com")).toBe(false);
    expect(isFeatureShowTarget("plugin-page:acme")).toBe(false);
  });
});

describe("каталог фич", () => {
  it("квалифицирует id плагином и заполняет отсутствующие поля null", () => {
    expect(
      toFeatureCatalogDeclaration("acme", {
        id: "board",
        section: "Threads",
        title: "Board",
        description: "A board.",
        where: "Rail",
        since: "2026-12-01",
      }),
    ).toEqual({
      id: "acme/board",
      pluginId: "acme",
      section: "Threads",
      title: "Board",
      description: "A board.",
      where: "Rail",
      cli: null,
      show: null,
      exploredOn: null,
      since: "2026-12-01",
    });
  });

  it("упорядочивает разделы по канону, а незнакомые ставит в конец по алфавиту", () => {
    const catalog = buildFeatureCatalog({
      declarations: [
        declaration({ id: "acme/z", section: "Zeta" }),
        declaration({ id: "acme/a", section: "Appearance" }),
        declaration({ id: "acme/t", section: "Threads" }),
        declaration({ id: "acme/b", section: "Beta" }),
      ],
      explored: [],
      lastOpenedAt: null,
      now: NOW,
    });
    expect(catalog.sections).toEqual(["Threads", "Appearance", "Beta", "Zeta"]);
    expect(catalog.features.map((feature) => feature.id)).toEqual([
      "acme/t",
      "acme/a",
      "acme/b",
      "acme/z",
    ]);
  });

  it("внутри раздела ставит более свежие фичи выше", () => {
    const catalog = buildFeatureCatalog({
      declarations: [
        declaration({ id: "acme/old", since: "2026-10-01" }),
        declaration({ id: "acme/fresh", since: "2026-12-10" }),
      ],
      explored: [],
      lastOpenedAt: null,
      now: NOW,
    });
    expect(catalog.features.map((feature) => feature.id)).toEqual([
      "acme/fresh",
      "acme/old",
    ]);
  });

  it("помечает explored по сохранённому списку", () => {
    const catalog = buildFeatureCatalog({
      declarations: [
        declaration({ id: "acme/a" }),
        declaration({ id: "acme/b" }),
      ],
      explored: ["acme/b", "acme/gone"],
      lastOpenedAt: null,
      now: NOW,
    });
    expect(
      catalog.features.map((feature) => [feature.id, feature.explored]),
    ).toEqual([
      ["acme/a", false],
      ["acme/b", true],
    ]);
  });
});

describe("признак New", () => {
  it("без даты открытия считает новыми фичи последних 30 дней", () => {
    const catalog = buildFeatureCatalog({
      declarations: [
        declaration({ id: "acme/recent", since: "2026-11-20" }),
        declaration({ id: "acme/old", since: "2026-11-10" }),
      ],
      explored: [],
      lastOpenedAt: null,
      now: NOW,
    });
    expect(
      Object.fromEntries(
        catalog.features.map((feature) => [feature.id, feature.isNew]),
      ),
    ).toEqual({ "acme/recent": true, "acme/old": false });
  });

  it("после открытия панели новыми остаются только фичи позже этой даты", () => {
    const baseline = featureNewBaseline("2026-12-05T10:00:00Z", NOW);
    const declarations = [
      declaration({ id: "acme/same-day", since: "2026-12-05" }),
      declaration({ id: "acme/next-day", since: "2026-12-06" }),
      declaration({ id: "acme/explored", since: "2026-12-07" }),
    ];
    expect(
      countNewUnexploredFeatures(declarations, ["acme/explored"], baseline),
    ).toBe(1);
  });

  it("игнорирует нечитаемую дату открытия и откатывается на окно 30 дней", () => {
    expect(featureNewBaseline("not a date", NOW)).toBe(
      featureNewBaseline(null, NOW),
    );
  });

  it("принимает в настройку только ISO-время со смещением", () => {
    expect(
      parseUiPreferenceValue("features.lastOpenedAt", "2026-12-05T10:00:00Z"),
    ).toEqual({ success: true, value: "2026-12-05T10:00:00Z" });
    expect(
      parseUiPreferenceValue("features.lastOpenedAt", "yesterday").success,
    ).toBe(false);
  });
});

describe("отметка explored", () => {
  it("добавляет id один раз и снимает его", () => {
    const marked = withFeatureExplored(["acme/a"], "acme/b", true);
    expect(marked).toEqual(["acme/a", "acme/b"]);
    expect(withFeatureExplored(marked, "acme/b", true)).toEqual([
      "acme/a",
      "acme/b",
    ]);
    expect(withFeatureExplored(marked, "acme/a", false)).toEqual(["acme/b"]);
  });

  it("убирает дубликаты из сохранённого списка", () => {
    expect(
      parseUiPreferenceValue("features.explored", ["acme/a", "acme/a"]),
    ).toEqual({ success: true, value: ["acme/a"] });
  });
});

describe("поиск фичи по id", () => {
  const features = [
    { id: "acme/board" },
    { id: "acme/lines" },
    { id: "other/lines" },
  ];

  it("находит по полному id и по короткому, если он однозначен", () => {
    expect(resolveFeatureId(features, "other/lines")).toEqual({
      kind: "found",
      id: "other/lines",
    });
    expect(resolveFeatureId(features, "board")).toEqual({
      kind: "found",
      id: "acme/board",
    });
  });

  it("сообщает о неоднозначном и неизвестном id", () => {
    expect(resolveFeatureId(features, "lines")).toEqual({
      kind: "ambiguous",
      candidates: ["acme/lines", "other/lines"],
    });
    expect(resolveFeatureId(features, "nope")).toEqual({ kind: "missing" });
  });
});
