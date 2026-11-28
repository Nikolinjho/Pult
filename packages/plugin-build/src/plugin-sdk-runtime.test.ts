import { afterEach, describe, expect, it } from "vitest";
import {
  LEGACY_SDK_SPECIFIERS,
  setLegacyNameUsageListener,
} from "@pult/config/legacy-names";
import {
  isPluginSdkImportProvided,
  toCurrentPluginSdkSpecifier,
} from "./plugin-sdk-runtime.js";

afterEach(() => {
  setLegacyNameUsageListener(null);
});

describe("легаси-спецификаторы SDK", () => {
  it("переводит легаси-спецификатор и отмечает его использование", () => {
    const seen: string[] = [];
    setLegacyNameUsageListener((name) => seen.push(name));
    const [legacy] = LEGACY_SDK_SPECIFIERS;

    expect(toCurrentPluginSdkSpecifier(`${legacy}/app`)).toBe(
      "@pult/plugin-sdk/app",
    );
    expect(toCurrentPluginSdkSpecifier("@pult/plugin-sdk")).toBe(
      "@pult/plugin-sdk",
    );
    expect(seen).toContain(legacy);
    expect(seen).not.toContain("@pult/plugin-sdk");
  });

  it("хост-вход получает заглушку и по легаси-спецификатору /host", () => {
    for (const legacy of LEGACY_SDK_SPECIFIERS) {
      expect(
        isPluginSdkImportProvided("host", `${legacy}/host`, [
          "experimental_defineHostEntry",
        ]),
      ).toBe(true);
    }
  });
});
