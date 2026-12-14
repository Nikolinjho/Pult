import {
  buildFeatureCatalog,
  withFeatureExplored,
  type FeatureCatalogDeclaration,
  type FeatureCatalogResponse,
} from "@pult/domain";
import type { AppDeps } from "../../types.js";
import { readUiPreferences, writeUiPreference } from "./ui-preferences.js";

const EXPLORED_WRITE_ATTEMPTS = 3;

export function readFeatureCatalog(
  deps: AppDeps,
  declarations: readonly FeatureCatalogDeclaration[],
  now: Date = new Date(),
): FeatureCatalogResponse {
  const preferences = readUiPreferences(deps);
  return buildFeatureCatalog({
    declarations,
    explored: preferences["features.explored"].value,
    lastOpenedAt: preferences["features.lastOpenedAt"].value,
    now,
  });
}

export type SetFeatureExploredResult =
  | { outcome: "updated"; catalog: FeatureCatalogResponse }
  | { outcome: "unknown_feature" };

export function setFeatureExplored(
  deps: AppDeps,
  declarations: readonly FeatureCatalogDeclaration[],
  args: { id: string; explored: boolean },
  now: Date = new Date(),
): SetFeatureExploredResult {
  if (!declarations.some((feature) => feature.id === args.id)) {
    return { outcome: "unknown_feature" };
  }
  for (let attempt = 0; attempt < EXPLORED_WRITE_ATTEMPTS; attempt++) {
    const entry = readUiPreferences(deps)["features.explored"];
    const next = withFeatureExplored(entry.value, args.id, args.explored);
    if (
      next.length === entry.value.length &&
      next.every((id) => entry.value.includes(id))
    ) {
      break;
    }
    const result = writeUiPreference(deps, {
      expectedRevision: entry.revision,
      key: "features.explored",
      value: next,
    });
    if (result.outcome === "updated") {
      deps.hub.notifySystem(["ui-preferences-changed"]);
      break;
    }
  }
  return {
    outcome: "updated",
    catalog: readFeatureCatalog(deps, declarations, now),
  };
}
