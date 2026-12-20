import { z } from "zod";

const STRING_MAX_LENGTH = 1_024;
const LIST_MAX_LENGTH = 10_000;

const listItemSchema = z.string().min(1).max(STRING_MAX_LENGTH);
const stringListSchema = z.array(listItemSchema).max(LIST_MAX_LENGTH);

export const organizationModeSchema = z.enum([
  "project",
  "chronological",
  "machine",
]);
export type OrganizationMode = z.infer<typeof organizationModeSchema>;

export const chronologicalSortSchema = z.enum([
  "updated",
  "created",
  "alpha",
  "none",
]);
export type ChronologicalSort = z.infer<typeof chronologicalSortSchema>;

export const sortDirectionSchema = z.enum([
  "default",
  "ascending",
  "descending",
]);
export type SortDirection = z.infer<typeof sortDirectionSchema>;

export const environmentGroupingSchema = z.union([
  z.literal("auto"),
  z.boolean(),
]);

export const rowMetadataPlacementSchema = z.enum(["below", "inline"]);
export type RowMetadataPlacement = z.infer<typeof rowMetadataPlacementSchema>;

export const THREAD_ROW_ACTION_LIMIT = 3;
const LEGACY_THREAD_ROW_ACTION_KEYS = {
  split: "pult--core/split",
  copyLink: "pult--core/copyLink",
  read: "pult--core/read",
  pin: "pult--core/pin",
  move: "thread-list/move",
  rename: "pult--core/rename",
  archive: "pult--core/archive",
} as const;
type LegacyThreadRowActionId = keyof typeof LEGACY_THREAD_ROW_ACTION_KEYS;
const LEGACY_CORE_KEY_PREFIX = "core/";

function isLegacyThreadRowActionId(
  value: string,
): value is LegacyThreadRowActionId {
  return Object.hasOwn(LEGACY_THREAD_ROW_ACTION_KEYS, value);
}

function migrateThreadRowActionKey(value: string): string {
  if (isLegacyThreadRowActionId(value)) {
    return LEGACY_THREAD_ROW_ACTION_KEYS[value];
  }
  return value.startsWith(LEGACY_CORE_KEY_PREFIX) ? `pult--${value}` : value;
}

export const threadRowActionKeySchema = z
  .string()
  .transform(migrateThreadRowActionKey)
  .pipe(
    z.string().regex(/^[^/\s]+\/[^/\s]+$/, {
      message: "Row actions are thread action keys: <owner>/<id>",
    }),
  );

const collapsibleSectionIdSchema = z.enum([
  "pinned",
  "threads",
  "archived",
  "needsYou",
  "working",
]);

const hiddenGroupsSchema = z
  .array(
    z.union([
      z.literal("threads"),
      listItemSchema.regex(/^(project|section|machine):\S+$/),
    ]),
  )
  .max(LIST_MAX_LENGTH)
  .transform((value) => [...new Set(value)]);

function definePreference<Schema extends z.ZodTypeAny>(
  schema: Schema,
  defaultValue: z.infer<Schema>,
  description: string,
  legacyKey: string | null,
) {
  return { schema, defaultValue, description, legacyKey };
}

export const preferenceDefinitions = {
  showProviderIcons: definePreference(
    z.boolean(),
    true,
    "Show each thread's agent provider icon before its title.",
    null,
  ),
  showRowMetadata: definePreference(
    z.boolean(),
    false,
    "Show plugin metadata, such as pull request status, on each thread row. The Git plugin's diff size follows showRowDiffStats instead.",
    null,
  ),
  showRowBranch: definePreference(
    z.boolean(),
    false,
    "Show each thread's git branch on its row.",
    null,
  ),
  showRowUpdatedAt: definePreference(
    z.boolean(),
    false,
    "Show how long ago each thread was updated on its row, such as 5m or 2d.",
    null,
  ),
  showRowDiffStats: definePreference(
    z.boolean(),
    false,
    "Show the lines added and removed in each thread's workspace on its row, from the Git plugin.",
    null,
  ),
  rowMetadataPlacement: definePreference(
    rowMetadataPlacementSchema,
    "below",
    "Where row metadata sits: below (a second line under the title) or inline (at the right of the title).",
    null,
  ),
  showEmptyProjects: definePreference(
    z.boolean(),
    true,
    "Show project groups that have no visible threads when organized by project.",
    null,
  ),
  queueFilter: definePreference(
    z.enum(["all", "waiting", "failed"]),
    "all",
    "Filter threads by queued work. Use all, waiting, or failed.",
    null,
  ),
  threadLifecycles: definePreference(
    z
      .array(z.enum(["active", "archived"]))
      .min(1)
      .max(2)
      .refine((value) => new Set(value).size === value.length),
    ["active", "archived"],
    "Thread lifecycles shown in the list: active, archived, or both. At least one is required.",
    null,
  ),
  organizationMode: definePreference(
    organizationModeSchema,
    "chronological",
    "How the list groups threads: by project, chronologically with custom sections, or by machine.",
    "sidebar.organizationMode",
  ),
  environmentGrouping: definePreference(
    environmentGroupingSchema,
    "auto",
    "Whether sibling threads sharing a worktree collapse into one row. auto groups them in every organization except chronological.",
    "sidebar.threadGrouping.environment",
  ),
  groupByReadStatus: definePreference(
    z.boolean(),
    false,
    "List threads that show an unread dot above the rest, keeping the selected sort within each group. The open thread keeps its place until another thread is opened.",
    null,
  ),
  chronologicalSort: definePreference(
    chronologicalSortSchema,
    "updated",
    "Sort field for the chronological organization.",
    "sidebar.chronologicalSort",
  ),
  sortDirection: definePreference(
    sortDirectionSchema,
    "default",
    "Sort direction; default keeps the field's natural direction.",
    "sidebar.sortDirection",
  ),
  sectionOrder: definePreference(
    stringListSchema,
    ["pinned", "projects", "threads"],
    "Top-level order when organized by project.",
    "sidebar.sectionOrder",
  ),
  manualSectionOrder: definePreference(
    stringListSchema,
    ["pinned", "sections", "threads"],
    "Top-level order when organized chronologically.",
    "sidebar.manualSectionOrder",
  ),
  machineSectionOrder: definePreference(
    stringListSchema,
    ["pinned", "machines", "threads"],
    "Top-level order when organized by machine.",
    "sidebar.machineSectionOrder",
  ),
  hiddenGroups: definePreference(
    hiddenGroupsSchema,
    [],
    "Groups moved into More: threads, project:<id>, section:<id>, or machine:<id>.",
    "sidebar.hiddenGroups",
  ),
  rowActions: definePreference(
    z
      .array(threadRowActionKeySchema)
      .max(LIST_MAX_LENGTH)
      .transform((value) => [...new Set(value)])
      .refine((value) => value.length <= THREAD_ROW_ACTION_LIMIT, {
        message: `Choose at most ${THREAD_ROW_ACTION_LIMIT} row actions`,
      }),
    ["pult--core/archive"],
    `Up to ${THREAD_ROW_ACTION_LIMIT} quick actions shown on a thread row's hover, left to right before its actions menu, as thread action keys: pult--core/split, pult--core/copyLink, pult--core/read, pult--core/pin, thread-list/move, pult--core/rename, pult--core/archive, or a plugin's <pluginId>/<actionId>. Bare legacy ids such as archive and core/<id> keys are accepted. An empty list shows only the menu.`,
    null,
  ),
  snoozedSectionExpanded: definePreference(
    z.boolean(),
    false,
    "Whether the Snoozed section is open. It starts collapsed; snoozed threads return to their groups when they wake.",
    null,
  ),
  collapsedSections: definePreference(
    z.array(collapsibleSectionIdSchema).max(LIST_MAX_LENGTH),
    [],
    "Sidebar sections (pinned, threads, archived, needsYou, working) that are collapsed.",
    null,
  ),
  collapsedProjects: definePreference(
    stringListSchema,
    [],
    "Project ids whose rows are collapsed.",
    null,
  ),
  collapsedThreads: definePreference(
    stringListSchema,
    [],
    "Thread ids whose child threads are collapsed.",
    null,
  ),
  collapsedEnvironments: definePreference(
    stringListSchema,
    [],
    "Environment ids whose rows are collapsed.",
    null,
  ),
  collapsedThreadSections: definePreference(
    stringListSchema,
    [],
    "Custom section ids that are collapsed.",
    null,
  ),
  collapsedMachines: definePreference(
    stringListSchema,
    [],
    "Machine ids whose rows are collapsed.",
    null,
  ),
} as const;

export type PreferenceKey = keyof typeof preferenceDefinitions;
export const PREFERENCE_KEYS = Object.keys(
  preferenceDefinitions,
) as PreferenceKey[];

export type PreferenceValue<Key extends PreferenceKey> = z.infer<
  (typeof preferenceDefinitions)[Key]["schema"]
>;
export type PreferenceValues = {
  [Key in PreferenceKey]: PreferenceValue<Key>;
};

export function isPreferenceKey(value: string): value is PreferenceKey {
  return Object.hasOwn(preferenceDefinitions, value);
}

export function getPreferenceDefault<Key extends PreferenceKey>(
  key: Key,
): PreferenceValue<Key> {
  return preferenceDefinitions[key].defaultValue as PreferenceValue<Key>;
}

export function defaultPreferences(): PreferenceValues {
  return Object.fromEntries(
    PREFERENCE_KEYS.map((key) => [key, getPreferenceDefault(key)]),
  ) as PreferenceValues;
}

export type PreferenceParseResult<Key extends PreferenceKey> =
  | { success: true; value: PreferenceValue<Key> }
  | { success: false; message: string };

export function parsePreferenceValue<Key extends PreferenceKey>(
  key: Key,
  value: unknown,
): PreferenceParseResult<Key> {
  const schema: z.ZodTypeAny = preferenceDefinitions[key].schema;
  const parsed = schema.safeParse(value);
  if (parsed.success) {
    return { success: true, value: parsed.data as PreferenceValue<Key> };
  }
  return {
    success: false,
    message: parsed.error.issues.map((issue) => issue.message).join("; "),
  };
}

export function parseStoredPreferenceValue<Key extends PreferenceKey>(
  key: Key,
  value: unknown,
): PreferenceParseResult<Key> {
  return parsePreferenceValue(
    key,
    key === "rowActions" ? knownRowActions(value) : value,
  );
}

function knownRowActions(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const known = value.flatMap((id) => {
    const parsed = threadRowActionKeySchema.safeParse(id);
    return parsed.success ? [parsed.data] : [];
  });
  return [...new Set(known)].slice(0, THREAD_ROW_ACTION_LIMIT);
}

export function describePreference(key: PreferenceKey): string {
  return preferenceDefinitions[key].description;
}

export const PREFERENCES_CHANGED_CHANNEL = "preferences";

export const preferencesChangedSignalSchema = z
  .object({
    key: z.enum(PREFERENCE_KEYS as [PreferenceKey, ...PreferenceKey[]]),
    value: z.unknown(),
    origin: z.string().nullable(),
  })
  .strict();
