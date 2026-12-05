import { describe, expect, it } from "vitest";
import { ACTIVITY_COMMITS_MAX, ACTIVITY_REPLIES_MAX } from "../contract";
import { filterActivity } from "../merge-request-view";
import { buildActivity, parseSystemNote } from "./activity";
import type { GitlabDiscussion } from "./gitlab-api";

const WEB_URL = "https://gitlab.example.com/shop/storefront/-/merge_requests/7";

type Note = GitlabDiscussion["notes"][number];

function note(id: number, overrides: Partial<Note> = {}): Note {
  return {
    id,
    body: `note ${id}`,
    author: { username: `dev-${id}`, name: `Dev ${id}` },
    created_at: `2026-11-30T10:${String(id % 60).padStart(2, "0")}:00.000Z`,
    system: false,
    resolvable: false,
    resolved: false,
    position: null,
    ...overrides,
  };
}

function system(id: number, body: string, createdAt?: string): GitlabDiscussion {
  return {
    id: `sys-${id}`,
    notes: [
      note(id, {
        body,
        system: true,
        ...(createdAt === undefined ? {} : { created_at: createdAt }),
      }),
    ],
  };
}

describe("parseSystemNote", () => {
  it("разбирает добавленные коммиты: короткий SHA и заголовок", () => {
    expect(
      parseSystemNote(
        "added 2 commits\n\n<ul><li>a1b2c3d4e5f6a7b8 - Retry declined charges</li><li>0f9e8d7c6b5a - Escape &lt;b&gt; in titles</li></ul>\n\n[Compare with previous version](https://gitlab.example.com/compare)",
      ),
    ).toEqual({
      kind: "commits",
      text: "added 2 commits",
      commits: [
        { sha: "a1b2c3d4", title: "Retry declined charges" },
        { sha: "0f9e8d7c", title: "Escape <b> in titles" },
      ],
    });
  });

  it("сводит длинную серию коммитов в диапазон", () => {
    expect(
      parseSystemNote(
        "added 15 commits\n\n<ul><li>1111111122222222...3333333344444444 - 15 commits from branch <code>main</code></li></ul>",
      ).commits,
    ).toEqual([
      { sha: "11111111...33333333", title: "15 commits from branch main" },
    ]);
  });

  it("ограничивает число коммитов", () => {
    const items = Array.from(
      { length: ACTIVITY_COMMITS_MAX + 5 },
      (_, index) => `<li>${String(index).padStart(8, "a")} - Change ${index}</li>`,
    ).join("");
    expect(
      parseSystemNote(`added 55 commits\n\n<ul>${items}</ul>`).commits,
    ).toHaveLength(ACTIVITY_COMMITS_MAX);
  });

  it.each([
    ["approved this merge request", "approved"],
    ["unapproved this merge request", "unapproved"],
    ["requested changes", "unapproved"],
    ["marked this merge request as **draft**", "draft"],
    ["marked as a **Work In Progress**", "draft"],
    ["marked this merge request as **ready**", "ready"],
    ["unmarked as a **Work In Progress**", "ready"],
    ["merged", "merged"],
    ["closed", "closed"],
    ["reopened", "reopened"],
    ["changed the description", "description"],
    ["requested review from @dev-b and @dev-c", "reviewers"],
    ["removed review request for @dev-b", "reviewers"],
    ["assigned to @dev-a", "assignees"],
    ["unassigned @dev-a", "assignees"],
    ["changed target branch from `main` to `release`", "branch"],
    ["deleted the `feat/old` branch", "branch"],
    ["resolved all threads", "resolved"],
    ["added ~bug label", "other"],
    ["mentioned in commit abc12345", "other"],
  ] as const)("узнаёт «%s» как %s", (body, kind) => {
    expect(parseSystemNote(body).kind).toBe(kind);
  });

  it("убирает разметку правок из текста смены заголовка", () => {
    expect(
      parseSystemNote(
        "changed title from **{-Draft: -}Retry charges** to **Retry charges{+ safely+}**",
      ),
    ).toEqual({
      kind: "title",
      text: "changed title from Draft: Retry charges to Retry charges safely",
      commits: [],
    });
  });
});

describe("buildActivity", () => {
  it("складывает обсуждения и системные события по времени, ответы сворачивает в тред", () => {
    const entries = buildActivity(
      [
        {
          id: "disc-diff",
          notes: [
            note(5, {
              resolvable: true,
              resolved: true,
              position: { new_path: "src/retry.ts", new_line: 14 },
            }),
            note(6, { resolvable: true, resolved: true }),
            note(7, {
              system: true,
              body: "changed this line in version 2 of the diff",
            }),
          ],
        },
        system(3, "added 1 commit\n\n<ul><li>abcdef1234 - Start</li></ul>"),
        {
          id: "disc-general",
          notes: [note(9)],
        },
        system(12, "approved this merge request"),
      ],
      WEB_URL,
    );
    expect(entries.map((entry) => [entry.type, entry.id])).toEqual([
      ["event", "note_3"],
      ["comment", "disc-diff"],
      ["comment", "disc-general"],
      ["event", "note_12"],
    ]);
    const diff = entries[1]!;
    if (diff.type !== "comment") throw new Error("expected a comment");
    expect(diff).toMatchObject({
      createdAt: "2026-11-30T10:05:00.000Z",
      resolvable: true,
      resolved: true,
      repliesCount: 1,
      position: { path: "src/retry.ts", line: 14 },
      note: { id: 5, noteWebUrl: `${WEB_URL}#note_5` },
    });
    expect(diff.replies.map((reply) => reply.id)).toEqual([6]);
    const general = entries[2]!;
    expect(general).toMatchObject({ resolvable: false, resolved: false });
    expect(entries[3]).toMatchObject({
      kind: "approved",
      author: { username: "dev-12" },
      noteWebUrl: `${WEB_URL}#note_12`,
    });
  });

  it("неразрешённым считает тред, где хоть одна заметка не разрешена", () => {
    const [entry] = buildActivity(
      [
        {
          id: "disc",
          notes: [
            note(1, { resolvable: true, resolved: true }),
            note(2, { resolvable: true, resolved: false }),
          ],
        },
      ],
      WEB_URL,
    );
    expect(entry).toMatchObject({ resolvable: true, resolved: false });
  });

  it("ограничивает ответы, но сохраняет их общее число", () => {
    const [entry] = buildActivity(
      [
        {
          id: "long",
          notes: Array.from({ length: ACTIVITY_REPLIES_MAX + 6 }, (_, index) =>
            note(index + 1),
          ),
        },
      ],
      WEB_URL,
    );
    if (entry?.type !== "comment") throw new Error("expected a comment");
    expect(entry.replies).toHaveLength(ACTIVITY_REPLIES_MAX);
    expect(entry.repliesCount).toBe(ACTIVITY_REPLIES_MAX + 5);
  });

  it("при одинаковом времени держит порядок заметок", () => {
    const at = "2026-11-30T09:00:00.000Z";
    const entries = buildActivity(
      [system(21, "merged", at), system(20, "approved this merge request", at)],
      WEB_URL,
    );
    expect(entries.map((entry) => entry.id)).toEqual(["note_20", "note_21"]);
  });

  it("пропускает пустые обсуждения", () => {
    expect(buildActivity([{ id: "empty", notes: [] }], WEB_URL)).toEqual([]);
  });
});

describe("filterActivity", () => {
  it("оставляет только комментарии или только историю", () => {
    const entries = buildActivity(
      [system(1, "merged"), { id: "disc", notes: [note(2)] }],
      WEB_URL,
    );
    expect(filterActivity(entries, "comments").map((entry) => entry.id)).toEqual(
      ["disc"],
    );
    expect(filterActivity(entries, "history").map((entry) => entry.id)).toEqual([
      "note_1",
    ]);
    expect(filterActivity(entries, "all")).toHaveLength(2);
  });
});
