import type {
  PultDesktopServerChoice,
  PultDesktopServerList,
} from "./servers.js";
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

export const pultDesktopUpdateVersionSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+(?:-rc\.\d+)?$/);

export const pultDesktopUpdateStepSchema = z.enum([
  "preparing",
  "downloading",
  "verifying",
  "waiting",
  "restarting",
]);
export type PultDesktopUpdateStep = z.infer<typeof pultDesktopUpdateStepSchema>;

export const pultDesktopUpdateProgressSchema = z.discriminatedUnion("phase", [
  z.object({
    phase: z.literal("preparing"),
    version: pultDesktopUpdateVersionSchema,
  }),
  z.object({
    phase: z.literal("downloading"),
    version: pultDesktopUpdateVersionSchema,
    receivedBytes: z.number().int().nonnegative(),
    totalBytes: z.number().int().positive(),
  }),
  z.object({
    phase: z.literal("verifying"),
    version: pultDesktopUpdateVersionSchema,
  }),
  z.object({
    phase: z.literal("waiting"),
    version: pultDesktopUpdateVersionSchema,
    threads: z.array(z.object({ id: z.string().min(1), title: z.string() })),
  }),
  z.object({
    phase: z.literal("restarting"),
    version: pultDesktopUpdateVersionSchema,
  }),
  z.object({
    phase: z.literal("failed"),
    version: pultDesktopUpdateVersionSchema,
    step: pultDesktopUpdateStepSchema,
  }),
]);
export type PultDesktopUpdateProgress = z.infer<
  typeof pultDesktopUpdateProgressSchema
>;

export const pultDesktopWindowStateSchema = z
  .object({
    isFullScreen: z.boolean(),
    isFocused: z.boolean().optional(),
  })
  .strict();
export type PultDesktopWindowState = z.infer<
  typeof pultDesktopWindowStateSchema
>;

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
export type PultDesktopZoomCommand = z.infer<
  typeof pultDesktopZoomCommandSchema
>;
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

export const macNotificationSoundSchema = z.enum([
  "System",
  "Glass",
  "Ripple",
  "Tick",
  "Silent",
]);

export const macEventSoundSchema = z.enum([
  "Silent",
  "TwoNotes",
  "Chime",
  "Descending",
]);

export const desktopNotificationSchema = z
  .object({
    tag: z.string().min(1).max(512),
    title: z.string().min(1).max(256),
    body: z.string().max(2048),
    sound: z.union([macNotificationSoundSchema, macEventSoundSchema]),
  })
  .strict();

export type DesktopNotificationRequest = z.infer<
  typeof desktopNotificationSchema
>;

export const DESKTOP_NOTIFICATION_MAX_ACTIONS = 4;
export const DESKTOP_NOTIFICATION_ACTION_MAX_LENGTH = 64;
export const DESKTOP_NOTIFICATION_REPLY_PLACEHOLDER_MAX_LENGTH = 120;

export const desktopActionableNotificationSchema = desktopNotificationSchema
  .extend({
    actions: z
      .array(z.string().min(1).max(DESKTOP_NOTIFICATION_ACTION_MAX_LENGTH))
      .max(DESKTOP_NOTIFICATION_MAX_ACTIONS),
    reply: z
      .object({
        placeholder: z
          .string()
          .min(1)
          .max(DESKTOP_NOTIFICATION_REPLY_PLACEHOLDER_MAX_LENGTH),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type DesktopActionableNotificationRequest = z.infer<
  typeof desktopActionableNotificationSchema
>;

export const desktopNotificationResponseSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("click") }).strict(),
  z.object({ kind: z.literal("closed") }).strict(),
  z
    .object({
      kind: z.literal("action"),
      index: z
        .number()
        .int()
        .nonnegative()
        .max(DESKTOP_NOTIFICATION_MAX_ACTIONS - 1),
    })
    .strict(),
  z.object({ kind: z.literal("reply"), text: z.string() }).strict(),
]);

export type DesktopNotificationResponse = z.infer<
  typeof desktopNotificationResponseSchema
>;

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
  notificationEventSounds?: readonly DesktopNotificationRequest["sound"][];
  showNotification?(notification: DesktopNotificationRequest): Promise<boolean>;
  showActionableNotification?(
    notification: DesktopActionableNotificationRequest,
  ): Promise<DesktopNotificationResponse>;
  closeNotification?(tag: string): void;
  setAttentionThreads?(threads: PultDesktopAttentionThreads): void;
  getWindowState?(): Promise<PultDesktopWindowState>;
  installUpdate(
    version: string,
    language: "en" | "ru",
  ): Promise<"started" | "cancelled" | void>;
  getUpdateProgress?(): Promise<PultDesktopUpdateProgress | null>;
  onUpdateProgress?(
    listener: (progress: PultDesktopUpdateProgress) => void,
  ): PultDesktopInfoUnsubscribe;
  macosTrafficLightInset?: number;
  macosTrafficLightTopInset?: number;
  onChange(listener: PultDesktopInfoChangeHandler): PultDesktopInfoUnsubscribe;
  onWindowStateChange?(
    listener: PultDesktopWindowStateChangeHandler,
  ): PultDesktopInfoUnsubscribe;
  onZoomChange?(
    listener: PultDesktopZoomChangeHandler,
  ): PultDesktopInfoUnsubscribe;
  zoom?(command: PultDesktopZoomCommand): void;
  onOpenNewTab?(
    listener: PultDesktopOpenNewTabHandler,
  ): PultDesktopInfoUnsubscribe;
  onAppCommand?(
    listener: PultDesktopAppCommandHandler,
  ): PultDesktopInfoUnsubscribe;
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
