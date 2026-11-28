import { describe, expect, it } from "vitest";
import { LEGACY_LOCAL_STORAGE_PREFIXES } from "@pult/config/legacy-names";
import { injectLegacyStoragePrefixes } from "../vite-legacy-storage-prefixes";

describe("injectLegacyStoragePrefixes", () => {
  it("подставляет устаревшие префиксы вместо плейсхолдера", () => {
    const html = "<script>var p = __LEGACY_LOCAL_STORAGE_PREFIXES__;</script>";

    const result = injectLegacyStoragePrefixes(html);

    expect(result).toBe(
      `<script>var p = ${JSON.stringify(LEGACY_LOCAL_STORAGE_PREFIXES)};</script>`,
    );
    expect(result).not.toContain("__LEGACY_LOCAL_STORAGE_PREFIXES__");
  });

  it("заменяет все вхождения плейсхолдера", () => {
    const html =
      "__LEGACY_LOCAL_STORAGE_PREFIXES__ __LEGACY_LOCAL_STORAGE_PREFIXES__";

    expect(injectLegacyStoragePrefixes(html)).not.toContain("__LEGACY");
  });
});
