import type { Plugin } from "vite";
import { LEGACY_LOCAL_STORAGE_PREFIXES } from "@pult/config/legacy-names";

const PLACEHOLDER = "__LEGACY_LOCAL_STORAGE_PREFIXES__";

export function injectLegacyStoragePrefixes(html: string): string {
  return html.replaceAll(
    PLACEHOLDER,
    JSON.stringify(LEGACY_LOCAL_STORAGE_PREFIXES),
  );
}

export function legacyStoragePrefixes(): Plugin {
  return {
    name: "pult:legacy-storage-prefixes",
    transformIndexHtml: {
      order: "pre",
      handler: injectLegacyStoragePrefixes,
    },
  };
}
