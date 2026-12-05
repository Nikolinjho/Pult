import { describe, expect, it } from "vitest";
import {
  isPluginSdkImportProvided,
  toCurrentPluginSdkSpecifier,
} from "./plugin-sdk-runtime.js";

describe("спецификаторы SDK", () => {
  it("принимает только пакет @pult/plugin-sdk и его подпути", () => {
    expect(toCurrentPluginSdkSpecifier("@pult/plugin-sdk/app")).toBe(
      "@pult/plugin-sdk/app",
    );
    expect(toCurrentPluginSdkSpecifier("@pult/plugin-sdk")).toBe(
      "@pult/plugin-sdk",
    );
    expect(toCurrentPluginSdkSpecifier("@acme/plugin-sdk/app")).toBeNull();
  });

  it("хост-вход получает заглушку по /host только для её экспортов", () => {
    expect(
      isPluginSdkImportProvided("host", "@pult/plugin-sdk/host", [
        "experimental_defineHostEntry",
      ]),
    ).toBe(true);
    expect(
      isPluginSdkImportProvided("host", "@pult/plugin-sdk/host", [
        "somethingElse",
      ]),
    ).toBe(false);
  });
});
