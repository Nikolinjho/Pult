import type { PluginKvStorage } from "@pult/plugin-sdk";
import { z } from "zod";
import { watchStateSchema, type WatchState } from "../contract.js";

const WATCH_PREFIX = "watch:";

export const UNWATCHED: WatchState = {
  watching: false,
  threadId: null,
  updatedAt: null,
};

export interface WatchStore {
  get(key: string): Promise<WatchState>;
  getMany(keys: readonly string[]): Promise<Record<string, WatchState>>;
  set(
    key: string,
    state: { watching: boolean; threadId: string | null },
  ): Promise<WatchState>;
  listWatched(): Promise<{ key: string; state: WatchState }[]>;
}

export function createWatchStore(
  kv: PluginKvStorage,
  now: () => Date,
): WatchStore {
  async function get(key: string): Promise<WatchState> {
    const parsed = watchStateSchema.safeParse(
      await kv.get<unknown>(`${WATCH_PREFIX}${key}`),
    );
    return parsed.success ? parsed.data : UNWATCHED;
  }

  return {
    get,
    async getMany(keys) {
      const result: Record<string, WatchState> = {};
      for (const key of keys) result[key] = await get(key);
      return result;
    },
    async set(key, state) {
      const next: WatchState = {
        watching: state.watching,
        threadId: state.threadId,
        updatedAt: now().toISOString(),
      };
      await kv.set(`${WATCH_PREFIX}${key}`, next);
      return next;
    },
    async listWatched() {
      const keys = await kv.list(WATCH_PREFIX);
      const watched: { key: string; state: WatchState }[] = [];
      for (const storageKey of keys) {
        const key = storageKey.slice(WATCH_PREFIX.length);
        const state = await get(key);
        if (state.watching) watched.push({ key, state });
      }
      return watched;
    },
  };
}

const STARTED_PREFIX = "watch-started:";

const startedThreadSchema = z
  .object({
    threadId: z.string().min(1),
    archiveWhenIdle: z.boolean(),
    attempts: z.number().int().nonnegative().default(0),
    requestedByWatch: z.boolean().default(false),
  })
  .strict();
export type StartedThread = z.infer<typeof startedThreadSchema>;

export interface StartedThreadStore {
  get(key: string): Promise<StartedThread | null>;
  set(key: string, started: StartedThread): Promise<void>;
  delete(key: string): Promise<void>;
  list(): Promise<{ key: string; started: StartedThread }[]>;
}

export function createStartedThreadStore(
  kv: PluginKvStorage,
): StartedThreadStore {
  async function get(key: string): Promise<StartedThread | null> {
    const parsed = startedThreadSchema.safeParse(
      await kv.get<unknown>(`${STARTED_PREFIX}${key}`),
    );
    return parsed.success ? parsed.data : null;
  }
  return {
    get,
    async set(key, started) {
      await kv.set(`${STARTED_PREFIX}${key}`, started);
    },
    async delete(key) {
      await kv.delete(`${STARTED_PREFIX}${key}`);
    },
    async list() {
      const entries: { key: string; started: StartedThread }[] = [];
      for (const storageKey of await kv.list(STARTED_PREFIX)) {
        const key = storageKey.slice(STARTED_PREFIX.length);
        const started = await get(key);
        if (started !== null) entries.push({ key, started });
      }
      return entries;
    },
  };
}

const FACTS_PREFIX = "watch-facts:";

const watchFactsSchema = z
  .object({
    lastFailedPipelineId: z.number().int().positive().nullable(),
    lastNoteId: z.number().int().nonnegative(),
    notesCheckedFor: z.string().nullable(),
    hasConflicts: z.boolean(),
    merged: z.boolean(),
    readyToMerge: z.boolean().nullable().default(null),
  })
  .strict();
export type WatchFacts = z.infer<typeof watchFactsSchema>;

export interface WatchFactsStore {
  get(key: string): Promise<WatchFacts | null>;
  set(key: string, facts: WatchFacts): Promise<void>;
  delete(key: string): Promise<void>;
}

export function createWatchFactsStore(kv: PluginKvStorage): WatchFactsStore {
  return {
    async get(key) {
      const parsed = watchFactsSchema.safeParse(
        await kv.get<unknown>(`${FACTS_PREFIX}${key}`),
      );
      return parsed.success ? parsed.data : null;
    },
    async set(key, facts) {
      await kv.set(`${FACTS_PREFIX}${key}`, facts);
    },
    async delete(key) {
      await kv.delete(`${FACTS_PREFIX}${key}`);
    },
  };
}
