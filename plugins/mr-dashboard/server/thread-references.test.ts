import { describe, expect, it } from "vitest";
import { threadMergeRequestKeys } from "./thread-references.js";
import {
  orderThreadMergeRequests,
  repositoryTargets,
} from "./thread-merge-requests.js";

const SOURCES = [
  { id: "src_a", host: "https://git.example.test" },
  { id: "src_b", host: "https://code.example.test/gitlab" },
];

const url = "https://code.example.test/gitlab/shop/site/-/merge_requests/7";

describe("привязка MR к треду", () => {
  it.each([
    { type: "agentMessage", text: `Проверил ${url}` },
    { type: "toolCall", tool: "list_merge_requests", result: { web_url: url } },
    {
      type: "commandExecution",
      command: "glab mr list",
      aggregatedOutput: url,
    },
    {
      type: "commandExecution",
      command: "echo glab mr create",
      aggregatedOutput: url,
    },
    {
      type: "commandExecution",
      command: "glab mr create",
      aggregatedOutput: url,
      exitCode: 1,
    },
    {
      type: "commandExecution",
      command: "glab mr create || glab mr list",
      aggregatedOutput: url,
    },
  ])("пропускает ссылку из события %j", (item) => {
    expect(
      threadMergeRequestKeys(
        "item/completed",
        {
          item: { status: "completed", exitCode: 0, ...item },
        },
        SOURCES,
      ),
    ).toEqual([]);
  });

  it("связывает MR из успешного создания со своим источником", () => {
    expect(
      threadMergeRequestKeys(
        "item/completed",
        {
          item: {
            type: "commandExecution",
            command: "glab mr create --fill",
            status: "completed",
            exitCode: 0,
            aggregatedOutput: `Creating merge request\n${url}\n`,
          },
        },
        SOURCES,
      ),
    ).toEqual(["src_b:shop/site!7"]);
  });

  it("использует MR, выбранный пользователем через меню упоминаний", () => {
    const input = [
      {
        type: "text",
        text: `Посмотри ${url} и !44`,
        mentions: [
          {
            resource: {
              kind: "plugin",
              pluginId: "pult--mr-dashboard",
              itemId: "src_b:shop/site!7",
            },
          },
        ],
      },
    ];
    expect(
      threadMergeRequestKeys(
        "client/turn/requested",
        { initiator: "user", input },
        SOURCES,
      ),
    ).toEqual(["src_b:shop/site!7"]);
    expect(
      threadMergeRequestKeys(
        "client/turn/requested",
        { initiator: "system", input },
        SOURCES,
      ),
    ).toEqual([]);
    expect(
      threadMergeRequestKeys(
        "client/turn/requested",
        {
          initiator: "user",
          input: [{ type: "text", text: input[0]!.text }],
        },
        SOURCES,
      ),
    ).toEqual([]);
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

  it("открытые и черновики идут первыми, затем влитые и закрытые, новые выше", () => {
    const entry = (
      state: "open" | "draft" | "merged" | "closed",
      updatedAt: string,
    ) => ({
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
