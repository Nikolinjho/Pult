import { describe, expect, it } from "vitest";
import { resolvePultDesktopPlatform } from "../src/desktop-platform.js";

describe("resolvePultDesktopPlatform", () => {
  it("names each supported desktop platform", () => {
    expect(resolvePultDesktopPlatform("darwin")).toBe("macos");
    expect(resolvePultDesktopPlatform("linux")).toBe("linux");
    expect(resolvePultDesktopPlatform("win32")).toBe("windows");
  });
});
