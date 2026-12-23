import { describe, expect, it } from "vitest";
import {
  automaticHostLimit,
  automaticPushLimit,
  commitGlobalLimitDraft,
  commitHostLimitDraft,
  resolvePushLimit,
} from "./limits.js";

const GIB = 1024 ** 3;

describe("автоматические лимиты", () => {
  it.each([
    { cores: 8, memory: 8, threads: 1, pushes: 1 },
    { cores: 8, memory: 16, threads: 4, pushes: 1 },
    { cores: 8, memory: 24, threads: 8, pushes: 2 },
    { cores: 18, memory: 48, threads: 18, pushes: 5 },
  ])(
    "на $cores ядрах и $memory ГБ разрешает тредов: $threads, push: $pushes",
    ({ cores, memory, threads, pushes }) => {
      const capacity = {
        availableParallelism: cores,
        totalMemoryBytes: memory * GIB,
      };
      expect(automaticHostLimit(capacity)).toBe(threads);
      expect(automaticPushLimit(capacity)).toBe(pushes);
    },
  );

  it("считает треды по ядрам, пока память машины неизвестна", () => {
    const capacity = { availableParallelism: 8, totalMemoryBytes: null };
    expect(automaticHostLimit(capacity)).toBe(8);
    expect(automaticPushLimit(capacity)).toBe(1);
  });

  it("отличает выключенную очередь от числа и авторежима", () => {
    const limits = [
      { hostId: "host-a", limit: "off" as const },
      { hostId: "host-b", limit: 3 },
    ];
    expect(resolvePushLimit(limits, "host-a", null).effective).toBeNull();
    expect(resolvePushLimit(limits, "host-b", null).effective).toBe(3);
    expect(resolvePushLimit(limits, "host-c", null)).toEqual({
      setting: "auto",
      automatic: 1,
      effective: 1,
    });
  });
});

describe("commitGlobalLimitDraft", () => {
  const configuration = { globalLimit: null, hostOverrides: [] };

  it.each(["1.5", "-1", "10001", "abc"])("rejects %j", (draft) => {
    expect(commitGlobalLimitDraft(configuration, draft)).toEqual({
      kind: "invalid",
    });
  });

  it("saves a whole-number limit", () => {
    expect(commitGlobalLimitDraft(configuration, " 3 ")).toEqual({
      kind: "changed",
      configuration: { globalLimit: 3, hostOverrides: [] },
    });
  });

  it("skips a save when the limit did not change", () => {
    expect(commitGlobalLimitDraft(configuration, "")).toEqual({
      kind: "unchanged",
    });
    expect(
      commitGlobalLimitDraft({ globalLimit: 4, hostOverrides: [] }, "4"),
    ).toEqual({ kind: "unchanged" });
  });
});

describe("commitHostLimitDraft", () => {
  const configuration = {
    globalLimit: 3,
    hostOverrides: [
      { hostId: "host-a", limit: 2 },
      { hostId: "host-b", limit: 5 },
    ],
  };

  it("rejects an invalid number", () => {
    expect(commitHostLimitDraft(configuration, "host-a", "2.5")).toEqual({
      kind: "invalid",
    });
  });

  it("adds an override for a host on Auto", () => {
    expect(commitHostLimitDraft(configuration, "host-c", "1")).toEqual({
      kind: "changed",
      configuration: {
        globalLimit: 3,
        hostOverrides: [
          { hostId: "host-a", limit: 2 },
          { hostId: "host-b", limit: 5 },
          { hostId: "host-c", limit: 1 },
        ],
      },
    });
  });

  it("replaces a host's existing override", () => {
    expect(commitHostLimitDraft(configuration, "host-a", "6")).toEqual({
      kind: "changed",
      configuration: {
        globalLimit: 3,
        hostOverrides: [
          { hostId: "host-b", limit: 5 },
          { hostId: "host-a", limit: 6 },
        ],
      },
    });
  });

  it("returns a host to Auto when its override is cleared", () => {
    expect(commitHostLimitDraft(configuration, "host-a", "")).toEqual({
      kind: "changed",
      configuration: {
        globalLimit: 3,
        hostOverrides: [{ hostId: "host-b", limit: 5 }],
      },
    });
  });

  it("skips a save when the override did not change", () => {
    expect(commitHostLimitDraft(configuration, "host-a", "2")).toEqual({
      kind: "unchanged",
    });
    expect(commitHostLimitDraft(configuration, "host-c", "")).toEqual({
      kind: "unchanged",
    });
  });
});
