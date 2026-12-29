import { describe, expect, it, vi } from "vitest";
import type { BaseWindow, MenuItemConstructorOptions } from "electron";

vi.mock("electron", () => ({
  app: { name: "Pult" },
  Menu: { sendActionToFirstResponder: vi.fn() },
}));

import { Menu } from "electron";

import {
  buildApplicationMenuTemplate,
  type InstallApplicationMenuArgs,
} from "../src/menu.js";
import { DEFAULT_APPLICATION_MENU_ACCELERATORS } from "../src/desktop-menu-shortcuts.js";
function menuArgs(
  reloadWindow: InstallApplicationMenuArgs["reloadWindow"],
  overrides: Partial<InstallApplicationMenuArgs> = {},
): InstallApplicationMenuArgs {
  return {
    accelerators: {
      closeWindowOrSideTab: undefined,
      createNewWindow: undefined,
      forceReloadWindow: undefined,
      openNewTab: undefined,
      openNewThread: undefined,
      openSettings: undefined,
      reloadWindow: undefined,
      reopenClosedTab: undefined,
    },
    closeWindowOrSideTab: () => {},
    createNewWindow: () => {},
    isMac: true,
    openAbout: () => {},
    openNewTab: () => {},
    openNewThread: () => {},
    openLocalLogs: () => {},
    openSettings: () => {},
    reopenClosedTab: () => {},
    requestQuit: () => {},
    reloadWindow,
    zoomFocusedPage: () => {},
    ...overrides,
  };
}

describe("application menu", () => {
  it.each([true, false])(
    "opens local logs independently of runtime ownership (isMac=%s)",
    (isMac) => {
      const openLocalLogs = vi.fn();
      const template = buildApplicationMenuTemplate(
        menuArgs(() => {}, { isMac, openLocalLogs }),
      );
      const view = template.find((item) => item.label === "View")
        ?.submenu as MenuItemConstructorOptions[];
      const logs = view.find((item) => item.label === "Local Logs");
      expect(logs).toBeDefined();
      expect(logs?.enabled).not.toBe(false);
      if (logs?.click) logs.click({} as never, undefined, {} as never);
      expect(openLocalLogs).toHaveBeenCalledOnce();
    },
  );

  it("спрашивает подтверждение по Cmd+Q вместо немедленного выхода", () => {
    const requestQuit = vi.fn();
    const template = buildApplicationMenuTemplate(
      menuArgs(() => {}, { requestQuit }),
    );
    const appMenu = template[0]?.submenu as MenuItemConstructorOptions[];
    const quit = appMenu.find((item) => item.accelerator === "Command+Q");

    expect(quit?.label).toBe("Quit Pult");
    expect(appMenu.some((item) => item.role === "quit")).toBe(false);
    quit?.click?.({} as never, undefined, {} as never);
    expect(requestQuit).toHaveBeenCalledOnce();
  });

  it("reopens the last closed tab from the File menu", () => {
    const reopenClosedTab = vi.fn();
    const template = buildApplicationMenuTemplate(
      menuArgs(() => {}, {
        accelerators: {
          closeWindowOrSideTab: undefined,
          createNewWindow: undefined,
          forceReloadWindow: undefined,
          openNewTab: undefined,
          openNewThread: undefined,
          openSettings: undefined,
          reloadWindow: undefined,
          reopenClosedTab: "CommandOrControl+Shift+T",
        },
        reopenClosedTab,
      }),
    );
    const fileMenu = template.find((item) => item.label === "File");
    const submenu = fileMenu?.submenu as MenuItemConstructorOptions[];
    const reopen = submenu.find((item) => item.label === "Reopen Closed Tab");

    expect(reopen?.accelerator).toBe("CommandOrControl+Shift+T");
    reopen?.click?.({} as never, {} as BaseWindow, {} as never);
    expect(reopenClosedTab).toHaveBeenCalledTimes(1);
  });

  it("closes a native panel when Electron omits its window", () => {
    vi.mocked(Menu.sendActionToFirstResponder).mockClear();
    const closeWindowOrSideTab = vi.fn();
    const template = buildApplicationMenuTemplate(
      menuArgs(() => {}, { closeWindowOrSideTab }),
    );
    const fileMenu = template.find((item) => item.label === "File");
    const submenu = fileMenu?.submenu as MenuItemConstructorOptions[];
    const closeWindow = submenu.find((item) => item.label === "Close Window");

    closeWindow?.click?.({} as never, null as never, {} as never);

    expect(Menu.sendActionToFirstResponder).toHaveBeenCalledWith(
      "performClose:",
    );
    expect(closeWindowOrSideTab).not.toHaveBeenCalled();
  });

  it("forwards an undefined window for detached DevTools", () => {
    vi.mocked(Menu.sendActionToFirstResponder).mockClear();
    const closeWindowOrSideTab = vi.fn();
    const template = buildApplicationMenuTemplate(
      menuArgs(() => {}, { closeWindowOrSideTab }),
    );
    const fileMenu = template.find((item) => item.label === "File");
    const submenu = fileMenu?.submenu as MenuItemConstructorOptions[];
    const closeWindow = submenu.find((item) => item.label === "Close Window");

    closeWindow?.click?.({} as never, undefined, {} as never);

    expect(closeWindowOrSideTab).toHaveBeenCalledWith(undefined);
    expect(Menu.sendActionToFirstResponder).not.toHaveBeenCalled();
  });

  it("routes zoom shortcuts to the focused page's clamped zoom", () => {
    const zoomFocusedPage = vi.fn();
    const template = buildApplicationMenuTemplate(
      menuArgs(vi.fn(), { zoomFocusedPage }),
    );
    const viewMenu = template.find((item) => item.label === "View");
    const submenu = viewMenu?.submenu as MenuItemConstructorOptions[];

    for (const [label, accelerator] of [
      ["Actual Size", "CommandOrControl+0"],
      ["Zoom In", "CommandOrControl+Plus"],
      ["Zoom Out", "CommandOrControl+-"],
    ]) {
      const item = submenu.find((entry) => entry.label === label);
      expect(item?.accelerator).toBe(accelerator);
      item?.click?.({} as never, undefined, {} as never);
    }
    expect(zoomFocusedPage.mock.calls).toEqual([["reset"], ["in"], ["out"]]);
  });

  it("shows the bound reload shortcuts without globally stealing browser commands", () => {
    const reloadWindow = vi.fn();
    const template = buildApplicationMenuTemplate(
      menuArgs(reloadWindow, {
        accelerators: {
          ...DEFAULT_APPLICATION_MENU_ACCELERATORS,
          forceReloadWindow: "F5",
          reloadWindow: "Alt+CommandOrControl+L",
        },
      }),
    );
    const viewMenu = template.find((item) => item.label === "View");
    const submenu = viewMenu?.submenu as MenuItemConstructorOptions[];
    const reload = submenu.find((item) => item.label === "Reload");
    const forceReload = submenu.find((item) => item.label === "Force Reload");
    const focusedWindow = {} as BaseWindow;

    expect(reload?.accelerator).toBe("Alt+CommandOrControl+L");
    expect(reload?.registerAccelerator).toBe(false);
    expect(forceReload?.accelerator).toBe("F5");
    expect(forceReload?.registerAccelerator).toBe(false);
    reload?.click?.({} as never, focusedWindow, {} as never);
    forceReload?.click?.({} as never, focusedWindow, {} as never);
    expect(reloadWindow).toHaveBeenNthCalledWith(1, focusedWindow, false);
    expect(reloadWindow).toHaveBeenNthCalledWith(2, focusedWindow, true);
  });

  it("показывает настройки и логи без пунктов облака и выбора сервера", () => {
    const template = buildApplicationMenuTemplate(menuArgs(vi.fn()));
    const application = template[0]?.submenu as MenuItemConstructorOptions[];
    const window = template.find((item) => item.label === "Window")
      ?.submenu as MenuItemConstructorOptions[];
    expect(application.map((item) => item.label)).toContain("Settings…");
    expect(application.map((item) => item.label)).not.toContain(
      "Desktop Settings",
    );
    expect(window.map((item) => item.label)).not.toContain("Server");
  });

  it("builds a native Linux menu with the Linux DevTools accelerator", () => {
    vi.mocked(Menu.sendActionToFirstResponder).mockClear();
    const template = buildApplicationMenuTemplate(
      menuArgs(() => {}, { isMac: false }),
    );
    const appMenu = template[0]?.submenu as MenuItemConstructorOptions[];
    const windowMenu = template.find((item) => item.label === "Window");
    const windowSubmenu = windowMenu?.submenu as MenuItemConstructorOptions[];
    const viewMenu = template.find((item) => item.label === "View");
    const viewSubmenu = viewMenu?.submenu as MenuItemConstructorOptions[];
    const fileMenu = template.find((item) => item.label === "File");
    const fileSubmenu = fileMenu?.submenu as MenuItemConstructorOptions[];
    const closeWindow = fileSubmenu.find(
      (item) => item.label === "Close Window",
    );

    expect(appMenu.map((item) => item.role).filter(Boolean)).toEqual(["quit"]);
    expect(windowSubmenu.map((item) => item.role).filter(Boolean)).toEqual([
      "minimize",
    ]);
    expect(windowSubmenu.some((item) => item.label === "Server")).toBe(false);
    expect(
      viewSubmenu.find((item) => item.label === "Toggle Developer Tools")
        ?.accelerator,
    ).toBe("Control+Shift+I");

    closeWindow?.click?.({} as never, null as never, {} as never);
    expect(Menu.sendActionToFirstResponder).not.toHaveBeenCalled();
  });
});
