import { spawnHostProcess } from "@pult/process-utils";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  app,
  dialog,
  ipcMain,
  BrowserWindow,
  type IpcMainInvokeEvent,
} from "electron";
import {
  pultDesktopUpdateProgressSchema,
  pultDesktopUpdateVersionSchema,
  type PultDesktopInfo,
  type PultDesktopUpdateProgress,
} from "@pult/desktop-contract";
import { systemVersionResponseSchema } from "@pult/server-contract";
import {
  PULT_DESKTOP_CHECK_FOR_UPDATES_CHANNEL,
  PULT_DESKTOP_GET_UPDATE_PROGRESS_CHANNEL,
  PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
} from "./desktop-update-ipc.js";

function runInstaller(
  version: string,
  onProgress: (progress: PultDesktopUpdateProgress) => void,
  onStopped: () => void,
) {
  const child = spawnHostProcess(
    process.execPath,
    [join(process.resourcesPath, "updater", "update-pult.mjs"), version],
    {
      env: {
        ELECTRON_RUN_AS_NODE: "1",
        HOME: homedir(),
        TMPDIR: tmpdir(),
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      },
      cwd: homedir(),
      detached: true,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    },
  );
  child.once("error", onStopped);
  child.once("exit", onStopped);
  child.on("message", (message: unknown) => {
    const parsed = pultDesktopUpdateProgressSchema.safeParse(message);
    if (parsed.success) onProgress(parsed.data);
  });
  child.unref();
  child.channel?.unref();
}

export function registerDesktopUpdateIpc(
  windows: ReadonlySet<number>,
  getServer: () => string | undefined,
  getInfo: () => PultDesktopInfo,
  onProgress: (progress: PultDesktopUpdateProgress) => void,
) {
  let progress: PultDesktopUpdateProgress | null = null;
  function publish(next: PultDesktopUpdateProgress) {
    progress = next;
    onProgress(next);
  }
  function localServer(event: IpcMainInvokeEvent) {
    const server = getServer();
    if (
      !server ||
      !windows.has(event.sender.id) ||
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      new URL(event.senderFrame.url).origin !== new URL(server).origin
    )
      throw new Error(
        "Update requests must come from the local application window.",
      );
    return server;
  }
  async function check(server: string) {
    const response = await fetch(
      new URL("/api/v1/system/version?force=true", server),
      { signal: AbortSignal.timeout(10000), redirect: "error" },
    );
    if (!response.ok) throw new Error("Could not check for updates.");
    const version = systemVersionResponseSchema.parse(await response.json());
    const info = getInfo();
    if (
      version.currentVersion !== info.version ||
      version.installKind !== "desktop"
    )
      throw new Error("Pult version mismatch.");
    return {
      ...info,
      latestVersion: version.latestVersion,
      updateAvailable: version.updateAvailable,
      lastCheckedAt: new Date().toISOString(),
    };
  }
  ipcMain.handle(PULT_DESKTOP_CHECK_FOR_UPDATES_CHANNEL, (event) =>
    check(localServer(event)),
  );
  ipcMain.handle(PULT_DESKTOP_GET_UPDATE_PROGRESS_CHANNEL, (event) => {
    localServer(event);
    return progress;
  });
  let pending = false;
  ipcMain.handle(
    PULT_DESKTOP_INSTALL_UPDATE_CHANNEL,
    async (event, requested: unknown, language: unknown) => {
      const server = localServer(event);
      const parsed = pultDesktopUpdateVersionSchema.safeParse(requested);
      const parent = BrowserWindow.fromWebContents(event.sender);
      if (
        !parent ||
        !app.isPackaged ||
        process.platform !== "darwin" ||
        process.arch !== "arm64" ||
        !/^https?:\/\/(127\.0\.0\.1|localhost):38986\/?$/.test(server) ||
        !parsed.success ||
        (language !== "ru" && language !== "en") ||
        pending ||
        (progress !== null && progress.phase !== "failed")
      )
        throw new Error("Desktop update unavailable.");
      const version = parsed.data;
      pending = true;
      try {
        const latest = await check(server);
        if (!latest.updateAvailable || latest.latestVersion !== version)
          throw new Error("Release changed.");
        const ru = language === "ru";
        const candidate = version.includes("-rc.");
        const choice = await dialog.showMessageBox(parent, {
          type: "question",
          title: "Pult",
          message: ru
            ? `Обновить Pult до ${version}?`
            : `Update Pult to ${version}?`,
          detail: [
            ru
              ? "Pult скачает релиз с GitHub, дождётся завершения активных тредов и перезапустится."
              : "Pult will download the release from GitHub, wait for active threads to finish, then restart.",
            ...(candidate
              ? [
                  ru
                    ? "Это RC – сборка для проверки. Перед установкой Pult сохранит копию базы."
                    : "This is a release candidate for testing. Pult will back up its database before it installs the build.",
                ]
              : []),
          ].join("\n\n"),
          buttons: ru ? ["Обновить", "Отмена"] : ["Update", "Cancel"],
          cancelId: 1,
          defaultId: 0,
        });
        if (choice.response !== 0) return "cancelled";
        publish({ phase: "preparing", version });
        runInstaller(version, publish, () => {
          if (progress === null || progress.phase === "failed") return;
          publish({ phase: "failed", version, step: progress.phase });
        });
        return "started";
      } finally {
        pending = false;
      }
    },
  );
}
