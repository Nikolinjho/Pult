import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  derivePluginId,
  FEATURE_SECTION_ORDER,
  pluginPackageJsonSchema,
  toFeatureCatalogDeclaration,
  type FeatureCatalogDeclaration,
} from "@pult/domain";

const PLUGINS_DIR = resolve(import.meta.dirname, "../../../../plugins");

function bundledManifests() {
  return readdirSync(PLUGINS_DIR)
    .map((entry) => join(PLUGINS_DIR, entry, "package.json"))
    .filter((path) => existsSync(path))
    .map((path) => JSON.parse(readFileSync(path, "utf8")) as unknown);
}

function referencedPluginId(target: string): string | null {
  const match = /^(?:plugin-page|plugin|panel|tab):([^/]+)\//u.exec(target);
  if (match?.[1] !== undefined) return match[1];
  const settings = /^settings:plugin:(.+)$/u.exec(target);
  return settings?.[1] ?? null;
}

describe("каталог фич встроенных плагинов", () => {
  const parsed = bundledManifests().map((manifest) =>
    pluginPackageJsonSchema.parse(manifest),
  );
  const pluginIds = new Set(
    parsed.map((manifest) => derivePluginId(manifest.name)),
  );
  const features: FeatureCatalogDeclaration[] = parsed.flatMap((manifest) =>
    (manifest.pult.experimental_features ?? []).map((feature) =>
      toFeatureCatalogDeclaration(derivePluginId(manifest.name), feature),
    ),
  );

  it("содержит фичи из нескольких плагинов с уникальными id", () => {
    expect(features.length).toBeGreaterThan(20);
    expect(new Set(features.map((feature) => feature.id)).size).toBe(
      features.length,
    );
    expect(
      new Set(features.map((feature) => feature.pluginId)).size,
    ).toBeGreaterThan(5);
  });

  it("раскладывает фичи только по известным разделам", () => {
    for (const feature of features) {
      expect(FEATURE_SECTION_ORDER).toContain(feature.section);
    }
  });

  it("ссылается в Show me и exploredOn только на существующие плагины", () => {
    for (const feature of features) {
      for (const target of [feature.show, feature.exploredOn]) {
        if (target === null) continue;
        const pluginId = referencedPluginId(target);
        if (pluginId !== null) expect(pluginIds).toContain(pluginId);
      }
    }
  });

  it("пишет в поле cli только команды pult", () => {
    for (const feature of features) {
      if (feature.cli !== null) expect(feature.cli).toMatch(/^pult /u);
    }
  });
});
