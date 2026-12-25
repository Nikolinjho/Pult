import type { PluginKvStorage } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  DEFAULT_DISPLAY_SETTINGS,
  collapseOlderThanDaysSchema,
  confirmStagesSchema,
  hiddenStagesSchema,
  displaySettingsSchema,
  openCommentsSchema,
  refreshIntervalMinutesSchema,
  sourceConnectionSchema,
  sourceSchema,
  type DisplaySettings,
  type Source,
  type SourceConnection,
} from "../contract.js";

const CONFIG_KEY = "config";
const SOURCE_STATE_PREFIX = "source-state:";

export interface ApplicationOverride {
  showInDashboard: boolean;
  watchByDefault: boolean;
  startThreadOnWatch: boolean;
}

export interface ExtraPath {
  sourceId: string;
  projectPath: string;
}

export interface Config {
  sources: Source[];
  applications: Record<string, ApplicationOverride>;
  extraPaths: ExtraPath[];
  display: DisplaySettings;
}

export interface SourceState {
  connection: SourceConnection;
  viewer: { id: number; username: string } | null;
  lastSyncedAt: string | null;
}

const EMPTY_SOURCE_STATE: SourceState = {
  connection: { state: "unknown" },
  viewer: null,
  lastSyncedAt: null,
};

const storedConfigSchema = z.object({
  sources: z.array(z.unknown()).catch([]),
  applications: z.record(z.string(), z.unknown()).catch({}),
  extraPaths: z.array(z.unknown()).catch([]),
  display: z.record(z.string(), z.unknown()).catch({}),
});

const overrideSchema = z
  .object({
    showInDashboard: z.boolean(),
    watchByDefault: z.boolean(),
    startThreadOnWatch: z.boolean().default(false),
  })
  .strict();

const extraPathSchema = z
  .object({ sourceId: z.string().min(1), projectPath: z.string().min(1) })
  .strict();

const sourceStateSchema = z
  .object({
    connection: sourceConnectionSchema,
    viewer: z
      .object({ id: z.number().int(), username: z.string() })
      .strict()
      .nullable(),
    lastSyncedAt: z.string().datetime().nullable(),
  })
  .strict();

export function parseConfig(raw: unknown): Config {
  const stored = storedConfigSchema.safeParse(raw ?? {});
  if (!stored.success)
    return {
      sources: [],
      applications: {},
      extraPaths: [],
      display: { ...DEFAULT_DISPLAY_SETTINGS },
    };
  const sources = stored.data.sources.flatMap((entry) => {
    const parsed = sourceSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
  const sourceIds = new Set(sources.map((source) => source.id));
  const applications: Record<string, ApplicationOverride> = {};
  for (const [id, entry] of Object.entries(stored.data.applications)) {
    const parsed = overrideSchema.safeParse(entry);
    if (parsed.success) applications[id] = parsed.data;
  }
  const extraPaths = stored.data.extraPaths.flatMap((entry) => {
    const parsed = extraPathSchema.safeParse(entry);
    return parsed.success && sourceIds.has(parsed.data.sourceId)
      ? [parsed.data]
      : [];
  });
  const display = stored.data.display;
  const showOnThreadRows = z.boolean().safeParse(display.showOnThreadRows);
  const openComments = openCommentsSchema.safeParse(display.openComments);
  const refresh = refreshIntervalMinutesSchema.safeParse(
    display.refreshIntervalMinutes,
  );
  const hiddenStages = hiddenStagesSchema.safeParse(display.hiddenStages);
  const collapseOlderThanDays = collapseOlderThanDaysSchema.safeParse(
    display.collapseOlderThanDays,
  );
  const confirmStages = confirmStagesSchema.safeParse(display.confirmStages);
  return {
    sources,
    applications,
    extraPaths,
    display: displaySettingsSchema.parse({
      showOnThreadRows: showOnThreadRows.success
        ? showOnThreadRows.data
        : DEFAULT_DISPLAY_SETTINGS.showOnThreadRows,
      openComments: openComments.success
        ? openComments.data
        : DEFAULT_DISPLAY_SETTINGS.openComments,
      refreshIntervalMinutes: refresh.success
        ? refresh.data
        : DEFAULT_DISPLAY_SETTINGS.refreshIntervalMinutes,
      hiddenStages: hiddenStages.success
        ? hiddenStages.data
        : DEFAULT_DISPLAY_SETTINGS.hiddenStages,
      collapseOlderThanDays: collapseOlderThanDays.success
        ? collapseOlderThanDays.data
        : DEFAULT_DISPLAY_SETTINGS.collapseOlderThanDays,
      hideMerged: display.hideMerged === true,
      confirmStages: confirmStages.success
        ? confirmStages.data
        : DEFAULT_DISPLAY_SETTINGS.confirmStages,
    }),
  };
}

export interface ConfigStore {
  read(): Promise<Config>;
  update(change: (config: Config) => Config): Promise<Config>;
  sourceState(sourceId: string): Promise<SourceState>;
  setSourceState(
    sourceId: string,
    change: (state: SourceState) => SourceState,
  ): Promise<SourceState>;
  deleteSourceState(sourceId: string): Promise<void>;
}

export function createConfigStore(kv: PluginKvStorage): ConfigStore {
  let queue: Promise<unknown> = Promise.resolve();

  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  }

  async function read(): Promise<Config> {
    return parseConfig(await kv.get<unknown>(CONFIG_KEY));
  }

  async function sourceState(sourceId: string): Promise<SourceState> {
    const parsed = sourceStateSchema.safeParse(
      await kv.get<unknown>(`${SOURCE_STATE_PREFIX}${sourceId}`),
    );
    return parsed.success ? parsed.data : { ...EMPTY_SOURCE_STATE };
  }

  return {
    read,
    update(change) {
      return serialized(async () => {
        const next = change(await read());
        await kv.set(CONFIG_KEY, next);
        return next;
      });
    },
    sourceState,
    setSourceState(sourceId, change) {
      return serialized(async () => {
        const next = change(await sourceState(sourceId));
        await kv.set(`${SOURCE_STATE_PREFIX}${sourceId}`, next);
        return next;
      });
    },
    async deleteSourceState(sourceId) {
      await kv.delete(`${SOURCE_STATE_PREFIX}${sourceId}`);
    },
  };
}
