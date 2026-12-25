import { app, dialog, type BrowserWindow } from "electron";
import { z } from "zod";
import { CLOSE_WINDOW_REQUEST_TIMEOUT_MS } from "./desktop-window-command-ipc.js";

const closeWindowResponseSchema = z.object({
  handled: z.boolean(),
  language: z.enum(["en", "ru"]),
});

type CloseWindowResponse = z.infer<typeof closeWindowResponseSchema>;

interface CreateDesktopWindowCloseArgs {
  requestRenderer(browserWindow: BrowserWindow): void;
}

export interface DesktopWindowClose {
  request(browserWindow: BrowserWindow): void;
  respond(browserWindow: BrowserWindow, payload: unknown): void;
}

function systemLanguage(): CloseWindowResponse["language"] {
  return app.getLocale().startsWith("ru") ? "ru" : "en";
}

export function createDesktopWindowClose(
  args: CreateDesktopWindowCloseArgs,
): DesktopWindowClose {
  const pending = new Map<BrowserWindow, NodeJS.Timeout>();
  const confirming = new Set<BrowserWindow>();

  function clearPending(browserWindow: BrowserWindow): void {
    clearTimeout(pending.get(browserWindow));
    pending.delete(browserWindow);
  }

  async function confirmClose(
    browserWindow: BrowserWindow,
    language: CloseWindowResponse["language"],
  ): Promise<void> {
    if (browserWindow.isDestroyed()) return;
    const ru = language === "ru";
    confirming.add(browserWindow);
    try {
      const choice = await dialog.showMessageBox(browserWindow, {
        type: "question",
        title: "Pult",
        message: ru ? "Закрыть окно Pult?" : "Close the Pult window?",
        detail: ru
          ? "Pult останется в Dock, а агенты продолжат работу."
          : "Pult will stay in the Dock, and agents will keep working.",
        buttons: ru ? ["Закрыть окно", "Отмена"] : ["Close Window", "Cancel"],
        cancelId: 1,
        defaultId: 0,
      });
      if (choice.response === 0 && !browserWindow.isDestroyed()) {
        browserWindow.close();
      }
    } finally {
      confirming.delete(browserWindow);
    }
  }

  return {
    request(browserWindow) {
      if (confirming.has(browserWindow)) return;
      clearPending(browserWindow);
      pending.set(
        browserWindow,
        setTimeout(() => {
          clearPending(browserWindow);
          void confirmClose(browserWindow, systemLanguage());
        }, CLOSE_WINDOW_REQUEST_TIMEOUT_MS),
      );
      args.requestRenderer(browserWindow);
    },
    respond(browserWindow, payload) {
      const response = closeWindowResponseSchema.safeParse(payload);
      if (!response.success || !pending.has(browserWindow)) return;
      clearPending(browserWindow);
      if (!response.data.handled) {
        void confirmClose(browserWindow, response.data.language);
      }
    },
  };
}
