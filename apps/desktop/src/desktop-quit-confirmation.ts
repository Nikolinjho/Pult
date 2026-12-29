import {
  app,
  dialog,
  type BrowserWindow,
  type MessageBoxOptions,
} from "electron";

export const QUIT_DETAILS_TIMEOUT_MS = 700;
export const QUIT_CONFIRMATION_TIMEOUT_MS = 30_000;

export type QuitRuntime = "owned" | "attached";
type Language = "en" | "ru";

interface CreateDesktopQuitConfirmationArgs {
  countRunningThreads(): Promise<number>;
  openParentWindow(): Promise<BrowserWindow | null>;
  getRuntime(): QuitRuntime;
  quit(): void;
  readLanguage(): Promise<Language>;
}

export interface DesktopQuitConfirmation {
  dispose(): void;
  request(): void;
}

interface QuitDetailArgs {
  language: Language;
  runningThreads: number | null;
  runtime: QuitRuntime;
}

async function readWithin<T>(work: Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), QUIT_DETAILS_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function russianThreads(count: number): string {
  const form = new Intl.PluralRules("ru").select(count);
  const verb = form === "one" ? "работает" : "работают";
  const noun = { one: "тред", few: "треда" }[form as string] ?? "тредов";
  const result = count === 1 ? "он прервётся" : "они прервутся";
  return `Сейчас ${verb} ${count} ${noun}, ${result}.`;
}

function quitDetail(args: QuitDetailArgs): string {
  const ru = args.language === "ru";
  if (args.runtime === "attached") {
    return ru
      ? "Сервер Pult запущен отдельно, агенты продолжат работу."
      : "The Pult server runs separately, so agents will keep working.";
  }
  if (args.runningThreads === null) {
    return ru
      ? "Если агенты работают, они остановятся."
      : "Any running agents will stop.";
  }
  if (args.runningThreads === 0) {
    return ru ? "Сейчас ни один тред не работает." : "No threads are running.";
  }
  if (ru) return russianThreads(args.runningThreads);
  return args.runningThreads === 1
    ? "1 thread is running and will be interrupted."
    : `${args.runningThreads} threads are running and will be interrupted.`;
}

export function createDesktopQuitConfirmation(
  args: CreateDesktopQuitConfirmationArgs,
): DesktopQuitConfirmation {
  const disposal = new AbortController();
  let confirming = false;

  async function confirmQuit(): Promise<void> {
    const [savedLanguage, runningThreads] = await Promise.all([
      readWithin(args.readLanguage()),
      readWithin(args.countRunningThreads()),
    ]);
    const parent = await args.openParentWindow().catch(() => null);
    if (disposal.signal.aborted) return;
    const expiry = new AbortController();
    const language =
      savedLanguage ?? (app.getLocale().startsWith("ru") ? "ru" : "en");
    const ru = language === "ru";
    const options: MessageBoxOptions = {
      type: "question",
      title: "Pult",
      message: ru ? "Выйти из Pult?" : "Quit Pult?",
      detail: quitDetail({
        language,
        runningThreads,
        runtime: args.getRuntime(),
      }),
      buttons: ru ? ["Выйти", "Отмена"] : ["Quit", "Cancel"],
      cancelId: 1,
      defaultId: 0,
      signal: AbortSignal.any([disposal.signal, expiry.signal]),
    };
    const timer = setTimeout(
      () => expiry.abort(),
      QUIT_CONFIRMATION_TIMEOUT_MS,
    );
    try {
      const choice = await (parent === null
        ? dialog.showMessageBox(options)
        : dialog.showMessageBox(parent, options));
      if (choice.response === 0 && !disposal.signal.aborted) args.quit();
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    dispose() {
      disposal.abort();
    },
    request() {
      if (confirming || disposal.signal.aborted) return;
      confirming = true;
      void confirmQuit().finally(() => {
        confirming = false;
      });
    },
  };
}
