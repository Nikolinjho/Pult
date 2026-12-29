import type { BrowserWindow } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDesktopQuitConfirmation,
  QUIT_CONFIRMATION_TIMEOUT_MS,
  QUIT_DETAILS_TIMEOUT_MS,
  type QuitRuntime,
} from "../src/desktop-quit-confirmation.js";

const mocks = vi.hoisted(() => ({ showMessageBox: vi.fn() }));
vi.mock("electron", () => ({
  app: { getLocale: () => "ru-RU" },
  dialog: { showMessageBox: mocks.showMessageBox },
}));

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

const parentWindow = { id: 1 } as unknown as BrowserWindow;

describe("выход по Cmd+Q", () => {
  const quit = vi.fn();

  function createConfirmation({
    language = "ru",
    runtime = "owned",
    threads = 0,
    window = parentWindow,
  }: {
    language?: "en" | "ru" | Promise<never>;
    runtime?: QuitRuntime;
    threads?: number | Promise<never>;
    window?: BrowserWindow | null | Promise<never>;
  } = {}) {
    return createDesktopQuitConfirmation({
      countRunningThreads: async () => threads,
      openParentWindow: async () => window,
      getRuntime: () => runtime,
      quit,
      readLanguage: async () => language,
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.showMessageBox.mockReset();
    quit.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("выходит только после подтверждения", async () => {
    const answer = answerLater();
    createConfirmation().request();
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.showMessageBox).toHaveBeenCalledWith(
      parentWindow,
      expect.objectContaining({ defaultId: 0, cancelId: 1 }),
    );
    expect(quit).not.toHaveBeenCalled();
    await answer(0);
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it("не выходит после отмены и спрашивает снова при новом Cmd+Q", async () => {
    const confirmation = createConfirmation();
    const cancel = answerLater();
    confirmation.request();
    await vi.advanceTimersByTimeAsync(0);
    await cancel(1);
    expect(quit).not.toHaveBeenCalled();

    const confirm = answerLater();
    confirmation.request();
    await vi.advanceTimersByTimeAsync(0);
    await confirm(0);
    expect(mocks.showMessageBox).toHaveBeenCalledTimes(2);
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it("не открывает второе предупреждение при повторном Cmd+Q", async () => {
    const answer = answerLater();
    const confirmation = createConfirmation();
    confirmation.request();
    confirmation.request();
    await vi.advanceTimersByTimeAsync(0);
    confirmation.request();
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.showMessageBox).toHaveBeenCalledTimes(1);
    await answer(1);
  });

  it.each([
    { name: "завис", failure: () => new Promise<never>(() => {}) },
    {
      name: "вернул ошибку",
      failure: () => Promise.reject<never>(new Error("offline")),
    },
  ])("спрашивает на языке системы, если сервер $name", async ({ failure }) => {
    const answer = answerLater();
    createConfirmation({
      language: failure(),
      threads: failure(),
    }).request();
    await vi.advanceTimersByTimeAsync(QUIT_DETAILS_TIMEOUT_MS);

    expect(mocks.showMessageBox.mock.lastCall?.[1]).toMatchObject({
      message: "Выйти из Pult?",
      detail: "Если агенты работают, они остановятся.",
    });
    await answer(1);
  });

  it.each([
    { name: "окна нет", openWindow: () => null },
    {
      name: "окно не открылось",
      openWindow: () => Promise.reject<never>(new Error("no window")),
    },
  ])(
    "показывает предупреждение отдельно, если $name",
    async ({ openWindow }) => {
      const answer = answerLater();
      createConfirmation({ window: openWindow() }).request();
      await vi.advanceTimersByTimeAsync(0);

      expect(mocks.showMessageBox.mock.lastCall).toEqual([
        expect.objectContaining({ message: "Выйти из Pult?" }),
      ]);
      await answer(1);
    },
  );

  it("отменяет забытый вопрос, чтобы он не мешал обновлению и выключению Mac", async () => {
    const answer = answerLater();
    createConfirmation().request();
    await vi.advanceTimersByTimeAsync(0);
    const { signal } = mocks.showMessageBox.mock.lastCall?.[1] as {
      signal: AbortSignal;
    };

    await vi.advanceTimersByTimeAsync(QUIT_CONFIRMATION_TIMEOUT_MS - 1);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    await answer(1);
    expect(quit).not.toHaveBeenCalled();
  });

  it("убирает предупреждение, если Pult завершают другим способом", async () => {
    const answer = answerLater();
    const confirmation = createConfirmation();
    confirmation.request();
    await vi.advanceTimersByTimeAsync(0);
    const { signal } = mocks.showMessageBox.mock.lastCall?.[1] as {
      signal: AbortSignal;
    };
    expect(signal.aborted).toBe(false);

    confirmation.dispose();
    expect(signal.aborted).toBe(true);
    await answer(0);
    expect(quit).not.toHaveBeenCalled();

    confirmation.request();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.showMessageBox).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      language: "ru",
      runtime: "owned",
      threads: 0,
      detail: "Сейчас ни один тред не работает.",
    },
    {
      language: "ru",
      runtime: "owned",
      threads: 1,
      detail: "Сейчас работает 1 тред, он прервётся.",
    },
    {
      language: "ru",
      runtime: "owned",
      threads: 3,
      detail: "Сейчас работают 3 треда, они прервутся.",
    },
    {
      language: "ru",
      runtime: "owned",
      threads: 11,
      detail: "Сейчас работают 11 тредов, они прервутся.",
    },
    {
      language: "ru",
      runtime: "owned",
      threads: 21,
      detail: "Сейчас работает 21 тред, они прервутся.",
    },
    {
      language: "ru",
      runtime: "attached",
      threads: 3,
      detail: "Сервер Pult запущен отдельно, агенты продолжат работу.",
    },
    {
      language: "en",
      runtime: "owned",
      threads: 0,
      detail: "No threads are running.",
    },
    {
      language: "en",
      runtime: "owned",
      threads: 1,
      detail: "1 thread is running and will be interrupted.",
    },
    {
      language: "en",
      runtime: "owned",
      threads: 3,
      detail: "3 threads are running and will be interrupted.",
    },
    {
      language: "en",
      runtime: "attached",
      threads: 3,
      detail: "The Pult server runs separately, so agents will keep working.",
    },
  ] as const)(
    "объясняет последствия: $language, $runtime, тредов: $threads",
    async ({ language, runtime, threads, detail }) => {
      const answer = answerLater();
      createConfirmation({ language, runtime, threads }).request();
      await vi.advanceTimersByTimeAsync(0);

      expect(mocks.showMessageBox.mock.lastCall?.[1]).toMatchObject({
        message: language === "ru" ? "Выйти из Pult?" : "Quit Pult?",
        detail,
        buttons: language === "ru" ? ["Выйти", "Отмена"] : ["Quit", "Cancel"],
      });
      await answer(1);
    },
  );
});
