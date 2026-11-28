import { describe, expect, it } from "vitest";

import { CORE_PLUGIN_DIRECTORIES, derivePluginId } from "../src/plugin-id.js";

describe("derivePluginId", () => {
  it.each([
    ["pult-plugin-hello", "hello"],
    ["@acme/pult-plugin-hello", "hello"],
    ["pult-plugin-npm-tools", "npm-tools"],
    ["pult-plugin-toolchain-0.28.1", "toolchain-0-28-1"],
    ["pult-plugin-my-cache", "my-cache"],
  ])("derives %s as %s", (packageName, expectedId) => {
    expect(derivePluginId(packageName)).toBe(expectedId);
  });

  it.each(Object.values(CORE_PLUGIN_DIRECTORIES))(
    "refuses package names that derive core's plugins/%s folder",
    (folder) => {
      for (const packageName of [
        `pult-plugin-${folder}`,
        `@acme/pult-plugin-${folder}`,
        folder.toUpperCase(),
      ]) {
        expect(() => derivePluginId(packageName)).toThrowError(
          `gives plugin id "${folder}", which Pult reserves for its own folders under plugins/`,
        );
      }
    },
  );
});
