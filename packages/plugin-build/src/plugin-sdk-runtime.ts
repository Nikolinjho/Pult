import {
  LEGACY_SDK_SPECIFIERS,
  reportLegacyNameUsed,
} from "@pult/config/legacy-names";
import { PLUGIN_SDK_PACKAGE_NAME } from "./plugin-sdk-install.js";
import { RUNTIME_SLOT_BY_SPECIFIER } from "./runtime-shims.mjs";

export type PluginEntryKind = "server" | "host" | "app";

export const PLUGIN_SDK_ROOT_SPECIFIERS: readonly string[] = [
  ...new Set([PLUGIN_SDK_PACKAGE_NAME, ...LEGACY_SDK_SPECIFIERS]),
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PLUGIN_SDK_ROOT_ALTERNATION =
  PLUGIN_SDK_ROOT_SPECIFIERS.map(escapeRegex).join("|");

export const PLUGIN_SDK_ROOT_FILTER = new RegExp(
  `^(?:${PLUGIN_SDK_ROOT_ALTERNATION})$`,
);

export const PLUGIN_SDK_SUBPATH_FILTER = new RegExp(
  `^(?:${PLUGIN_SDK_ROOT_ALTERNATION})/`,
);

export const PLUGIN_SDK_INSTALL_PATH_PATTERN = new RegExp(
  `[\\\\/](?:${PLUGIN_SDK_ROOT_SPECIFIERS.map((specifier) =>
    specifier.split("/").map(escapeRegex).join("[\\\\/]"),
  ).join("|")})[\\\\/]`,
);

export function toCurrentPluginSdkSpecifier(specifier: string): string | null {
  for (const root of PLUGIN_SDK_ROOT_SPECIFIERS) {
    if (specifier === root || specifier.startsWith(`${root}/`)) {
      if (root !== PLUGIN_SDK_PACKAGE_NAME) reportLegacyNameUsed(root);
      return `${PLUGIN_SDK_PACKAGE_NAME}${specifier.slice(root.length)}`;
    }
  }
  return null;
}

export const PLUGIN_SDK_HOST_FALLBACK_SPECIFIER = "@pult/plugin-sdk/host";

export const PLUGIN_SDK_HOST_FALLBACK_FILTER = new RegExp(
  `^(?:${PLUGIN_SDK_ROOT_ALTERNATION})/host$`,
);

const PLUGIN_SDK_HOST_FALLBACK_EXPORTS: ReadonlySet<string> = new Set([
  "experimental_defineHostEntry",
]);

export function isPluginSdkImportProvided(
  entry: PluginEntryKind,
  specifier: string,
  names: readonly string[],
): boolean {
  switch (entry) {
    case "server":
      return PLUGIN_SDK_ROOT_FILTER.test(specifier);
    case "host": {
      const current = toCurrentPluginSdkSpecifier(specifier);
      return (
        current === PLUGIN_SDK_PACKAGE_NAME ||
        (current === PLUGIN_SDK_HOST_FALLBACK_SPECIFIER &&
          names.every((name) => PLUGIN_SDK_HOST_FALLBACK_EXPORTS.has(name)))
      );
    }
    case "app":
      return Object.hasOwn(RUNTIME_SLOT_BY_SPECIFIER, specifier);
  }
}
