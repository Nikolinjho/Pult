import { describe, expect, it } from "vitest";
import type { CachedMergeRequest } from "./cache";
import type { DiscussionNote } from "./gitlab-api";
import { createThreadFinder, pickThreadForBranch } from "./thread-finder";
import {
  WATCH_EXCERPT_MAX_CHARS,
  WATCH_EXCERPT_MAX_LINES,
  WATCH_NOTE_BODY_MAX_CHARS,
  WATCH_NOTES_MAX,
  boundedExcerpt,
  renderWatchMessage,
} from "./watch-message";

const mergeRequest: CachedMergeRequest = {
  key: "src_a:shop/storefront!482",
  sourceId: "src_a",
  projectPath: "shop/storefront",
  iid: 482,
  webUrl: "https://gitlab.example.com/shop/storefront/-/merge_requests/482",
  title: "Payment: retry failed charges",
  description: "",
  author: { username: "dev-a", name: "Dev A" },
  state: "open",
  sourceBranch: "feat/payment-retry",
  targetBranch: "main",
  createdAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  relations: ["authored"],
  pipeline: null,
  hasConflicts: false,
  approvals: { given: 0, required: 0 },
  unresolvedDiscussions: 0,
  attention: [],
};

function note(id: number, body: string): DiscussionNote {
  return {
    id,
    discussionId: `disc-${id}`,
    author: { username: "dev-b", name: "Dev B" },
    body,
    createdAt: "2026-12-01T10:00:00.000Z",
    noteWebUrl: `${mergeRequest.webUrl}#note_${id}`,
    startsDiscussion: false,
    unresolved: true,
    position: null,
  };
}

describe("текст сообщения наблюдения", () => {
  it("ограничивает фрагмент лога по строкам и символам", () => {
    const many = Array.from({ length: 200 }, (_, index) => `step ${index}`);
    const excerpt = boundedExcerpt(`${many.join("\n")}\n\n`);
    expect(excerpt.split("\n")).toHaveLength(WATCH_EXCERPT_MAX_LINES);
    expect(excerpt.endsWith("step 199")).toBe(true);
    const wide = boundedExcerpt("x".repeat(WATCH_EXCERPT_MAX_CHARS * 3));
    expect(wide).toHaveLength(WATCH_EXCERPT_MAX_CHARS);
  });

  it("отмечает, что упали только задачи скрытых стадий", () => {
    const job = {
      id: 7,
      name: "deploy:staging",
      stage: "deploy",
      status: "failed" as const,
      durationSeconds: 12,
      webUrl: "https://gitlab.example.com/shop/storefront/-/jobs/7",
      allowFailure: false,
      environment: null,
    };
    const text = renderWatchMessage(mergeRequest, [
      {
        kind: "pipeline_failed",
        pipeline: {
          id: 906,
          status: "failed",
          webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/906",
        },
        failedJobs: [job],
        onlyHiddenStages: true,
        excerpt: null,
      },
    ]);
    expect(text).toContain(
      "Only jobs in stages hidden from the dashboard failed",
    );
    expect(text).toContain("- deploy:staging (deploy)");
  });

  it("не даёт логу с обратными кавычками сломать блок кода", () => {
    const text = renderWatchMessage(mergeRequest, [
      {
        kind: "pipeline_failed",
        pipeline: {
          id: 905,
          status: "failed",
          webUrl: "https://gitlab.example.com/shop/storefront/-/pipelines/905",
        },
        failedJobs: [],
        onlyHiddenStages: false,
        excerpt: {
          job: {
            id: 1,
            name: "docs",
            stage: "test",
            status: "failed",
            durationSeconds: 3,
            webUrl: "https://gitlab.example.com/shop/storefront/-/jobs/1",
            allowFailure: false,
            environment: null,
          },
          text: "```\nunclosed fence",
        },
      },
    ]);
    expect(text).toContain("````text\n```\nunclosed fence\n````");
  });

  it("обрезает длинные комментарии и показывает, сколько осталось", () => {
    const notes = Array.from({ length: WATCH_NOTES_MAX + 3 }, (_, index) =>
      note(100 + index, index === 0 ? "y".repeat(2_000) : `comment ${index}`),
    );
    const text = renderWatchMessage(mergeRequest, [{ kind: "notes", notes }]);
    expect(text).toContain(`${WATCH_NOTES_MAX + 3} new comments`);
    expect(text).toContain("- …and 3 more");
    expect(text).not.toContain("y".repeat(WATCH_NOTE_BODY_MAX_CHARS));
    expect(text).toContain(`${"y".repeat(WATCH_NOTE_BODY_MAX_CHARS - 1)}…`);
    expect(text).toContain("- @dev-b replied: ");
  });
});

describe("поиск треда на ветке MR", () => {
  const threads = [
    { id: "thr_a", branchName: "feat/x", parentThreadId: null, updatedAt: 1 },
    {
      id: "thr_b",
      branchName: "feat/x",
      parentThreadId: "thr_a",
      updatedAt: 9,
    },
    { id: "thr_c", branchName: "feat/x", parentThreadId: null, updatedAt: 5 },
    { id: "thr_d", branchName: "main", parentThreadId: null, updatedAt: 99 },
  ];

  it("предпочитает корневой тред с самым свежим обновлением", () => {
    expect(pickThreadForBranch(threads, "feat/x")).toBe("thr_c");
    expect(pickThreadForBranch(threads.slice(1, 2), "feat/x")).toBe("thr_b");
    expect(pickThreadForBranch(threads, "feat/y")).toBeNull();
  });

  it("кэширует список тредов проекта и повторяет запрос после ошибки", async () => {
    let now = 0;
    let calls = 0;
    let fail = true;
    const finder = createThreadFinder({
      now: () => now,
      ttlMs: 1_000,
      async listThreads() {
        calls += 1;
        if (fail) throw new Error("server unavailable");
        return threads;
      },
    });
    await expect(finder.find("proj", "feat/x")).rejects.toThrow(
      "server unavailable",
    );
    fail = false;
    expect(await finder.find("proj", "feat/x")).toBe("thr_c");
    expect(await finder.find("proj", "main")).toBe("thr_d");
    expect(calls).toBe(2);
    now = 2_000;
    await finder.find("proj", "feat/x");
    expect(calls).toBe(3);
  });
});
