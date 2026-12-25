import type { BrowserWindow } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDesktopWindowClose } from "../src/desktop-window-close.js";
import { CLOSE_WINDOW_REQUEST_TIMEOUT_MS } from "../src/desktop-window-command-ipc.js";

const mocks = vi.hoisted(() => ({ showMessageBox: vi.fn() }));
vi.mock("electron", () => ({
  app: { getLocale: () => "ru-RU" },
  dialog: { showMessageBox: mocks.showMessageBox },
}));

function createWindow(id = 1) {
  const state = { destroyed: false };
  const close = vi.fn(() => {
    state.destroyed = true;
  });
  const browserWindow = {
    close,
    isDestroyed: () => state.destroyed,
    webContents: { id },
  } as unknown as BrowserWindow;
  return { browserWindow, close, state };
}

function answerLater() {
  let answer: (response: number) => void = () => {};
  mocks.showMessageBox.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = (response) => resolve({ response, checkboxChecked: false });
      }),
  );
  return async (response: number) => {
    answer(response);
    await vi.advanceTimersByTimeAsync(0);
  };
}

const unhandled = { handled: false, language: "ru" };

describe("закрытие окна по Cmd+W", () => {
  const requestRenderer = vi.fn();
  let windowClose: ReturnType<typeof createDesktopWindowClose>;

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.showMessageBox.mockReset();
    requestRenderer.mockReset();
    windowClose = createDesktopWindowClose({ requestRenderer });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("не закрывает окно, пока пользователь не ответил на предупреждение", async () => {
    const answer = answerLater();
    const { browserWindow, close } = createWindow();

    windowClose.request(browserWindow);
    expect(requestRenderer).toHaveBeenCalledWith(browserWindow);
    windowClose.respond(browserWindow, unhandled);
    await vi.advanceTimersByTimeAsync(CLOSE_WINDOW_REQUEST_TIMEOUT_MS * 2);

    expect(mocks.showMessageBox).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    await answer(0);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("оставляет окно открытым после отмены и спрашивает снова при новом Cmd+W", async () => {
    const { browserWindow, close } = createWindow();
    const cancel = answerLater();
    windowClose.request(browserWindow);
    windowClose.respond(browserWindow, unhandled);
    await cancel(1);
    expect(close).not.toHaveBeenCalled();

    const confirm = answerLater();
    windowClose.request(browserWindow);
    windowClose.respond(browserWindow, unhandled);
    expect(mocks.showMessageBox).toHaveBeenCalledTimes(2);
    await confirm(0);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("не предупреждает, если Cmd+W закрыл вкладку или панель", async () => {
    const { browserWindow, close } = createWindow();

    windowClose.request(browserWindow);
    windowClose.respond(browserWindow, { handled: true, language: "ru" });
    await vi.advanceTimersByTimeAsync(CLOSE_WINDOW_REQUEST_TIMEOUT_MS * 2);

    expect(mocks.showMessageBox).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it("не реагирует на повторный Cmd+W, пока предупреждение открыто", async () => {
    const answer = answerLater();
    const { browserWindow, close } = createWindow();
    windowClose.request(browserWindow);
    windowClose.respond(browserWindow, unhandled);

    windowClose.request(browserWindow);
    await vi.advanceTimersByTimeAsync(CLOSE_WINDOW_REQUEST_TIMEOUT_MS * 2);

    expect(requestRenderer).toHaveBeenCalledTimes(1);
    expect(mocks.showMessageBox).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    await answer(1);
  });

  it("предупреждает на языке системы, если страница зависла, и не слушает её поздний ответ", async () => {
    const answer = answerLater();
    const { browserWindow, close } = createWindow();

    windowClose.request(browserWindow);
    await vi.advanceTimersByTimeAsync(CLOSE_WINDOW_REQUEST_TIMEOUT_MS);
    expect(mocks.showMessageBox.mock.lastCall?.[1]).toMatchObject({
      message: "Закрыть окно Pult?",
    });

    await answer(1);
    windowClose.respond(browserWindow, unhandled);
    expect(mocks.showMessageBox).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it("не трогает окно, которое закрылось само, пока предупреждение было открыто", async () => {
    const answer = answerLater();
    const { browserWindow, close, state } = createWindow();
    windowClose.request(browserWindow);
    windowClose.respond(browserWindow, unhandled);

    state.destroyed = true;
    await answer(0);

    expect(close).not.toHaveBeenCalled();
  });

  it.each([
    {
      language: "ru",
      message: "Закрыть окно Pult?",
      detail: "Pult останется в Dock, а агенты продолжат работу.",
      buttons: ["Закрыть окно", "Отмена"],
    },
    {
      language: "en",
      message: "Close the Pult window?",
      detail: "Pult will stay in the Dock, and agents will keep working.",
      buttons: ["Close Window", "Cancel"],
    },
  ])(
    "показывает предупреждение на языке интерфейса: $language",
    async ({ language, message, detail, buttons }) => {
      const answer = answerLater();
      const { browserWindow } = createWindow();

      windowClose.request(browserWindow);
      windowClose.respond(browserWindow, { handled: false, language });

      expect(mocks.showMessageBox).toHaveBeenCalledWith(
        browserWindow,
        expect.objectContaining({
          message,
          detail,
          buttons,
          defaultId: 0,
          cancelId: 1,
        }),
      );
      await answer(1);
    },
  );
});
