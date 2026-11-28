import { normalize } from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveDesktopBridgePath,
  resolveDesktopIconPath,
  type DesktopPathContext,
} from "../src/app-paths.js";

describe("desktop app paths", () => {
  it("resolves the packaged pult-app bridge beside the active asar", () => {
    const paths: DesktopPathContext = {
      appPath: "/Applications/pult.app/Contents/Resources/app.asar",
      isPackaged: true,
      resourcesPath: "/Applications/pult.app/Contents/Resources",
    };

    expect(resolveDesktopBridgePath({ paths })).toBe(
      normalize(
        "/Applications/pult.app/Contents/Resources/app.asar.unpacked/dist/pult-app-bridge.mjs",
      ),
    );
  });

  it("resolves the universal packaged pult-app bridge beside the selected arch asar", () => {
    const paths: DesktopPathContext = {
      appPath: "/Applications/pult.app/Contents/Resources/app-arm64.asar",
      isPackaged: true,
      resourcesPath: "/Applications/pult.app/Contents/Resources",
    };

    expect(resolveDesktopBridgePath({ paths })).toBe(
      normalize(
        "/Applications/pult.app/Contents/Resources/app-arm64.asar.unpacked/dist/pult-app-bridge.mjs",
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
