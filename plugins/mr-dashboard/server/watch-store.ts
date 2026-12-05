import type { PluginKvStorage } from "@pult/plugin-sdk";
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
