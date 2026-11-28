import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEGACY_APP_PACKAGE_NAME } from "@pult/config/legacy-names";
import { npmPrefixPultAppRoots } from "./package-layout.js";

describe("npmPrefixPultAppRoots", () => {
  it("ищет пакет приложения под текущим и легаси-именем", () => {
    expect(npmPrefixPultAppRoots("/opt/npm")).toEqual([
      path.join("/opt/npm", "lib", "node_modules", "pult-app"),
      path.join("/opt/npm", "lib", "node_modules", LEGACY_APP_PACKAGE_NAME),
    ]);
  });
});
