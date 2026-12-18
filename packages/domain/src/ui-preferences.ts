import { z } from "zod";
import { GIT_PLUGIN_ID } from "./plugin-id.js";
import { FEATURE_DEFAULT_NEW_WINDOW_DAYS } from "./plugin-features.js";

const UI_PREFERENCE_STRING_MAX_LENGTH = 1_024;
const UI_PREFERENCE_LIST_MAX_LENGTH = 10_000;
const UI_PREFERENCE_RECORD_MAX_ENTRIES = 200;

export const PLUGIN_PANE_WIDTH_LIMITS = { min: 200, max: 2_000 } as const;
export const DIFF_FILE_NAVIGATOR_SIZE_LIMITS = { min: 48, max: 4_000 } as const;

const sidebarOrganizationModeSchema = z.enum([
  "project",
  "chronological",
  "machine",
]);
export type SidebarOrganizationMode = z.infer<
  typeof sidebarOrganizationModeSchema
>;

const sidebarChronologicalSortSchema = z.enum([
  "updated",
  "created",
  "alpha",
  "none",
]);

const sidebarThreadGroupingSchema = z.union([z.literal("auto"), z.boolean()]);

const uiPreferenceStringSchema = z
  .string()
  .min(1)
  .max(UI_PREFERENCE_STRING_MAX_LENGTH);
const uiPreferenceStringListSchema = z
  .array(uiPreferenceStringSchema)
  .max(UI_PREFERENCE_LIST_MAX_LENGTH);
const pluginPanelListViewSchema = z
  .object({
    sort: uiPreferenceStringSchema,
    groupBy: uiPreferenceStringSchema.nullable(),
    filter: uiPreferenceStringListSchema
      .transform((ids) => [...new Set(ids)])
      .nullable(),
  })
  .strict();

const sidebarHiddenGroupsSchema = z
  .array(uiPreferenceStringSchema.regex(/^(project|section|machine):\S+$/))
  .max(UI_PREFERENCE_LIST_MAX_LENGTH)
  .transform((value) => [...new Set(value)]);

export const APPEARANCE_FONT_SIZE_LIMITS = {
  interface: { min: 12, max: 20, default: 16 },
  code: { min: 10, max: 18, default: 12 },
  terminal: { min: 8, max: 20, default: 12 },
  prompt: { min: 12, max: 20 },
} as const;
export const APPEARANCE_CONTRAST_LIMITS = {
  min: 50,
  max: 200,
  step: 5,
  default: 100,
} as const;
export const APPEARANCE_PANEL_ANIMATION_LIMITS = {
  min: 0,
  max: 400,
  step: 25,
  default: 200,
} as const;
const APPEARANCE_FONT_FAMILY_MAX_LENGTH = 200;

export const INTERFACE_LANGUAGES = ["en", "ru"] as const;
export type InterfaceLanguage = (typeof INTERFACE_LANGUAGES)[number];

export const CHAT_WIDTHS = ["narrow", "medium", "full"] as const;
export type ChatWidth = (typeof CHAT_WIDTHS)[number];

function boundedIntegerSchema(limits: { min: number; max: number }) {
  return z.number().int().min(limits.min).max(limits.max);
}

const appearanceFontFamilySchema = z
  .string()
  .trim()
  .max(APPEARANCE_FONT_FAMILY_MAX_LENGTH)
  .regex(/^[^;{}<>]*$/, "Font family names cannot contain ; { } < or >")
  .transform((value) => (value.length === 0 ? null : value))
  .nullable();

export const SNOOZE_PRESET_DAYS = [
  "today",
  "tomorrow",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;
export type SnoozePresetDay = (typeof SNOOZE_PRESET_DAYS)[number];
export const MAX_SNOOZE_PRESETS = 8;
export const MAX_SNOOZE_PRESET_MINUTES = 60 * 24 * 30;

const snoozePresetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("after"),
    minutes: z.number().int().min(1).max(MAX_SNOOZE_PRESET_MINUTES),
  }),
  z.object({
    kind: z.literal("at"),
    day: z.enum(SNOOZE_PRESET_DAYS),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  }),
]);
export type SnoozePreset = z.infer<typeof snoozePresetSchema>;

export const DEFAULT_SNOOZE_PRESETS: readonly SnoozePreset[] = [
  { kind: "after", minutes: 60 },
  { kind: "at", day: "today", time: "18:00" },
  { kind: "at", day: "tomorrow", time: "09:00" },
  { kind: "at", day: "monday", time: "09:00" },
];

export const UI_PREFERENCE_KEYS = [
  "sidebar.organizationMode",
  "sidebar.threadGrouping.environment",
  "sidebar.chronologicalSort",
  "sidebar.sortDirection",
  "sidebar.sectionOrder",
  "sidebar.manualSectionOrder",
  "sidebar.machineSectionOrder",
  "sidebar.hiddenGroups",
  "sidebar.footerOrder",
  "sidebar.hiddenFooterItems",
  "sidebar.pluginPanelOrder",
  "sidebar.visiblePluginPanels",
  "sidebar.navigationProvider",
  "sidebar.threadListProvider",
  "sidebar.attentionSections",
  "sidebar.updates.providerCli",
  "sidebar.updates.skipped",
  "composer.provider",
  "threads.snoozePresets",
  "infoPanel.collapsedSections",
  "pluginPanels.collapsedGroups",
  "pluginPanels.paneWidths",
  "pluginPanels.listViews",
  "diffView.fileNavigatorSize",
  "features.explored",
  "features.lastOpenedAt",
  "features.showBadge",
  "threadContextCard.pinned",
  "threadContextCard.collapsedSections",
  "appearance.language",
  "appearance.interfaceFontSize",
  "appearance.codeFontSize",
  "appearance.terminalFontSize",
  "appearance.promptFontSize",
  "appearance.interfaceFontFamily",
  "appearance.monoFontFamily",
  "appearance.promptFontFamily",
  "appearance.fontSmoothing",
  "appearance.wrapCode",
  "appearance.chatWidth",
  "appearance.contrast",
  "appearance.panelAnimationMs",
  "appearance.darkPalette",
] as const;
export type UiPreferenceKey = (typeof UI_PREFERENCE_KEYS)[number];
const uiPreferenceKeySchema = z.enum(UI_PREFERENCE_KEYS);

export function isUiPreferenceKey(value: string): value is UiPreferenceKey {
  return uiPreferenceKeySchema.safeParse(value).success;
}

interface UiPreferenceDefinition<Schema extends z.ZodTypeAny = z.ZodTypeAny> {
  schema: Schema;
  defaultValue: z.infer<Schema>;
  description: string;
}

function defineUiPreference<Schema extends z.ZodTypeAny>(
  schema: Schema,
  defaultValue: z.infer<Schema>,
  description: string,
): UiPreferenceDefinition<Schema> {
  return { schema, defaultValue, description };
}

export const uiPreferenceDefinitions = {
  "sidebar.organizationMode": defineUiPreference(
    sidebarOrganizationModeSchema,
    "chronological",
    "How the sidebar groups threads: by project, Custom (chronological), or by machine. New installations default to Custom; migrated installations with existing work or preferences fall back to By project.",
  ),
  "sidebar.threadGrouping.environment": defineUiPreference(
    sidebarThreadGroupingSchema,
    "auto",
    "Whether sibling threads sharing a worktree environment collapse into one row. auto groups them in every organization mode except Custom.",
  ),
  "sidebar.chronologicalSort": defineUiPreference(
    sidebarChronologicalSortSchema,
    "updated",
    "Sort order for the chronological sidebar organization.",
  ),
  "sidebar.sortDirection": defineUiPreference(
    z.enum(["default", "ascending", "descending"]),
    "default",
    "Sidebar thread sort direction; default preserves the selected field's original direction.",
  ),
  "sidebar.sectionOrder": defineUiPreference(
    uiPreferenceStringListSchema,
    ["pinned", "projects", "threads"],
    "Top-level section order when the sidebar is organized by project.",
  ),
  "sidebar.manualSectionOrder": defineUiPreference(
    uiPreferenceStringListSchema,
    ["pinned", "sections", "threads"],
    "Top-level section order when the sidebar is organized chronologically.",
  ),
  "sidebar.machineSectionOrder": defineUiPreference(
    uiPreferenceStringListSchema,
    ["pinned", "machines", "threads"],
    "Top-level section order when the sidebar is organized by machine.",
  ),
  "sidebar.hiddenGroups": defineUiPreference(
    sidebarHiddenGroupsSchema,
    [],
    "Project, custom section, and machine groups moved into More, using project:<id>, section:<id>, or machine:<id>. Setting this list replaces the hidden groups across all sidebar organizations; reset shows every group.",
  ),
  "sidebar.footerOrder": defineUiPreference(
    uiPreferenceStringListSchema,
    [],
    "Order of built-in and plugin sidebar footer actions.",
  ),
  "sidebar.hiddenFooterItems": defineUiPreference(
    uiPreferenceStringListSchema,
    [],
    "Sidebar footer actions moved into the More menu.",
  ),
  "sidebar.pluginPanelOrder": defineUiPreference(
    uiPreferenceStringListSchema,
    [],
    "Order of sidebar navigation destinations.",
  ),
  "sidebar.visiblePluginPanels": defineUiPreference(
    uiPreferenceStringListSchema.nullable(),
    null,
    "Sidebar navigation destinations shown; null shows every destination.",
  ),
  "sidebar.navigationProvider": defineUiPreference(
    uiPreferenceStringSchema.transform((value) =>
      value === "__builtin__" || value === "navigation/navigation"
        ? "__automatic__"
        : value,
    ),
    "__automatic__",
    "Plugin that draws the sidebar navigation: navigation/rail (the bundled Navigation plugin's icon rail on the sidebar's left edge), navigation/top-list (its labeled rows above the thread list), another plugin key, or __automatic__ for the first navigation from a plugin other than the bundled one, falling back to navigation/rail. Legacy __builtin__ and navigation/navigation resolve to __automatic__, and so does a plugin key whose plugin is disabled or uninstalled.",
  ),
  "sidebar.threadListProvider": defineUiPreference(
    uiPreferenceStringSchema.transform((value) =>
      value === "__builtin__" ? "thread-list/thread-list" : value,
    ),
    "__automatic__",
    "Plugin that renders the sidebar thread list, or __automatic__ for the first installed thread list plugin other than the bundled thread-list/thread-list, falling back to it. Legacy __builtin__ resolves to thread-list/thread-list. A plugin key whose plugin is disabled or uninstalled behaves as __automatic__.",
  ),
  "sidebar.attentionSections": defineUiPreference(
    z.boolean(),
    true,
    "Whether the sidebar thread list shows Needs you and Working sections at the top. Needs you holds threads waiting on an answer or approval, with a one-line preview of the request; Working holds threads whose agent is running. Pinned and archived threads keep their place. On by default. Turn off to keep manual order.",
  ),
  "sidebar.updates.providerCli": defineUiPreference(
    z.boolean(),
    true,
    "Whether agent CLI updates appear in the sidebar update button. false leaves them out of its count, card, and the card's update button; Settings → Updates and pult updates still list them.",
  ),
  "sidebar.updates.skipped": defineUiPreference(
    uiPreferenceStringListSchema,
    [],
    "Pult app updates skipped from the sidebar update badge and toast, stored as pult:<version> fingerprints. A skipped version stays hidden and a newer release shows again; [] shows the current one again. Settings → Updates and pult updates still list skipped updates.",
  ),
  "composer.provider": defineUiPreference(
    uiPreferenceStringSchema,
    "__automatic__",
    "Plugin that draws the composer's input box: a plugin key such as pult--composer/composer, or __automatic__ for the first composer from a plugin you installed, then the bundled Composer plugin. A plugin key whose plugin is disabled or uninstalled behaves as __automatic__. With no composer plugin enabled, no composer is shown.",
  ),
  "threads.snoozePresets": defineUiPreference(
    z.array(snoozePresetSchema).max(MAX_SNOOZE_PRESETS),
    [...DEFAULT_SNOOZE_PRESETS],
    'Snooze menu options, in order. Each is {"kind":"after","minutes":N} for a duration from now, or {"kind":"at","day":D,"time":"HH:MM"} where D is today, tomorrow, or a weekday name (monday…sunday, meaning the next one). A today option that has passed snoozes until the same time tomorrow. The menu always ends with Pick a time…; [] leaves only that.',
  ),
  "threadContextCard.pinned": defineUiPreference(
    z.boolean(),
    true,
    "Whether a thread pane's thread context card stays open beside the transcript when the pane is wide enough; narrow panes always open it from the header.",
  ),
  "threadContextCard.collapsedSections": defineUiPreference(
    uiPreferenceStringListSchema.transform((keys) => [...new Set(keys)]),
    [],
    "Thread context card sections that are folded, as <pluginId>/<sectionId> for plugin sections or pult--core/<sectionId> for Pult's own. Sections not listed are open; the list is shared by every thread pane.",
  ),
  "infoPanel.collapsedSections": defineUiPreference(
    uiPreferenceStringListSchema.transform((ids) => [
      ...new Set(
        ids.map((id) =>
          id === "commits"
            ? `${GIT_PLUGIN_ID}/commits`
            : id === "uncommittedChanges"
              ? `${GIT_PLUGIN_ID}/uncommitted-changes`
              : id,
        ),
      ),
    ]),
    [],
    "Thread Info panel section ids that are collapsed, such as forks, threadStorage, or <pluginId>/<sectionId> for plugin sections like pult--git/commits and pult--git/uncommitted-changes. Legacy commits and uncommittedChanges resolve to the Git plugin's sections.",
  ),
  "pluginPanels.collapsedGroups": defineUiPreference(
    uiPreferenceStringListSchema.transform((keys) => [...new Set(keys)]),
    [],
    "Collapsed groups inside plugin navigation panels, as <pluginId>/<groupId>, such as pult--mr-dashboard/<applicationId> for an MR dashboard application group. Groups not listed are open. A group that starts folded, such as the MR dashboard's Older subgroup, is listed as <pluginId>/open:<groupId> while it is open: pult--mr-dashboard/open:older:<applicationId>, or pult--mr-dashboard/open:older for the ungrouped list.",
  ),
  "pluginPanels.paneWidths": defineUiPreference(
    z
      .record(
        uiPreferenceStringSchema,
        z
          .number()
          .int()
          .min(PLUGIN_PANE_WIDTH_LIMITS.min)
          .max(PLUGIN_PANE_WIDTH_LIMITS.max),
      )
      .refine(
        (value) =>
          Object.keys(value).length <= UI_PREFERENCE_RECORD_MAX_ENTRIES,
        `At most ${UI_PREFERENCE_RECORD_MAX_ENTRIES} entries`,
      ),
    {},
    `Widths in pixels, ${PLUGIN_PANE_WIDTH_LIMITS.min} to ${PLUGIN_PANE_WIDTH_LIMITS.max}, of resizable panes inside plugin navigation panels, keyed <pluginId>/<paneId>, such as pult--mr-dashboard/detail for the MR dashboard's merge request pane. A pane not listed uses its default width; the panel also keeps each pane within its own limits.`,
  ),
  "pluginPanels.listViews": defineUiPreference(
    z
      .record(uiPreferenceStringSchema, pluginPanelListViewSchema)
      .refine(
        (value) =>
          Object.keys(value).length <= UI_PREFERENCE_RECORD_MAX_ENTRIES,
        `At most ${UI_PREFERENCE_RECORD_MAX_ENTRIES} entries`,
      ),
    {},
    'Sort, grouping and filter of lists inside plugin navigation panels, keyed <pluginId>/<listId>. Each value is {"sort":S,"groupBy":G,"filter":F}: S is a sort the plugin offers, G a grouping or null for a flat list, F the ids the list is limited to or null for all. The MR dashboard uses pult--mr-dashboard/merge-requests with sort updated, created or attention (needs you first), groupBy application or null, and filter as application ids such as <sourceId>:group/project; and pult--mr-dashboard/activity with sort oldest or newest, groupBy null, and filter null, ["comments"] or ["history"]. A list not listed uses the plugin\'s defaults.',
  ),
  "diffView.fileNavigatorSize": defineUiPreference(
    z
      .object({
        stackedHeight: boundedIntegerSchema(
          DIFF_FILE_NAVIGATOR_SIZE_LIMITS,
        ).nullable(),
        sideWidth: boundedIntegerSchema(
          DIFF_FILE_NAVIGATOR_SIZE_LIMITS,
        ).nullable(),
      })
      .strict(),
    { stackedHeight: null, sideWidth: null },
    `Size in pixels, ${DIFF_FILE_NAVIGATOR_SIZE_LIMITS.min} to ${DIFF_FILE_NAVIGATOR_SIZE_LIMITS.max}, of the changed-files navigator in diff views (a thread's Diff tab and the MR dashboard's Changes), as {"stackedHeight":H,"sideWidth":W}. stackedHeight applies when the navigator sits above the diff in a narrow view, sideWidth when it sits beside it. null uses the default: 18rem high, or 45% of the view up to 27rem wide. The view also keeps the navigator between 6rem and 70% of its height, or between 10rem and 60% of its width.`,
  ),
  "features.explored": defineUiPreference(
    uiPreferenceStringListSchema.transform((ids) => [...new Set(ids)]),
    [],
    "Features in What's in Pult marked explored, as <pluginId>/<featureId> such as pult-guide/snooze. Pult adds a feature when you mark it, use Show me, or first open the place it lives in; pult guide features done <id> and undone <id> change it from the CLI. [] marks every feature not explored.",
  ),
  "features.lastOpenedAt": defineUiPreference(
    z.iso.datetime({ offset: true }).nullable(),
    null,
    `When What's in Pult was last opened, as an ISO 8601 timestamp. Features whose since date is later count as New; null counts features from the last ${FEATURE_DEFAULT_NEW_WINDOW_DAYS} days as New. Opening the panel sets it to now.`,
  ),
  "features.showBadge": defineUiPreference(
    z.boolean(),
    true,
    "Whether the What's in Pult navigation entry shows a badge counting New features you have not explored.",
  ),
  "appearance.language": defineUiPreference(
    z.enum(INTERFACE_LANGUAGES),
    "en",
    "Interface language across windows and devices. English (en, default) or Russian (ru). Does not change the language of agent replies.",
  ),
  "appearance.interfaceFontSize": defineUiPreference(
    boundedIntegerSchema(APPEARANCE_FONT_SIZE_LIMITS.interface),
    APPEARANCE_FONT_SIZE_LIMITS.interface.default,
    "Interface font size in pixels, 12 to 20. Scales text, spacing, and controls across the app, except code, the terminal, and a prompt font size you set.",
  ),
  "appearance.codeFontSize": defineUiPreference(
    boundedIntegerSchema(APPEARANCE_FONT_SIZE_LIMITS.code),
    APPEARANCE_FONT_SIZE_LIMITS.code.default,
    "Font size in pixels, 10 to 18, for code blocks, diffs, and file previews.",
  ),
  "appearance.terminalFontSize": defineUiPreference(
    boundedIntegerSchema(APPEARANCE_FONT_SIZE_LIMITS.terminal),
    APPEARANCE_FONT_SIZE_LIMITS.terminal.default,
    "Terminal font size in pixels, 8 to 20. Open terminals resize right away.",
  ),
  "appearance.promptFontSize": defineUiPreference(
    boundedIntegerSchema(APPEARANCE_FONT_SIZE_LIMITS.prompt).nullable(),
    null,
    "Font size in pixels, 12 to 20, for the box you write prompts in; null follows the interface text size.",
  ),
  "appearance.interfaceFontFamily": defineUiPreference(
    appearanceFontFamilySchema,
    null,
    'Comma-separated font families for everything outside code and the terminal, such as Inter or "Helvetica Neue"; null or an empty string uses Pult\'s default.',
  ),
  "appearance.monoFontFamily": defineUiPreference(
    appearanceFontFamilySchema,
    null,
    "Comma-separated monospace font families for code blocks, diffs, file previews, and the terminal; null or an empty string uses Pult's default.",
  ),
  "appearance.promptFontFamily": defineUiPreference(
    appearanceFontFamilySchema,
    null,
    "Comma-separated font families for the box you write prompts in; null or an empty string uses the interface font.",
  ),
  "appearance.fontSmoothing": defineUiPreference(
    z.boolean(),
    false,
    "Whether text uses thinner grayscale smoothing on macOS instead of the system default.",
  ),
  "appearance.wrapCode": defineUiPreference(
    z.boolean(),
    false,
    "Whether code blocks, diffs, and file previews wrap long lines by default. A view's own wrap toggle still overrides it.",
  ),
  "appearance.chatWidth": defineUiPreference(
    z.enum(CHAT_WIDTHS),
    "narrow",
    "Widest that thread messages and the composer grow on large screens: narrow (760px), medium (1000px), or full (the whole pane).",
  ),
  "appearance.contrast": defineUiPreference(
    boundedIntegerSchema(APPEARANCE_CONTRAST_LIMITS).refine(
      (value) => value % APPEARANCE_CONTRAST_LIMITS.step === 0,
      `Contrast must be a multiple of ${APPEARANCE_CONTRAST_LIMITS.step}`,
    ),
    APPEARANCE_CONTRAST_LIMITS.default,
    "Contrast of fills, borders, and surfaces in percent, 50 to 200 in steps of 5. 100 keeps the palette as designed.",
  ),
  "appearance.panelAnimationMs": defineUiPreference(
    boundedIntegerSchema(APPEARANCE_PANEL_ANIMATION_LIMITS),
    APPEARANCE_PANEL_ANIMATION_LIMITS.default,
    "How long the sidebar and side panels take to open and close, in milliseconds from 0 (off) to 400.",
  ),
  "appearance.darkPalette": defineUiPreference(
    uiPreferenceStringSchema.nullable(),
    null,
    "Palette id used while the app is dark, such as nord or a custom palette name; null uses the main palette in both light and dark. Set the main palette with pult theme set.",
  ),
} as const satisfies Record<UiPreferenceKey, UiPreferenceDefinition>;

export type UiPreferenceValue<Key extends UiPreferenceKey> = z.infer<
  (typeof uiPreferenceDefinitions)[Key]["schema"]
>;
export type UiPreferenceValues = {
  [Key in UiPreferenceKey]: UiPreferenceValue<Key>;
};

export function getUiPreferenceDefault<Key extends UiPreferenceKey>(
  key: Key,
): UiPreferenceValue<Key> {
  return uiPreferenceDefinitions[key].defaultValue as UiPreferenceValue<Key>;
}

export const defaultUiPreferences: UiPreferenceValues = Object.fromEntries(
  UI_PREFERENCE_KEYS.map((key) => [key, getUiPreferenceDefault(key)]),
) as UiPreferenceValues;

export type UiPreferenceParseResult<Key extends UiPreferenceKey> =
  | { success: true; value: UiPreferenceValue<Key> }
  | { success: false; message: string };

export function parseUiPreferenceValue<Key extends UiPreferenceKey>(
  key: Key,
  value: unknown,
): UiPreferenceParseResult<Key> {
  const schema: z.ZodTypeAny = uiPreferenceDefinitions[key].schema;
  const parsed = schema.safeParse(value);
  if (parsed.success) {
    return { success: true, value: parsed.data as UiPreferenceValue<Key> };
  }
  return {
    success: false,
    message: parsed.error.issues.map((issue) => issue.message).join("; "),
  };
}

export function describeUiPreference(key: UiPreferenceKey): string {
  return uiPreferenceDefinitions[key].description;
}

export interface UiPreferenceEntry<
  Key extends UiPreferenceKey = UiPreferenceKey,
> {
  revision: number;
  value: UiPreferenceValue<Key>;
}

export type UiPreferenceEntries = {
  [Key in UiPreferenceKey]: UiPreferenceEntry<Key>;
};
