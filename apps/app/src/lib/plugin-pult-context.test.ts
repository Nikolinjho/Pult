import { describe, expect, it } from "vitest";
import { settingsSectionForPathname } from "./plugin-pult-context";

describe("раздел настроек в PultContext", () => {
  it.each([
    ["/settings", "general"],
    ["/settings/", "general"],
    ["/settings/remote-access", "remote-access"],
    ["/settings/plugins/acme", "plugins"],
    ["/settings/projects/proj_1", "projects"],
  ])("распознаёт %s как %s", (pathname, section) => {
    expect(settingsSectionForPathname(pathname)).toBe(section);
  });

  it.each(["/", "/plugins/acme/board", "/settingsx", "/projects/p/settings"])(
    "возвращает null вне настроек: %s",
    (pathname) => {
      expect(settingsSectionForPathname(pathname)).toBeNull();
    },
  );
});
