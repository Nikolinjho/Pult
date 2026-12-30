// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InterfaceLanguage } from "@pult/domain";
import type {
  RestoreThreadFilesResponse,
  ThreadFileStepsResponse,
} from "@pult/server-contract";
import { LanguageContext } from "@/lib/i18n";
import { PultHttpError, sdk } from "@/lib/sdk";
import { conversationRow } from "@/test/fixtures/thread-timeline-rows";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { ThreadRestoreFilesProvider } from "./ThreadRestoreFilesContext";
import { ThreadTimelineRows } from "./ThreadTimelineRows";

type TurnFiles = ThreadFileStepsResponse["turns"][number];

const THREAD_ID = "thr_garden";

let turns: TurnFiles[] = [];
const restoreFiles = vi.spyOn(sdk.threads, "experimental_restoreFiles");
const fileSteps = vi.spyOn(sdk.threads, "experimental_fileSteps");

function turnFiles(overrides: Partial<TurnFiles> = {}): TurnFiles {
  return {
    turnId: "turn_1",
    changedFiles: 2,
    state: "available",
    restoredFiles: 0,
    skipped: [],
    canUndo: false,
    ...overrides,
  };
}

function restored(overrides: Partial<TurnFiles> = {}): TurnFiles {
  return turnFiles({
    state: "restored",
    restoredFiles: 2,
    canUndo: true,
    ...overrides,
  });
}

function outcome(
  overrides: Partial<RestoreThreadFilesResponse> = {},
): RestoreThreadFilesResponse {
  return {
    restored: ["src/plants.ts", "src/pots.ts"],
    skipped: [],
    canUndo: true,
    ...overrides,
  };
}

function httpError(code: string): PultHttpError {
  return new PultHttpError({ body: null, code, message: code, status: 409 });
}

function timeline(options: {
  hasBackgroundWork?: boolean;
  isThreadRunning?: boolean;
  language?: InterfaceLanguage;
}) {
  return (
    <MemoryRouter>
      <LanguageContext.Provider value={options.language ?? "en"}>
        <ThreadRestoreFilesProvider
          hasBackgroundWork={options.hasBackgroundWork ?? false}
          isThreadRunning={options.isThreadRunning ?? false}
          threadId={THREAD_ID}
        >
          <ThreadTimelineRows
            threadId={THREAD_ID}
            threadRuntimeDisplayStatus="idle"
            timelineRows={[
              conversationRow({
                id: "request_1",
                role: "user",
                sourceSeqEnd: 1,
                sourceSeqStart: 1,
                text: "Add a pot",
                threadId: THREAD_ID,
                turnId: "turn_1",
              }),
              conversationRow({
                id: "reply_1",
                role: "assistant",
                sourceSeqEnd: 7,
                sourceSeqStart: 6,
                text: "Added a pot.",
                threadId: THREAD_ID,
                turnId: "turn_1",
              }),
              conversationRow({
                id: "reply_2",
                role: "assistant",
                sourceSeqEnd: 14,
                sourceSeqStart: 13,
                text: "Watered it.",
                threadId: THREAD_ID,
                turnId: "turn_2",
              }),
            ]}
          />
        </ThreadRestoreFilesProvider>
      </LanguageContext.Provider>
    </MemoryRouter>
  );
}

function renderTimeline(options: Parameters<typeof timeline>[0] = {}) {
  const { wrapper } = createQueryClientTestHarness();
  return render(timeline(options), { wrapper });
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });

beforeEach(() => {
  turns = [turnFiles()];
  fileSteps.mockImplementation(async () => ({ turns }));
});

afterEach(() => {
  cleanup();
  restoreFiles.mockReset();
  fileSteps.mockReset();
});

describe("строка возврата файлов под ответом агента", () => {
  it("показывает строку только у ходов, файлы которых можно вернуть", async () => {
    turns = [
      turnFiles(),
      turnFiles({ turnId: "turn_2", state: "covered", changedFiles: 3 }),
    ];
    const { container } = renderTimeline();
    expect(await screen.findByText("Files changed: 2")).toBeTruthy();
    expect(container.querySelectorAll("[data-restore-files]")).toHaveLength(1);
    const reply = screen.getByText("Added a pot.");
    const row = screen.getByText("Files changed: 2");
    expect(
      reply.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      row.compareDocumentPosition(screen.getByText("Watered it.")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("не показывает строку для хода без изменений и без снимка", async () => {
    turns = [
      turnFiles({ changedFiles: 0 }),
      turnFiles({ turnId: "turn_2", state: "unavailable" }),
    ];
    const { container } = renderTimeline();
    await waitFor(() => expect(fileSteps).toHaveBeenCalled());
    await act(async () => {});
    expect(container.querySelector("[data-restore-files]")).toBeNull();
  });

  it("возвращает файлы и отменяет возврат, фокус остаётся на кнопке", async () => {
    restoreFiles.mockImplementationOnce(async () => {
      turns = [restored()];
      return outcome();
    });
    renderTimeline();
    const restore = await button("Restore files");
    restore.focus();
    fireEvent.click(restore);
    expect(await screen.findByText("Files restored")).toBeTruthy();
    expect(restoreFiles.mock.calls[0]?.[0]).toMatchObject({
      mode: "apply",
      threadId: THREAD_ID,
      toSequence: 7,
    });
    const undo = await button("Undo");
    expect(document.activeElement).toBe(undo);

    restoreFiles.mockImplementationOnce(async () => {
      turns = [turnFiles()];
      return outcome({ canUndo: false });
    });
    fireEvent.click(undo);
    expect(await screen.findByText("Files changed: 2")).toBeTruthy();
    expect(restoreFiles.mock.calls[1]?.[0]).toMatchObject({ mode: "undo" });
  });

  it("останавливает возврат и показывает состояние файлов с сервера", async () => {
    restoreFiles.mockImplementationOnce(
      ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    renderTimeline();
    fireEvent.click(await button("Restore files"));
    expect(await screen.findByText("Restoring files…")).toBeTruthy();
    fireEvent.click(await button("Stop"));
    expect(await screen.findByText("Files changed: 2")).toBeTruthy();
    expect(screen.queryByText("Could not restore the files")).toBeNull();
  });

  it("второй клик двойного нажатия не останавливает возврат", async () => {
    restoreFiles.mockImplementationOnce(() => new Promise(() => {}));
    renderTimeline();
    fireEvent.click(await button("Restore files"), { detail: 1 });
    fireEvent.click(await button("Stop"), { detail: 2 });
    expect(restoreFiles.mock.calls[0]?.[0].signal?.aborted).toBe(false);
  });

  it("называет число пропущенных файлов, причину и пути", async () => {
    turns = [
      restored({
        restoredFiles: 1200,
        skipped: [
          { path: "src/plants.ts", reason: "contested" },
          { path: "src/pots.ts", reason: "contested" },
          { path: "assets/orchard.mov", reason: "too_large" },
        ],
      }),
    ];
    renderTimeline({ language: "ru" });
    const status = await screen.findByText(/Возвращено файлов/u);
    expect(status.textContent?.replaceAll(/\s/gu, " ")).toBe(
      "Возвращено файлов: 1 200. Пропущено 2 файла: их менял не только этот тред. Пропущен 1 файл: он больше 10 МБ",
    );
    fireEvent.click(await button(/^Пропущено 2 файла/u));
    expect(await screen.findByText("src/plants.ts")).toBeTruthy();
    expect(screen.queryByText("assets/orchard.mov")).toBeNull();
  });

  it("сообщает, что все файлы пропущены, и закрывает сообщение", async () => {
    restoreFiles.mockResolvedValueOnce(
      outcome({
        restored: [],
        skipped: [{ path: "src/plants.ts", reason: "contested" }],
        canUndo: false,
      }),
    );
    renderTimeline();
    fireEvent.click(await button("Restore files"));
    expect(await screen.findByText(/No files restored/u)).toBeTruthy();
    fireEvent.click(await button("Close"));
    expect(await screen.findByText("Files changed: 2")).toBeTruthy();
  });

  it("повторяет возврат, когда папка была занята, и закрывает ошибку", async () => {
    restoreFiles.mockRejectedValue(httpError("folder_busy"));
    renderTimeline();
    fireEvent.click(await button("Restore files"));
    const message =
      "Not restored: another thread is working in this folder now";
    expect(await screen.findByText(message)).toBeTruthy();
    fireEvent.click(await button("Retry"));
    await waitFor(() => expect(restoreFiles).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(message)).toBeTruthy();
    fireEvent.click(await button("Close"));
    const restore = await button("Restore files");
    expect(document.activeElement).toBe(restore);
  });

  it("отличает фоновую команду своего треда от чужого треда", async () => {
    restoreFiles.mockRejectedValue(httpError("folder_busy"));
    renderTimeline({ hasBackgroundWork: true });
    fireEvent.click(await button("Restore files"));
    expect(
      await screen.findByText(
        "Not restored: a background command is still running in this folder",
      ),
    ).toBeTruthy();
  });

  it("блокирует кнопку, пока тред работает", async () => {
    renderTimeline({ isThreadRunning: true });
    expect(await button("Restore files")).toHaveProperty("disabled", true);
  });
});
