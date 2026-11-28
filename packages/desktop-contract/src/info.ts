import type { PultDesktopServerChoice, PultDesktopServerList } from "./servers.js";
import { z } from "zod";
import type { PultDesktopBrowserApi } from "./browser.js";
import type { PultDesktopWindowFindRequest } from "./find.js";
import { pultDesktopVersionFeedPlatformSchema } from "./version-feed.js";
import type { AppCommandId } from "@pult/domain";

const isoUtcDateTimeSchema = z.iso.datetime();

const pultDesktopDownloadStateSchema = z.enum([
  "idle",
  "downloading",
  "downloaded",
  "failed",
]);

export const pultDesktopInfoSchema = z.object({
  downloadState: pultDesktopDownloadStateSchema.optional(),
  lastCheckedAt: isoUtcDateTimeSchema.nullable(),
  latestVersion: z.string().min(1).nullable(),
  pendingVersion: z.string().min(1).nullable(),
  platform: pultDesktopVersionFeedPlatformSchema,
  serverDaemonLogsAvailable: z.boolean().optional(),
  updateAvailable: z.boolean(),
  updateDownloaded: z.boolean(),
  version: z.string().min(1),
});
export type PultDesktopInfo = z.infer<typeof pultDesktopInfoSchema>;

export const pultDesktopWindowStateSchema = z
  .object({
    isFullScreen: z.boolean(),
  })
  .strict();
export type PultDesktopWindowState = z.infer<typeof pultDesktopWindowStateSchema>;

export const pultDesktopThemeSchema = z.enum(["system", "light", "dark"]);
export type PultDesktopTheme = z.infer<typeof pultDesktopThemeSchema>;

export const pultDesktopClipboardContentSchema = z
  .object({
    text: z.string(),
    html: z.string().optional(),
  })
  .strict();
export type PultDesktopClipboardContent = z.infer<
  typeof pultDesktopClipboardContentSchema
>;

export const pultDesktopZoomCommandSchema = z.enum(["in", "out", "reset"]);
export type PultDesktopZoomCommand = z.infer<typeof pultDesktopZoomCommandSchema>;
export const PULT_DESKTOP_MIN_ZOOM_PERCENT = 50;
export const PULT_DESKTOP_MAX_ZOOM_PERCENT = 300;

export type PultDesktopInfoChangeHandler = (info: PultDesktopInfo) => void;
export type PultDesktopInfoUnsubscribe = () => void;
export type PultDesktopWindowStateChangeHandler = (
  state: PultDesktopWindowState,
) => void;
export type PultDesktopZoomChangeHandler = (zoomFactor: number) => void;
export type PultDesktopOpenNewTabHandler = () => void;
export type PultDesktopAppCommandHandler = (command: AppCommandId) => void;
export type PultDesktopCloseWindowRequestHandler = () => boolean;

export interface PultDesktopAttentionThreads {
  pendingThreadIds: string[];
  unreadThreadIds: string[];
}

export interface PultDesktopApi extends PultDesktopInfo {
  browser: PultDesktopBrowserApi;
  getServerChoices?(): Promise<PultDesktopServerChoice[]>;
  listServerChoices?(): Promise<PultDesktopServerChoice[]>;
  onServerChoicesChange?(
    listener: (choices: PultDesktopServerChoice[]) => void,
  ): () => void;
  getServerList?(): Promise<PultDesktopServerList>;
  onServerListChange?(
    listener: (list: PultDesktopServerList) => void,
  ): () => void;
  selectServer?(id: string): void;
  addServer?(): void;
  signInToConnect?(): void;
  checkForUpdates(): Promise<PultDesktopInfo>;
  getInfo(): Promise<PultDesktopInfo>;
  focusWindow?(): void;
  setAttentionThreads?(threads: PultDesktopAttentionThreads): void;
  getWindowState?(): Promise<PultDesktopWindowState>;
  installUpdate(): Promise<void>;
  macosTrafficLightInset?: number;
  macosTrafficLightTopInset?: number;
  onChange(listener: PultDesktopInfoChangeHandler): PultDesktopInfoUnsubscribe;
  onWindowStateChange?(
    listener: PultDesktopWindowStateChangeHandler,
  ): PultDesktopInfoUnsubscribe;
  onZoomChange?(listener: PultDesktopZoomChangeHandler): PultDesktopInfoUnsubscribe;
  zoom?(command: PultDesktopZoomCommand): void;
  onOpenNewTab?(listener: PultDesktopOpenNewTabHandler): PultDesktopInfoUnsubscribe;
  onAppCommand?(listener: PultDesktopAppCommandHandler): PultDesktopInfoUnsubscribe;
  onCloseWindowRequest?(
    listener: PultDesktopCloseWindowRequestHandler,
  ): PultDesktopInfoUnsubscribe;
  openWindowFind?(request: PultDesktopWindowFindRequest): void;
  openDataDirectory?(): Promise<void>;
  openExternalUrl(url: string): void;
  openApplicationUrl?(url: string): Promise<void>;
  openServerDaemonLogs?(): Promise<void>;
  reloadWindow?(): void;
  setSplitNavigationEnabled?(
    enabled: boolean,
    directionalCommands?: readonly AppCommandId[],
  ): void;
  setTheme(theme: PultDesktopTheme): void;
  writeClipboard?(content: PultDesktopClipboardContent): Promise<void>;
}
