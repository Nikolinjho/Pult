import { describe, expect, it, vi } from "vitest";
import {
  EMPTY_THREAD_DIFF_SELECTION,
  createThreadDiffSelectionStore,
  parseThreadDiffSelection,
} from "./thread-diff-selection.js";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("общий выбор диффа треда", () => {
  it("без сохранённого выбора отдаёт пустой выбор локальных изменений", () => {
    const store = createThreadDiffSelectionStore(() => memoryStorage());
    expect(store.get("thread-a")).toEqual(EMPTY_THREAD_DIFF_SELECTION);
  });

  it("запоминает выбор для треда и переживает новый экземпляр хранилища", () => {
    const storage = memoryStorage();
    const first = createThreadDiffSelectionStore(() => storage);
    first.set("thread-a", {
      repositoryPath: "/work/alpha",
      mergeRequestKey: "src:group/alpha!3",
      view: "merge_request",
    });
    const second = createThreadDiffSelectionStore(() => storage);
    expect(second.get("thread-a")).toEqual({
      repositoryPath: "/work/alpha",
      mergeRequestKey: "src:group/alpha!3",
      view: "merge_request",
    });
    expect(second.get("thread-b")).toEqual(EMPTY_THREAD_DIFF_SELECTION);
  });

  it("уведомляет подписчиков только при изменении выбора", () => {
    const store = createThreadDiffSelectionStore(() => null);
    const listener = vi.fn();
    store.subscribe(listener);
    const selection = {
      repositoryPath: "/work/alpha",
      mergeRequestKey: null,
      view: "local" as const,
    };
    store.set("thread-a", selection);
    store.set("thread-a", { ...selection });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get("thread-a")).toEqual(selection);
  });

  it("работает, когда хранилище браузера бросает исключения", () => {
    const store = createThreadDiffSelectionStore(() => ({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    }));
    const listener = vi.fn();
    store.subscribe(listener);
    store.set("thread-a", {
      repositoryPath: null,
      mergeRequestKey: "src:group/alpha!3",
      view: "merge_request",
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get("thread-a").mergeRequestKey).toBe("src:group/alpha!3");
  });

  it("отбрасывает испорченные сохранённые значения", () => {
    expect(parseThreadDiffSelection("{")).toEqual(EMPTY_THREAD_DIFF_SELECTION);
    expect(
      parseThreadDiffSelection(
        JSON.stringify({ repositoryPath: 5, mergeRequestKey: "", view: "x" }),
      ),
    ).toEqual(EMPTY_THREAD_DIFF_SELECTION);
  });
});
