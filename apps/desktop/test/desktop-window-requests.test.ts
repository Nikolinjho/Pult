import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { registerDesktopWindowRequests } from "../src/desktop-window-requests.js";

function startApplication() {
  const appEvents = new EventEmitter();
  const windows: string[] = [];
  const focused: string[] = [];
  const requests = registerDesktopWindowRequests({
    appEvents,
    createWindow() {
      windows.push(`extra-${windows.length}`);
    },
    focusFirstWindow() {
      const first = windows[0];
      if (first === undefined) return false;
      focused.push(first);
      return true;
    },
    hasOpenWindows: () => windows.length > 0,
  });
  return { appEvents, windows, focused, requests };
}

describe("запросы окон во время запуска", () => {
  it("не создаёт окон, пока восстанавливаются сессии, и не добавляет лишнее после", () => {
    const { appEvents, windows, focused, requests } = startApplication();

    appEvents.emit("activate");
    appEvents.emit("second-instance");
    appEvents.emit("activate");
    expect(windows).toEqual([]);

    windows.push("restored");
    requests.release();

    expect(windows).toEqual(["restored"]);
    expect(focused).toEqual(["restored"]);
  });

  it("выполняет отложенную команду нового окна один раз после восстановления", () => {
    const { windows, requests } = startApplication();

    requests.openNewWindow();
    expect(windows).toEqual([]);

    windows.push("restored");
    requests.release();
    requests.release();

    expect(windows).toEqual(["restored", "extra-1"]);
  });

  it("открывает окно по отложенному запросу, если восстановить окна не удалось", () => {
    const { appEvents, windows, requests } = startApplication();

    appEvents.emit("activate");
    appEvents.emit("second-instance");
    requests.release();

    expect(windows).toEqual(["extra-0"]);
  });

  it.each(["activate", "second-instance"])(
    "после запуска %s сразу создаёт окно, только если окон нет",
    (event) => {
      const { appEvents, windows, requests } = startApplication();
      requests.release();

      appEvents.emit(event);
      expect(windows).toEqual(["extra-0"]);
      appEvents.emit(event);
      expect(windows).toEqual(["extra-0"]);
    },
  );

  it("после запуска команда нового окна всегда добавляет окно", () => {
    const { windows, requests } = startApplication();
    requests.release();

    requests.openNewWindow();
    requests.openNewWindow();

    expect(windows).toEqual(["extra-0", "extra-1"]);
  });
});
