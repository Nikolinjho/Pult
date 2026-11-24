import { normalize } from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveDesktopBridgePath,
  resolveDesktopIconPath,
  type DesktopPathContext,
} from "../src/app-paths.js";

describe("desktop app paths", () => {
  it("resolves the packaged bb-app bridge beside the active asar", () => {
    const paths: DesktopPathContext = {
      appPath: "/Applications/bb.app/Contents/Resources/app.asar",
      isPackaged: true,
      resourcesPath: "/Applications/bb.app/Contents/Resources",
    };

    expect(resolveDesktopBridgePath({ paths })).toBe(
      normalize(
        "/Applications/bb.app/Contents/Resources/app.asar.unpacked/dist/bb-app-bridge.mjs",
      ),
    );
  });

  it("resolves the universal packaged bb-app bridge beside the selected arch asar", () => {
    const paths: DesktopPathContext = {
      appPath: "/Applications/bb.app/Contents/Resources/app-arm64.asar",
      isPackaged: true,
      resourcesPath: "/Applications/bb.app/Contents/Resources",
    };

    expect(resolveDesktopBridgePath({ paths })).toBe(
      normalize(
        "/Applications/bb.app/Contents/Resources/app-arm64.asar.unpacked/dist/bb-app-bridge.mjs",
      ),
    );
  });

  it("использует иконку Pult в установленном и локальном приложении", () => {
    const packaged: DesktopPathContext = {
      appPath: "/Applications/Pult.app/Contents/Resources/app.asar",
      isPackaged: true,
      resourcesPath: "/Applications/Pult.app/Contents/Resources",
    };
    expect(resolveDesktopIconPath(packaged)).toBe(
      normalize(
        "/Applications/Pult.app/Contents/Resources/app.asar/assets/pult-icon.png",
      ),
    );
    expect(
      resolveDesktopIconPath({
        ...packaged,
        appPath: "/pult/desktop",
        isPackaged: false,
      }),
    ).toBe(normalize("/pult/desktop/assets/pult-icon.png"));
  });
});
