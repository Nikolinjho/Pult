import { describe, expect, it } from "vitest";
import {
  appSettingsSchema,
  appSettingsUpdateSchema,
  defaultAppSettings,
  managedBranchPrefixSchema,
  MANAGED_BRANCH_PREFIX_MAX_LENGTH,
} from "../src/app-settings.js";

describe("движок терминала", () => {
  it("по умолчанию использует xterm и принимает только известные движки", () => {
    expect(defaultAppSettings.terminalRenderer).toBe("xterm");
    for (const renderer of ["xterm", "ghostty", "unknown", null]) {
      const settings = { ...defaultAppSettings, terminalRenderer: renderer };
      const valid = renderer === "xterm" || renderer === "ghostty";
      expect(appSettingsSchema.safeParse(settings).success).toBe(valid);
      expect(appSettingsUpdateSchema.safeParse(settings).success).toBe(valid);
    }
  });
});

describe("managedBranchPrefixSchema", () => {
  it("accepts prefixes that start a valid branch name", () => {
    for (const prefix of ["pult/", "", "sawyer/wt-", "team/pult/", "wip_"]) {
      expect(managedBranchPrefixSchema.safeParse(prefix).success).toBe(true);
    }
  });

  it("rejects prefixes that cannot start a valid branch name", () => {
    for (const prefix of [
      " pult/",
      "pult //",
      "-pult/",
      "/pult/",
      "pult//",
      "pult../",
      "pult:",
      "pult~",
      "pult\\",
      "pult@{",
      ".pult/",
      "a".repeat(MANAGED_BRANCH_PREFIX_MAX_LENGTH + 1),
    ]) {
      expect(managedBranchPrefixSchema.safeParse(prefix).success).toBe(false);
    }
  });

  it("defaults to the Pult namespace", () => {
    expect(defaultAppSettings.managedBranchPrefix).toBe("pult/");
    expect(appSettingsSchema.parse(defaultAppSettings)).toEqual(
      defaultAppSettings,
    );
  });
});
