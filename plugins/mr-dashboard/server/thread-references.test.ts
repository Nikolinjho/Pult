import { describe, expect, it } from "vitest";
import {
  completedItemText,
  parseMergeRequestReferences,
} from "./thread-references.js";
import {
  mergeReferences,
  orderThreadMergeRequests,
  repositoryTargets,
  resolveReferenceKeys,
} from "./thread-merge-requests.js";

const SOURCES = [
  { id: "src_a", host: "https://git.example.test" },
  { id: "src_b", host: "https://code.example.test/gitlab" },
];

describe("ссылки на MR в тексте треда", () => {
  it("разбирает URL, полные ссылки и короткие !iid без повторов", () => {
    const text = [
      "Created https://git.example.test/team/ledger/-/merge_requests/12",
      "see https://git.example.test/team/ledger/-/merge_requests/12/diffs again",
      "and https://code.example.test/gitlab/shop/site/-/merge_requests/7.",
      "Earlier: team/ledger!3 and !44, not a!5 or x!=1 or https://other.test/a/b/-/merge_requests/9",
    ].join("\n");
    expect(parseMergeRequestReferences(text, SOURCES)).toEqual([
      { kind: "project", sourceId: "src_a", projectPath: "team/ledger", iid: 12 },
      { kind: "project", sourceId: "src_b", projectPath: "shop/site", iid: 7 },
      { kind: "project", sourceId: null, projectPath: "team/ledger", iid: 3 },
      { kind: "bare", iid: 44 },
    ]);
  });

  it("не считает ссылкой путь внутри URL и вложенные группы разбирает целиком", () => {
    expect(
      parseMergeRequestReferences(
        "https://git.example.test/org/sub/app/-/merge_requests/5",
        SOURCES,
      ),
    ).toEqual([
      { kind: "project", sourceId: "src_a", projectPath: "org/sub/app", iid: 5 },
    ]);
  });

  it("берёт текст только из сообщений агента, команд и вызовов инструментов", () => {
    expect(
      completedItemText({
        type: "commandExecution",
        command: "glab mr create",
        aggregatedOutput: "https://git.example.test/a/b/-/merge_requests/1",
      }),
    ).toContain("merge_requests/1");
    expect(
      completedItemText({ type: "toolCall", result: { web_url: "u" } }),
    ).toContain('"web_url":"u"');
    expect(completedItemText({ type: "reasoning", content: ["!4"] })).toBe("");
    expect(completedItemText(null)).toBe("");
  });
});

describe("сопоставление ссылок с проектами", () => {
  const applications = [
    { sourceId: "src_a", projectPath: "team/ledger" },
    { sourceId: "src_b", projectPath: "shop/site" },
  ];

  it("короткий !iid относится к единственному проекту треда, иначе пропускается", () => {
    const bare = [{ kind: "bare" as const, iid: 44 }];
    expect(
      resolveReferenceKeys(bare, applications, SOURCES, [
        { sourceId: "src_a", projectPath: "team/ledger" },
      ]),
    ).toEqual(["src_a:team/ledger!44"]);
    expect(resolveReferenceKeys(bare, applications, SOURCES, applications)).toEqual([]);
  });

  it("полная ссылка находит источник по приложению", () => {
    expect(
      resolveReferenceKeys(
        [
          { kind: "project", sourceId: null, projectPath: "Shop/Site", iid: 2 },
          { kind: "project", sourceId: null, projectPath: "nobody/knows", iid: 2 },
        ],
        applications,
        SOURCES,
        [],
      ),
    ).toEqual(["src_b:shop/site!2"]);
  });

  it("удалённый адрес репозитория даёт проект своего источника", () => {
    expect(
      repositoryTargets(
        {
          path: "/work/site",
          branch: "feat/x",
          remoteUrls: [
            "git@code.example.test:gitlab/shop/site.git",
            "https://git.example.test/team/ledger.git",
            "git@elsewhere.test:x/y.git",
          ],
        },
        SOURCES,
      ),
    ).toEqual([
      { sourceId: "src_b", projectPath: "shop/site" },
      { sourceId: "src_a", projectPath: "team/ledger" },
    ]);
  });

  it("новые ссылки перемещаются в конец и список ограничен", () => {
    const many = Array.from({ length: 60 }, (_, index) => ({
      kind: "bare" as const,
      iid: index + 1,
    }));
    const merged = mergeReferences(many.slice(0, 10), [
      ...many.slice(10),
      { kind: "bare", iid: 1 },
    ]);
    expect(merged).toHaveLength(50);
    expect(merged.at(-1)).toEqual({ kind: "bare", iid: 1 });
  });

  it("открытые и черновики идут первыми, затем влитые и закрытые, новые выше", () => {
    const entry = (state: "open" | "draft" | "merged" | "closed", updatedAt: string) => ({
      mergeRequest: { state, updatedAt },
    });
    expect(
      orderThreadMergeRequests([
        entry("closed", "2026-12-05T00:00:00Z"),
        entry("merged", "2026-12-01T00:00:00Z"),
        entry("open", "2026-11-01T00:00:00Z"),
        entry("draft", "2026-12-02T00:00:00Z"),
      ]).map((item) => item.mergeRequest.state),
    ).toEqual(["draft", "open", "merged", "closed"]);
  });
});
