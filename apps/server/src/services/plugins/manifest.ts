import {
  LEGACY_PLUGIN_PACKAGE_PREFIX,
  reportLegacyNameUsed,
} from "@pult/config/legacy-names";
import { findSkillFiles } from "@pult/skill-index";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import semver from "semver";
import {
  derivePluginId,
  isCodeThemeFilePath,
  isPluginOwnedIconPath,
  pluginPackageJsonSchema,
  type UiCodeThemeDeclaration,
} from "@pult/domain";
import { resolvePluginCodeThemePath } from "../system/code-themes.js";
import {
  readPluginPackageJsonFile,
  resolveManifestAssetFile,
  resolveManifestEntryFile,
  resolveManifestPath,
  assertValidPluginCompactIconSvg,
  assertValidPluginIconSvg,
} from "@pult/plugin-build";

export interface PluginManifest {
  id: string;
  packageName: string;
  version: string;
  name: string;
  description: string;
  branding: {
    icon?: string;
    compactIconPath?: string;
    logo?: {
      lightPath: string;
      darkPath?: string;
    };
    icons: ReadonlyMap<string, string>;
  };
  pultEngineRange: string | undefined;
  pultPluginSdkRange: string | undefined;
  providerCatalog: Array<{ id: string; displayName: string }>;
  serverEntry: string;
  appEntry: string | undefined;
  hostEntry: string | undefined;
  themes: Array<{
    id: string;
    name: string;
    description: string | null;
    cssPath: string;
    codeTheme: UiCodeThemeDeclaration | null;
    codeThemePaths: { dark?: string; light?: string };
  }>;
  skillsRootPaths: string[];
  skillNames: string[];
  rootDir: string;
}

async function readSkillNames(rootPaths: string[]): Promise<string[]> {
  const names = new Set<string>();
  for (const rootPath of rootPaths) {
    for (const skill of await findSkillFiles({
      path: rootPath,
      shape: "skill",
      boundaryPath: null,
    })) {
      names.add(skill.name);
    }
  }
  return [...names].sort();
}

export async function readPluginManifest(
  rootDir: string,
): Promise<PluginManifest> {
  const packageJsonPath = join(rootDir, "package.json");
  const json = await readPluginPackageJsonFile(packageJsonPath);
  const parsed = pluginPackageJsonSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.join(".") ?? "";
    throw new Error(
      `invalid plugin package.json${path ? ` (${path})` : ""}: ${issue?.message ?? "unknown error"}`,
    );
  }
  const { name: packageName, version, engines, pult } = parsed.data;
  if (
    engines?.bbPluginSdk !== undefined &&
    semver.validRange(engines.bbPluginSdk) === null
  ) {
    throw new Error(
      "invalid plugin package.json (engines.bbPluginSdk): must be a valid semver range",
    );
  }
  const serverEntry = await resolveManifestEntryFile(
    rootDir,
    pult.server,
    "pult.server",
  );
  const hostEntry = pult.host
    ? await resolveManifestEntryFile(rootDir, pult.host, "pult.host")
    : undefined;
  const skillsRootPaths = (pult.skills ?? ["skills"]).map((entry) =>
    resolveManifestPath(rootDir, entry.replace(/\/\*$/, ""), "pult.skills"),
  );
  const resolveBrandingAsset = (entry: string, label: string): string => {
    if (!/\.(svg|png|webp)$/i.test(entry)) {
      throw new Error(
        `manifest ${label} must point at a .svg, .png, or .webp file, got "${entry}"`,
      );
    }
    return resolveManifestPath(rootDir, entry, label);
  };
  const brandingLogo =
    pult.branding.logo === undefined
      ? undefined
      : {
          lightPath: resolveBrandingAsset(
            pult.branding.logo.light,
            "pult.branding.logo.light",
          ),
          ...(pult.branding.logo.dark === undefined
            ? {}
            : {
                darkPath: resolveBrandingAsset(
                  pult.branding.logo.dark,
                  "pult.branding.logo.dark",
                ),
              }),
        };
  const brandingCompactIconPath =
    pult.branding.icon !== undefined && isPluginOwnedIconPath(pult.branding.icon)
      ? resolveBrandingAsset(pult.branding.icon, "pult.branding.icon")
      : undefined;
  for (const [label, assetPath] of [
    ["pult.branding.icon", brandingCompactIconPath],
    ["pult.branding.logo.light", brandingLogo?.lightPath],
    ["pult.branding.logo.dark", brandingLogo?.darkPath],
  ] as const) {
    if (assetPath === undefined) continue;
    const realAsset = await resolveManifestAssetFile(rootDir, assetPath, label);
    if (label === "pult.branding.icon") {
      assertValidPluginCompactIconSvg(await readFile(realAsset), label);
    }
  }
  const brandingIcons = new Map<string, string>();
  for (const [name, entry] of Object.entries(
    pult.branding.experimental_icons ?? {},
  )) {
    const label = `pult.branding.experimental_icons["${name}"]`;
    const realAsset = await resolveManifestAssetFile(
      rootDir,
      resolveManifestPath(rootDir, entry, label),
      label,
    );
    assertValidPluginIconSvg(await readFile(realAsset), label);
    brandingIcons.set(name, realAsset);
  }
  const themeIds = new Set<string>();
  const themes = (pult.themes ?? []).map((theme) => {
    if (themeIds.has(theme.id)) {
      throw new Error(`manifest pult.themes contains duplicate id "${theme.id}"`);
    }
    themeIds.add(theme.id);
    if (!theme.css.toLowerCase().endsWith(".css")) {
      throw new Error(
        `manifest pult.themes theme "${theme.id}" must point at a .css file`,
      );
    }
    const codeTheme = theme.codeTheme ?? null;
    const codeThemePaths: { dark?: string; light?: string } = {};
    if (codeTheme?.dark !== undefined && isCodeThemeFilePath(codeTheme.dark)) {
      codeThemePaths.dark = resolvePluginCodeThemePath(
        rootDir,
        theme.id,
        "dark",
        codeTheme.dark,
      );
    }
    if (
      codeTheme?.light !== undefined &&
      isCodeThemeFilePath(codeTheme.light)
    ) {
      codeThemePaths.light = resolvePluginCodeThemePath(
        rootDir,
        theme.id,
        "light",
        codeTheme.light,
      );
    }
    return {
      id: theme.id,
      name: theme.name,
      description: theme.description ?? null,
      cssPath: resolveManifestPath(
        rootDir,
        theme.css,
        `pult.themes.${theme.id}.css`,
      ),
      codeTheme,
      codeThemePaths,
    };
  });
  for (const theme of themes) {
    try {
      await stat(theme.cssPath);
    } catch {
      throw new Error(
        `manifest pult.themes theme "${theme.id}" points at a missing file`,
      );
    }
    for (const [side, path] of Object.entries(theme.codeThemePaths)) {
      try {
        await stat(path);
      } catch {
        throw new Error(
          `manifest pult.themes theme "${theme.id}" codeTheme.${side} points at a missing file`,
        );
      }
    }
  }
  if (
    (packageName.split("/").at(-1) ?? packageName).startsWith(
      LEGACY_PLUGIN_PACKAGE_PREFIX,
    )
  ) {
    reportLegacyNameUsed(LEGACY_PLUGIN_PACKAGE_PREFIX);
  }
  return {
    id: derivePluginId(packageName),
    packageName,
    version,
    name: pult.name,
    description: pult.description,
    branding: {
      ...(pult.branding.icon === undefined ? {} : { icon: pult.branding.icon }),
      ...(brandingCompactIconPath === undefined
        ? {}
        : { compactIconPath: brandingCompactIconPath }),
      ...(brandingLogo === undefined ? {} : { logo: brandingLogo }),
      icons: brandingIcons,
    },
    pultEngineRange: engines?.pult,
    pultPluginSdkRange: engines?.bbPluginSdk,
    providerCatalog: (pult.experimental_providers ?? []).map(
      ({ id, displayName }) => ({ id, displayName }),
    ),
    serverEntry,
    appEntry: pult.app
      ? resolveManifestPath(rootDir, pult.app, "pult.app")
      : undefined,
    hostEntry,
    themes,
    skillsRootPaths,
    skillNames: await readSkillNames(skillsRootPaths),
    rootDir,
  };
}
