import { describe, expect, it, vi } from "vitest";
import {
  runCommand,
  setupCommandOutputTestEnvironment,
  stubServerApi,
} from "../helpers/command-output-harness.js";
import type { CommandRegistrar } from "../helpers/command-output-harness.js";
import { registerThreadCommands } from "../../commands/thread/index.js";
import { parseSinceOption } from "../../commands/thread/history-search.js";

const NOW = Date.parse("2026-12-01T12:00:00Z");

function searchResponse(kind: "ready" | "unavailable") {
  return {
    semantic:
      kind === "ready"
        ? { kind, serviceName: "Vectors" }
        : { kind, message: "No AI service can embed text" },
    results: [
      {
        thread: {
          id: "thr_header",
          projectId: "proj_shop",
          providerId: "agent-one",
          title: "Sticky header on scroll",
          titleFallback: null,
          archivedAt: null,
          updatedAt: NOW - 3_600_000,
        },
        sourceKind: "assistant_message",
        sourceSeq: 42,
        messageAt: NOW - 2 * 86_400_000,
        snippet: { text: "switched to position: sticky", highlightRanges: [] },
        score: 0.91,
        semanticScore: 0.93,
        keywordMatch: false,
      },
    ],
    stats: { scannedChunks: 12, scanCapped: false, durationMs: 3 },
  };
}

function output(): string {
  return vi
    .mocked(console.log)
    .mock.calls.map((args) => args.join(" "))
    .join("\n");
}

describe("pult thread search --semantic", () => {
  setupCommandOutputTestEnvironment();
  const register: CommandRegistrar = (program) =>
    registerThreadCommands(program, () => "http://server");

  it("передаёт фильтры на сервер и печатает результаты с процентом совпадения", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    try {
      const post = vi.fn(async () => searchResponse("ready"));
      stubServerApi({
        "v1.threads.semantic-search.$post": post,
        "v1.projects.$get": vi.fn(async () => [{ id: "proj_shop", name: "storefront" }]),
      });

      await runCommand(
        ["thread", "search", "where we fixed the header", "--semantic", "--project", "proj_shop", "--agent", "agent-one", "--since", "7d", "--no-archived", "--limit", "5"],
        register,
      );

      expect(post).toHaveBeenCalledWith(
        {
          json: {
            query: "where we fixed the header",
            projectIds: ["proj_shop"],
            providerIds: ["agent-one"],
            since: NOW - 7 * 86_400_000,
            includeArchived: false,
            limit: 5,
          },
        },
      );
      expect(output()).toContain("91%  Sticky header on scroll  (thr_header)");
      const date = new Date(NOW - 2 * 86_400_000).toLocaleDateString();
      expect(output()).toContain(`storefront · ${date} · 2d ago · agent-one`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("предупреждает, когда поиск по смыслу недоступен", async () => {
    stubServerApi({
      "v1.threads.semantic-search.$post": vi.fn(async () => searchResponse("unavailable")),
      "v1.projects.$get": vi.fn(async () => []),
    });

    await runCommand(["thread", "search", "header", "--semantic"], register);

    expect(output()).toContain("Keyword matches only: No AI service can embed text");
  });

  it("отклоняет фильтры без --semantic", async () => {
    stubServerApi({});
    await expect(
      runCommand(["thread", "search", "header", "--since", "7d"], register),
    ).rejects.toThrow();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("need --semantic"),
    );
  });

  it("печатает покрытие индекса по проектам", async () => {
    stubServerApi({
      "v1.threads.semantic-index.$get": vi.fn(async () => ({
        semantic: { kind: "ready", serviceName: "Vectors" },
        lastError: null,
        lastIndexedAt: NOW,
        totalMessages: 30,
        indexedMessages: 12,
        projects: [{ projectId: "proj_shop", totalMessages: 30, indexedMessages: 12 }],
      })),
      "v1.projects.$get": vi.fn(async () => [{ id: "proj_shop", name: "storefront" }]),
    });

    await runCommand(["thread", "search-index"], register);

    expect(output()).toContain("Indexed 12 of 30 messages");
    expect(output()).toContain("storefront: 12/30");
  });
});

describe("разбор --since", () => {
  it("понимает длительности и даты", () => {
    expect(parseSinceOption("30m", NOW)).toBe(NOW - 30 * 60_000);
    expect(parseSinceOption("2w", NOW)).toBe(NOW - 14 * 86_400_000);
    expect(parseSinceOption("2026-11-01", NOW)).toBe(Date.parse("2026-11-01"));
  });

  it("отклоняет непонятные значения", () => {
    expect(() => parseSinceOption("yesterday", NOW)).toThrow(/--since takes/u);
    expect(() => parseSinceOption("0d", NOW)).toThrow(/--since takes/u);
  });
});
