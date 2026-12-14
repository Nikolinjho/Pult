import { z } from "zod";
import { appCommandIdSchema } from "./app-keybindings.js";

export const FEATURE_DEFAULT_NEW_WINDOW_DAYS = 30;
export const PLUGIN_FEATURES_MAX_COUNT = 100;

export const FEATURE_SECTION_ORDER: readonly string[] = [
  "Threads",
  "Composer",
  "Code review",
  "Git",
  "Environments",
  "Agents",
  "Access",
  "Appearance",
];

const PLUGIN_ID_PART = "[a-z0-9][a-z0-9-]*";
const SLUG_PART = "[A-Za-z0-9_-]+";
const SETTINGS_SECTION_PART = "[a-z0-9][a-z0-9-]*";

const featureIdSchema = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]*$/u,
    'feature ids use lowercase letters, digits and "-", starting with a letter or digit',
  )
  .max(64);

const featureTextSchema = (max: number) => z.string().trim().min(1).max(max);

const featureDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u, "since is a date written YYYY-MM-DD")
  .refine(
    (value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)),
    "since is not a valid date",
  );

const SHOW_TARGET_PATTERNS: readonly RegExp[] = [
  new RegExp(`^settings:${SETTINGS_SECTION_PART}$`, "u"),
  new RegExp(`^settings:plugin:${PLUGIN_ID_PART}$`, "u"),
  new RegExp(`^plugin-page:${PLUGIN_ID_PART}/${SLUG_PART}$`, "u"),
  new RegExp(`^plugin:${PLUGIN_ID_PART}/${SLUG_PART}$`, "u"),
];

export function isFeatureShowTarget(value: string): boolean {
  if (value.startsWith("app:")) {
    return appCommandIdSchema.safeParse(value.slice(4)).success;
  }
  return SHOW_TARGET_PATTERNS.some((pattern) => pattern.test(value));
}

const featureShowTargetSchema = z
  .string()
  .max(256)
  .refine(isFeatureShowTarget, {
    message:
      "show is a command palette action id: app:<command>, settings:<section>, settings:plugin:<pluginId>, plugin-page:<pluginId>/<panelId> or plugin:<pluginId>/<commandId>",
  });

const EXPLORED_ON_PATTERNS: readonly RegExp[] = [
  new RegExp(`^panel:${PLUGIN_ID_PART}/${SLUG_PART}$`, "u"),
  new RegExp(`^settings:${SETTINGS_SECTION_PART}$`, "u"),
  new RegExp(`^tab:${PLUGIN_ID_PART}/${SLUG_PART}$`, "u"),
];

const featureExploredOnSchema = z
  .string()
  .max(256)
  .refine(
    (value) => EXPLORED_ON_PATTERNS.some((pattern) => pattern.test(value)),
    {
      message:
        "exploredOn is panel:<pluginId>/<panelPath>, settings:<section> or tab:<pluginId>/<tabId>",
    },
  );

export const pluginFeatureDeclarationSchema = z
  .object({
    id: featureIdSchema,
    section: featureTextSchema(40),
    title: featureTextSchema(80),
    description: featureTextSchema(300),
    where: featureTextSchema(120),
    cli: featureTextSchema(200).optional(),
    show: featureShowTargetSchema.optional(),
    exploredOn: featureExploredOnSchema.optional(),
    since: featureDateSchema,
  })
  .strict();

export type PluginFeatureDeclaration = z.infer<
  typeof pluginFeatureDeclarationSchema
>;

export const pluginFeatureDeclarationsSchema = z
  .array(pluginFeatureDeclarationSchema)
  .max(PLUGIN_FEATURES_MAX_COUNT)
  .superRefine((features, context) => {
    const seen = new Set<string>();
    features.forEach((feature, index) => {
      if (seen.has(feature.id)) {
        context.addIssue({
          code: "custom",
          path: [index, "id"],
          message: `duplicate feature id "${feature.id}"`,
        });
      }
      seen.add(feature.id);
    });
  });

export interface FeatureCatalogDeclaration {
  id: string;
  pluginId: string;
  section: string;
  title: string;
  description: string;
  where: string;
  cli: string | null;
  show: string | null;
  exploredOn: string | null;
  since: string;
}

export interface FeatureCatalogEntry extends FeatureCatalogDeclaration {
  explored: boolean;
  isNew: boolean;
}

export interface FeatureCatalogResponse {
  features: FeatureCatalogEntry[];
  sections: string[];
  lastOpenedAt: string | null;
}

export function qualifiedFeatureId(
  pluginId: string,
  featureId: string,
): string {
  return `${pluginId}/${featureId}`;
}

export function toFeatureCatalogDeclaration(
  pluginId: string,
  feature: PluginFeatureDeclaration,
): FeatureCatalogDeclaration {
  return {
    id: qualifiedFeatureId(pluginId, feature.id),
    pluginId,
    section: feature.section,
    title: feature.title,
    description: feature.description,
    where: feature.where,
    cli: feature.cli ?? null,
    show: feature.show ?? null,
    exploredOn: feature.exploredOn ?? null,
    since: feature.since,
  };
}

export function featureNewBaseline(
  lastOpenedAt: string | null,
  now: Date,
): number {
  if (lastOpenedAt !== null) {
    const parsed = Date.parse(lastOpenedAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return now.getTime() - FEATURE_DEFAULT_NEW_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

export function isFeatureNew(since: string, baseline: number): boolean {
  return Date.parse(`${since}T00:00:00Z`) > baseline;
}

export function orderFeatureSections(sections: Iterable<string>): string[] {
  const unique = [...new Set(sections)];
  const rank = (section: string) => {
    const index = FEATURE_SECTION_ORDER.indexOf(section);
    return index === -1 ? FEATURE_SECTION_ORDER.length : index;
  };
  return unique.sort(
    (left, right) => rank(left) - rank(right) || left.localeCompare(right),
  );
}

export function buildFeatureCatalog(args: {
  declarations: readonly FeatureCatalogDeclaration[];
  explored: readonly string[];
  lastOpenedAt: string | null;
  now: Date;
}): FeatureCatalogResponse {
  const explored = new Set(args.explored);
  const baseline = featureNewBaseline(args.lastOpenedAt, args.now);
  const sections = orderFeatureSections(
    args.declarations.map((feature) => feature.section),
  );
  const features = args.declarations
    .map((feature) => ({
      ...feature,
      explored: explored.has(feature.id),
      isNew: isFeatureNew(feature.since, baseline),
    }))
    .sort(
      (left, right) =>
        sections.indexOf(left.section) - sections.indexOf(right.section) ||
        right.since.localeCompare(left.since) ||
        left.title.localeCompare(right.title),
    );
  return { features, sections, lastOpenedAt: args.lastOpenedAt };
}

export function countNewUnexploredFeatures(
  features: readonly FeatureCatalogDeclaration[],
  explored: readonly string[],
  baseline: number,
): number {
  const exploredIds = new Set(explored);
  return features.filter(
    (feature) =>
      !exploredIds.has(feature.id) && isFeatureNew(feature.since, baseline),
  ).length;
}

export function withFeatureExplored(
  explored: readonly string[],
  id: string,
  value: boolean,
): string[] {
  const rest = explored.filter((entry) => entry !== id);
  return value ? [...rest, id] : rest;
}

export type FeatureIdResolution =
  | { kind: "found"; id: string }
  | { kind: "missing" }
  | { kind: "ambiguous"; candidates: string[] };

export function resolveFeatureId(
  features: readonly Pick<FeatureCatalogDeclaration, "id">[],
  input: string,
): FeatureIdResolution {
  const query = input.trim();
  if (features.some((feature) => feature.id === query)) {
    return { kind: "found", id: query };
  }
  const candidates = features
    .map((feature) => feature.id)
    .filter((id) => id.slice(id.indexOf("/") + 1) === query);
  const [only, ...others] = candidates;
  if (only === undefined) return { kind: "missing" };
  if (others.length > 0) return { kind: "ambiguous", candidates };
  return { kind: "found", id: only };
}
