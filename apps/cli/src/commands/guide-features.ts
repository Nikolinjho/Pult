import {
  resolveFeatureId,
  type FeatureCatalogEntry,
  type FeatureCatalogResponse,
} from "@pult/domain";
import type { PultSdk } from "@pult/sdk";
import { CliUsageError } from "../cli-usage-error.js";
import { outputJson } from "../command-result.js";

export interface GuideFeaturesOptions {
  json?: boolean;
  new?: boolean;
  section?: string;
}

export function filterCatalogFeatures(
  catalog: FeatureCatalogResponse,
  options: Pick<GuideFeaturesOptions, "new" | "section">,
): FeatureCatalogEntry[] {
  const section = options.section?.trim().toLowerCase();
  if (
    section !== undefined &&
    !catalog.sections.some((entry) => entry.toLowerCase() === section)
  ) {
    throw new CliUsageError({
      code: "invalid_value",
      hint: `Sections: ${catalog.sections.join(", ")}`,
      message: `Unknown section '${options.section ?? ""}'.`,
    });
  }
  return catalog.features.filter(
    (feature) =>
      (options.new !== true || feature.isNew) &&
      (section === undefined || feature.section.toLowerCase() === section),
  );
}

export function formatFeatureCatalog(
  catalog: FeatureCatalogResponse,
  features: readonly FeatureCatalogEntry[],
): string {
  const explored = catalog.features.filter((feature) => feature.explored);
  const fresh = catalog.features.filter(
    (feature) => feature.isNew && !feature.explored,
  );
  const lines = [
    `Explored ${explored.length} of ${catalog.features.length} · ${fresh.length} new to explore`,
  ];
  if (features.length === 0) {
    lines.push("", "No features match.");
    return lines.join("\n");
  }
  for (const section of catalog.sections) {
    const inSection = features.filter((feature) => feature.section === section);
    if (inSection.length === 0) continue;
    lines.push("", section);
    for (const feature of inSection) {
      lines.push(
        `  ${feature.explored ? "[x]" : "[ ]"} ${feature.title}${feature.isNew ? "  New" : ""}  (${feature.id})`,
        `      ${feature.description}`,
        `      Where: ${feature.where}`,
      );
      if (feature.cli !== null) lines.push(`      CLI: ${feature.cli}`);
    }
  }
  lines.push(
    "",
    "Mark one explored with `pult guide features done <id>`; `undone <id>` clears it.",
  );
  return lines.join("\n");
}

export async function runGuideFeatures(args: {
  sdk: () => PultSdk;
  rest: readonly string[];
  options: GuideFeaturesOptions;
}): Promise<void> {
  const [verb, id, ...extra] = args.rest;
  if (verb === undefined) {
    const catalog = await args.sdk().system.experimental_features.list();
    const features = filterCatalogFeatures(catalog, args.options);
    if (outputJson(args.options, { ...catalog, features })) return;
    console.log(formatFeatureCatalog(catalog, features));
    return;
  }
  if (verb !== "done" && verb !== "undone") {
    throw new CliUsageError({
      code: "invalid_value",
      hint: "Use `pult guide features`, `pult guide features done <id>` or `pult guide features undone <id>`.",
      message: `Unknown features action '${verb}'.`,
    });
  }
  if (id === undefined || extra.length > 0) {
    throw new CliUsageError({
      code: "invalid_value",
      hint: `Usage: pult guide features ${verb} <id>`,
      message: `pult guide features ${verb} takes exactly one feature id.`,
    });
  }
  if (args.options.new === true || args.options.section !== undefined) {
    throw new CliUsageError({
      code: "invalid_value",
      hint: "--new and --section filter the list only.",
      message: `--new and --section do not apply to ${verb}.`,
    });
  }
  const sdk = args.sdk();
  const catalog = await sdk.system.experimental_features.list();
  const resolved = resolveFeatureId(catalog.features, id);
  if (resolved.kind === "missing") {
    throw new CliUsageError({
      code: "not_found",
      hint: "Run `pult guide features` to list feature ids.",
      message: `Unknown feature '${id}'.`,
    });
  }
  if (resolved.kind === "ambiguous") {
    throw new CliUsageError({
      code: "invalid_value",
      hint: `Use one of: ${resolved.candidates.join(", ")}`,
      message: `Feature id '${id}' matches several features.`,
    });
  }
  const explored = verb === "done";
  const updated = await sdk.system.experimental_features.setExplored({
    id: resolved.id,
    explored,
  });
  const feature = updated.features.find((entry) => entry.id === resolved.id);
  if (outputJson(args.options, { id: resolved.id, explored })) return;
  console.log(
    `${feature?.title ?? resolved.id} (${resolved.id}) is ${explored ? "explored" : "not explored"}.`,
  );
}
