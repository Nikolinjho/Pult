import type { PluginBrowserPultSdk } from "@pult/plugin-sdk/app";

export type FeatureCatalog = Awaited<
  ReturnType<PluginBrowserPultSdk["system"]["experimental_features"]["list"]>
>;
export type FeatureCatalogDeclaration = Omit<
  FeatureCatalog["features"][number],
  "explored" | "isNew"
>;

const NEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export function featureNewBaseline(
  lastOpenedAt: string | null,
  now: number,
): number {
  if (lastOpenedAt !== null) {
    const parsed = Date.parse(lastOpenedAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return now - NEW_WINDOW_MS;
}

export function isFeatureNew(since: string, baseline: number): boolean {
  return Date.parse(`${since}T00:00:00Z`) > baseline;
}

export const FEATURES_PANEL_ID = "features";
export const FEATURES_PANEL_PATH = "features";
export const FEATURES_PANEL_TITLE = "What's in Pult";

export type FeatureFilterMode = "all" | "new" | "todo";

export interface FeatureRowView extends FeatureCatalogDeclaration {
  explored: boolean;
  isNew: boolean;
}

export interface FeatureGroup {
  section: string;
  features: FeatureRowView[];
}

export function toFeatureRows(
  declarations: readonly FeatureCatalogDeclaration[],
  explored: ReadonlySet<string>,
  baseline: number,
): FeatureRowView[] {
  return declarations.map((feature) => ({
    ...feature,
    explored: explored.has(feature.id),
    isNew: isFeatureNew(feature.since, baseline),
  }));
}

export function sectionsOf(
  features: readonly Pick<FeatureCatalogDeclaration, "section">[],
  order: readonly string[],
): string[] {
  const present = new Set(features.map((feature) => feature.section));
  return [
    ...order.filter((section) => present.has(section)),
    ...[...present].filter((section) => !order.includes(section)).sort(),
  ];
}

export function matchesFeatureQuery(
  feature: Pick<FeatureCatalogDeclaration, "title" | "description" | "where">,
  query: string,
): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack =
    `${feature.title} ${feature.description} ${feature.where}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function filterFeatures(
  rows: readonly FeatureRowView[],
  filter: { section: string | null; mode: FeatureFilterMode; query: string },
): FeatureRowView[] {
  return rows.filter(
    (row) =>
      (filter.section === null || row.section === filter.section) &&
      (filter.mode === "all" ||
        (filter.mode === "new" && row.isNew) ||
        (filter.mode === "todo" && !row.explored)) &&
      matchesFeatureQuery(row, filter.query),
  );
}

export function groupFeatures(
  rows: readonly FeatureRowView[],
  order: readonly string[],
): FeatureGroup[] {
  return sectionsOf(rows, order).map((section) => ({
    section,
    features: rows
      .filter((row) => row.section === section)
      .sort(
        (left, right) =>
          right.since.localeCompare(left.since) ||
          left.title.localeCompare(right.title),
      ),
  }));
}

export function sectionCounts(
  rows: readonly FeatureRowView[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.section, (counts.get(row.section) ?? 0) + 1);
  }
  return counts;
}

export function newUnexploredCount(rows: readonly FeatureRowView[]): number {
  return rows.filter((row) => row.isNew && !row.explored).length;
}

export function sectionFromSubPath(subPath: string): string | null {
  if (subPath === "") return null;
  const [first] = subPath.split("/");
  if (first === undefined || first === "") return null;
  try {
    return decodeURIComponent(first);
  } catch {
    return null;
  }
}

const featurePlural = new Intl.PluralRules("ru");

export function featureBadgeLabel(
  count: number,
  language: "en" | "ru" = "en",
): string {
  if (language === "ru") {
    const form = featurePlural.select(count);
    return `${count} ${form === "one" ? "новая функция" : form === "few" ? "новые функции" : "новых функций"}`;
  }
  return `${count} new feature${count === 1 ? "" : "s"} to explore`;
}

export type ExploredPlace =
  | { kind: "panel"; pluginId: string; path: string }
  | { kind: "settings"; section: string }
  | { kind: "tab"; pluginId: string; tabId: string };

export function placeKey(place: ExploredPlace): string {
  switch (place.kind) {
    case "panel":
      return `panel:${place.pluginId}/${place.path}`;
    case "settings":
      return `settings:${place.section}`;
    case "tab":
      return `tab:${place.pluginId}/${place.tabId}`;
  }
}

export function featuresExploredAt(
  features: readonly Pick<FeatureCatalogDeclaration, "id" | "exploredOn">[],
  places: readonly ExploredPlace[],
  explored: ReadonlySet<string>,
): string[] {
  const keys = new Set(places.map(placeKey));
  return features
    .filter(
      (feature) =>
        feature.exploredOn !== null &&
        keys.has(feature.exploredOn) &&
        !explored.has(feature.id),
    )
    .map((feature) => feature.id);
}
