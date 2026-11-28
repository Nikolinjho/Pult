import { jsonValueSchema } from "@pult/domain";
import { z } from "zod";
import {
  desktopBrowserImportSelectionSchema,
  type DesktopBrowserImportOutcome,
  type DesktopBrowserImportSource,
} from "@pult/host-daemon-contract";

export const PULT_DESKTOP_BROWSER_MAX_URL_LENGTH = 4096;
export const PULT_DESKTOP_BROWSER_MAX_TITLE_LENGTH = 1024;

export const pultDesktopBrowserTargetSchema = z
  .object({
    hostId: z.string().min(1),
    instanceId: z.string().min(1),
    generation: z.string().min(1),
  })
  .strict();
export type PultDesktopBrowserTarget = z.infer<
  typeof pultDesktopBrowserTargetSchema
>;

export const pultDesktopBrowserControlSchema = z
  .object({
    leaseId: z.string().min(1),
    controllerLabel: z.string().min(1),
    expiresAt: z.number().int().positive(),
  })
  .strict();
export type PultDesktopBrowserControl = z.infer<
  typeof pultDesktopBrowserControlSchema
>;
export const pultDesktopBrowserControlStateSchema = z
  .object({
    tabId: z.string().min(1),
    threadId: z.string().min(1),
    control: pultDesktopBrowserControlSchema.nullable(),
  })
  .strict();
export type PultDesktopBrowserControlState = z.infer<
  typeof pultDesktopBrowserControlStateSchema
>;
export const pultDesktopBrowserRevealRequestSchema = z
  .object({
    tabId: z.string().min(1),
    threadId: z.string().min(1),
    desktopTarget: pultDesktopBrowserTargetSchema,
  })
  .strict();
export type PultDesktopBrowserRevealRequest = z.infer<
  typeof pultDesktopBrowserRevealRequestSchema
>;

const pultDesktopBrowserViewBoundsSchema = z
  .object({
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().nonnegative(),
    height: z.number().int().nonnegative(),
  })
  .strict();
export type PultDesktopBrowserViewBounds = z.infer<
  typeof pultDesktopBrowserViewBoundsSchema
>;

export interface PultDesktopBrowserViewportBounds {
  width: number;
  height: number;
}

interface ClampIntegerToRangeArgs {
  max: number;
  min: number;
  value: number;
}

interface ClampPultDesktopBrowserViewBoundsArgs {
  bounds: PultDesktopBrowserViewBounds;
  viewport: PultDesktopBrowserViewportBounds;
}

function clampIntegerToRange(args: ClampIntegerToRangeArgs): number {
  return Math.min(Math.max(args.value, args.min), args.max);
}

export function clampPultDesktopBrowserViewBounds(
  args: ClampPultDesktopBrowserViewBoundsArgs,
): PultDesktopBrowserViewBounds {
  const viewportRight = Math.max(0, Math.round(args.viewport.width));
  const viewportBottom = Math.max(0, Math.round(args.viewport.height));
  const x = clampIntegerToRange({
    value: args.bounds.x,
    min: 0,
    max: viewportRight,
  });
  const y = clampIntegerToRange({
    value: args.bounds.y,
    min: 0,
    max: viewportBottom,
  });
  const right = clampIntegerToRange({
    value: args.bounds.x + args.bounds.width,
    min: x,
    max: viewportRight,
  });
  const bottom = clampIntegerToRange({
    value: args.bounds.y + args.bounds.height,
    min: y,
    max: viewportBottom,
  });

  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
  };
}

export const pultDesktopBrowserAttachRequestSchema = z
  .object({
    tabId: z.string().min(1),
    threadId: z.string().min(1),
    url: z.string().max(PULT_DESKTOP_BROWSER_MAX_URL_LENGTH),
    existingOnly: z.literal(true).optional(),
    bounds: pultDesktopBrowserViewBoundsSchema,
    visible: z.boolean(),
  })
  .strict();
export type PultDesktopBrowserAttachRequest = z.infer<
  typeof pultDesktopBrowserAttachRequestSchema
>;

export const pultDesktopBrowserNavigateRequestSchema = z
  .object({
    tabId: z.string().min(1),
    url: z.string().min(1).max(PULT_DESKTOP_BROWSER_MAX_URL_LENGTH),
  })
  .strict();
export type PultDesktopBrowserNavigateRequest = z.infer<
  typeof pultDesktopBrowserNavigateRequestSchema
>;

export const pultDesktopBrowserSetBoundsRequestSchema = z
  .object({
    tabId: z.string().min(1),
    bounds: pultDesktopBrowserViewBoundsSchema,
  })
  .strict();
export type PultDesktopBrowserSetBoundsRequest = z.infer<
  typeof pultDesktopBrowserSetBoundsRequestSchema
>;

export const pultDesktopBrowserSetVisibleRequestSchema = z
  .object({
    tabId: z.string().min(1),
    visible: z.boolean(),
  })
  .strict();
export type PultDesktopBrowserSetVisibleRequest = z.infer<
  typeof pultDesktopBrowserSetVisibleRequestSchema
>;

export const pultDesktopBrowserTabRefSchema = z
  .object({
    tabId: z.string().min(1),
  })
  .strict();
export type PultDesktopBrowserTabRef = z.infer<
  typeof pultDesktopBrowserTabRefSchema
>;

export const pultDesktopBrowserSetThreadDiscardedRequestSchema = z
  .object({
    threadId: z.string().min(1),
    discarded: z.boolean(),
  })
  .strict();
export type PultDesktopBrowserSetThreadDiscardedRequest = z.infer<
  typeof pultDesktopBrowserSetThreadDiscardedRequestSchema
>;

export const pultDesktopBrowserStateSchema = z
  .object({
    tabId: z.string().min(1),
    url: z.string().max(PULT_DESKTOP_BROWSER_MAX_URL_LENGTH),
    title: z.string().max(PULT_DESKTOP_BROWSER_MAX_TITLE_LENGTH).nullable(),
    faviconUrl: z
      .string()
      .max(PULT_DESKTOP_BROWSER_MAX_URL_LENGTH)
      .nullable()
      .optional(),
    faviconUrls: z
      .array(z.string().max(PULT_DESKTOP_BROWSER_MAX_URL_LENGTH))
      .max(8)
      .optional(),
    isLoading: z.boolean(),
    canGoBack: z.boolean(),
    canGoForward: z.boolean(),
    errorText: z.string().max(PULT_DESKTOP_BROWSER_MAX_TITLE_LENGTH).nullable(),
  })
  .strict();
export type PultDesktopBrowserState = z.infer<typeof pultDesktopBrowserStateSchema>;

export const pultDesktopBrowserOpenTabRequestSchema = z
  .object({
    url: z.string().min(1).max(PULT_DESKTOP_BROWSER_MAX_URL_LENGTH),
  })
  .strict();
export type PultDesktopBrowserOpenTabRequest = z.infer<
  typeof pultDesktopBrowserOpenTabRequestSchema
>;

export const pultDesktopBrowserScopedOpenTabRequestSchema = z
  .object({
    tabId: z.string().min(1),
    url: z.string().min(1).max(PULT_DESKTOP_BROWSER_MAX_URL_LENGTH),
  })
  .strict();
export type PultDesktopBrowserScopedOpenTabRequest = z.infer<
  typeof pultDesktopBrowserScopedOpenTabRequestSchema
>;

const PULT_DESKTOP_BROWSER_MAX_SNAPSHOT_DATA_URL_LENGTH = 8_388_608;

export const pultDesktopBrowserSnapshotSchema = z
  .object({
    tabId: z.string().min(1),
    dataUrl: z
      .string()
      .max(PULT_DESKTOP_BROWSER_MAX_SNAPSHOT_DATA_URL_LENGTH)
      .nullable(),
  })
  .strict();
export type PultDesktopBrowserSnapshot = z.infer<
  typeof pultDesktopBrowserSnapshotSchema
>;

export const PULT_DESKTOP_BROWSER_MAX_FIND_TEXT_LENGTH = 1024;

export const pultDesktopBrowserFindInPageRequestSchema = z
  .object({
    tabId: z.string().min(1),
    text: z.string().min(1).max(PULT_DESKTOP_BROWSER_MAX_FIND_TEXT_LENGTH),
    forward: z.boolean(),
    newSession: z.boolean(),
  })
  .strict();
export type PultDesktopBrowserFindInPageRequest = z.infer<
  typeof pultDesktopBrowserFindInPageRequestSchema
>;

export const pultDesktopBrowserStopFindInPageRequestSchema = z
  .object({
    tabId: z.string().min(1),
    action: z.enum(["clearSelection", "keepSelection", "activateSelection"]),
  })
  .strict();
export type PultDesktopBrowserStopFindInPageRequest = z.infer<
  typeof pultDesktopBrowserStopFindInPageRequestSchema
>;

export const pultDesktopBrowserFindResultSchema = z
  .object({
    tabId: z.string().min(1),
    requestId: z.number().int(),
    activeMatchOrdinal: z.number().int().nonnegative(),
    matches: z.number().int().nonnegative(),
    finalUpdate: z.boolean(),
  })
  .strict();
export type PultDesktopBrowserFindResult = z.infer<
  typeof pultDesktopBrowserFindResultSchema
>;

export const PULT_DESKTOP_BROWSER_MAX_PAGE_EXPRESSION_LENGTH = 4_000_000;
export const PULT_DESKTOP_BROWSER_MAX_PAGE_CHANNEL_LENGTH = 256;

export const pultDesktopBrowserPageWorldSchema = z.enum(["main", "isolated"]);

export const pultDesktopBrowserEvaluateRequestSchema = z
  .object({
    tabId: z.string().min(1),
    expression: z
      .string()
      .min(1)
      .max(PULT_DESKTOP_BROWSER_MAX_PAGE_EXPRESSION_LENGTH),
    world: pultDesktopBrowserPageWorldSchema,
    channel: z.string().min(1).max(PULT_DESKTOP_BROWSER_MAX_PAGE_CHANNEL_LENGTH),
  })
  .strict();
export type PultDesktopBrowserEvaluateRequest = z.infer<
  typeof pultDesktopBrowserEvaluateRequestSchema
>;

export const pultDesktopBrowserEvaluateResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), value: jsonValueSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.string() }).strict(),
]);
export type PultDesktopBrowserEvaluateResult = z.infer<
  typeof pultDesktopBrowserEvaluateResultSchema
>;

export const pultDesktopBrowserPageMessageSchema = z
  .object({
    tabId: z.string().min(1),
    channel: z.string().min(1).max(PULT_DESKTOP_BROWSER_MAX_PAGE_CHANNEL_LENGTH),
    data: jsonValueSchema,
  })
  .strict();
export type PultDesktopBrowserPageMessage = z.infer<
  typeof pultDesktopBrowserPageMessageSchema
>;
export type PultDesktopBrowserPageMessageHandler = (
  message: PultDesktopBrowserPageMessage,
) => void;

export type PultDesktopBrowserStateHandler = (
  state: PultDesktopBrowserState,
) => void;
export type PultDesktopBrowserOpenTabHandler = (
  request: PultDesktopBrowserOpenTabRequest,
) => void;
export type PultDesktopBrowserScopedOpenTabHandler = (
  request: PultDesktopBrowserScopedOpenTabRequest,
) => void;
export type PultDesktopBrowserSnapshotHandler = (
  snapshot: PultDesktopBrowserSnapshot,
) => void;
export type PultDesktopBrowserFocusHandler = (tabId: string) => void;
export type PultDesktopBrowserFindResultHandler = (
  result: PultDesktopBrowserFindResult,
) => void;
export type PultDesktopBrowserUnsubscribe = () => void;

export const pultDesktopBrowserImportCookiesRequestSchema =
  desktopBrowserImportSelectionSchema;
export type PultDesktopBrowserImportCookiesRequest = z.infer<
  typeof pultDesktopBrowserImportCookiesRequestSchema
>;
export type PultDesktopBrowserImportSourcesResult = {
  sources: DesktopBrowserImportSource[];
};
export type PultDesktopBrowserImportCookiesResult = DesktopBrowserImportOutcome;

export interface PultDesktopBrowserApi {
  listImportSources?(): Promise<PultDesktopBrowserImportSourcesResult>;
  importCookies?(
    request: PultDesktopBrowserImportCookiesRequest,
  ): Promise<PultDesktopBrowserImportCookiesResult>;
  openFullDiskAccessSettings?(): void;
  getTarget?(): Promise<PultDesktopBrowserTarget | null>;
  getControl?(tabId: string): Promise<PultDesktopBrowserControlState | null>;
  releaseControl?(tabId: string): void;
  onControl?(
    listener: (state: PultDesktopBrowserControlState) => void,
  ): PultDesktopBrowserUnsubscribe;
  onReveal?(
    listener: (request: PultDesktopBrowserRevealRequest) => void,
  ): PultDesktopBrowserUnsubscribe;
  attach(request: PultDesktopBrowserAttachRequest): void;
  detach(tabId: string): void;
  setThreadDiscarded?(request: PultDesktopBrowserSetThreadDiscardedRequest): void;
  listThreadIdsWithTabs?(): Promise<string[]>;
  navigate(request: PultDesktopBrowserNavigateRequest): void;
  goBack(tabId: string): void;
  goForward(tabId: string): void;
  reload(tabId: string): void;
  setChromeFocus?(tabId: string, focused: boolean): void;
  stop(tabId: string): void;
  focus?(tabId: string): void;
  setBounds(request: PultDesktopBrowserSetBoundsRequest): void;
  setVisible(request: PultDesktopBrowserSetVisibleRequest): void;
  setVisibleWithoutFocus?(request: PultDesktopBrowserSetVisibleRequest): void;
  onState(listener: PultDesktopBrowserStateHandler): PultDesktopBrowserUnsubscribe;
  onOpenTab(
    listener: PultDesktopBrowserOpenTabHandler,
  ): PultDesktopBrowserUnsubscribe;
  onScopedOpenTab?(
    listener: PultDesktopBrowserScopedOpenTabHandler,
  ): PultDesktopBrowserUnsubscribe;
  onFocus?(listener: PultDesktopBrowserFocusHandler): PultDesktopBrowserUnsubscribe;
  onSnapshot?(
    listener: PultDesktopBrowserSnapshotHandler,
  ): PultDesktopBrowserUnsubscribe;
  findInPage?(request: PultDesktopBrowserFindInPageRequest): void;
  stopFindInPage?(request: PultDesktopBrowserStopFindInPageRequest): void;
  onFindResult?(
    listener: PultDesktopBrowserFindResultHandler,
  ): PultDesktopBrowserUnsubscribe;
  evaluate?(
    request: PultDesktopBrowserEvaluateRequest,
  ): Promise<PultDesktopBrowserEvaluateResult>;
  onPageMessage?(
    listener: PultDesktopBrowserPageMessageHandler,
  ): PultDesktopBrowserUnsubscribe;
}
