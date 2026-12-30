import { describe, expect, it } from "vitest";
import type { PluginKvStorage } from "@pult/plugin-sdk";
import { createWatchFactsStore } from "./watch-store";

function memoryKv(): PluginKvStorage {
  const values = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => values.get(key) as T | undefined,
    set: async (key: string, value: unknown) => {
      values.set(key, value);
    },
    delete: async (key: string) => {
      values.delete(key);
    },
    list: async (prefix = "") =>
      [...values.keys()].filter((key) => key.startsWith(prefix)),
  } as PluginKvStorage;
}

describe("факты наблюдения", () => {
  it("читает факты прежней версии и считает готовность к мержу неизвестной", async () => {
    const kv = memoryKv();
    const earlier = {
      lastFailedPipelineId: 905,
      lastNoteId: 41,
      notesCheckedFor: "2026-12-01T10:00:00.000Z",
      hasConflicts: false,
      merged: false,
    };
    await kv.set("watch-facts:src_a:shop/storefront!482", earlier);
    expect(
      await createWatchFactsStore(kv).get("src_a:shop/storefront!482"),
    ).toEqual({ ...earlier, readyToMerge: null });
  });
});
