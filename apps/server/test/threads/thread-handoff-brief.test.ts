import { describe, expect, it } from "vitest";
import {
  buildThreadHandoffBrief,
  extractHandoffOpenQuestions,
  HANDOFF_BRIEF_RECENT_MESSAGES,
  selectHandoffBriefMessages,
  type ThreadHandoffBriefInput,
  type ThreadHandoffBriefMessage,
} from "../../src/services/threads/thread-handoff-brief.js";

function briefInput(
  overrides: Partial<ThreadHandoffBriefInput> = {},
): ThreadHandoffBriefInput {
  return {
    sourceThread: {
      id: "thr_source",
      projectId: "prj_sample",
      title: "Parser cleanup",
    },
    sourceProviderName: "Codex",
    sourceModel: "gpt-sample",
    messages: [
      { role: "user", text: "Split the parser module" },
      { role: "assistant", text: "Done. Should the old export stay?" },
    ],
    changes: null,
    lastCommand: null,
    sourceWorkspacePath: null,
    ...overrides,
  };
}

describe("buildThreadHandoffBrief", () => {
  it("начинается со ссылки на исходный поток и отмечает её упоминанием", () => {
    const brief = buildThreadHandoffBrief(briefInput());

    expect(brief.text.startsWith("Continue the work from @thread:thr_source"))
      .toBe(true);
    expect(brief.text).toContain("which ran in Codex (gpt-sample)");
    const [mention] = brief.mentions;
    expect(mention).toBeDefined();
    expect(brief.text.slice(mention?.start, mention?.end)).toBe(
      "@thread:thr_source",
    );
    expect(mention?.resource).toEqual({
      kind: "thread",
      projectId: "prj_sample",
      threadId: "thr_source",
      label: "Parser cleanup",
    });
  });

  it("включает переписку, открытые вопросы, изменения и последнюю команду", () => {
    const brief = buildThreadHandoffBrief(
      briefInput({
        changes: {
          kind: "changed",
          shortstat: "2 files changed, 5 insertions(+)",
          files: ["M src/parser.ts", "A src/tokenizer.ts"],
          truncated: false,
        },
        lastCommand: {
          command: "pnpm test",
          exitCode: 1,
          output: "\u001b[31mFAIL\u001b[0m parser.test.ts\n",
        },
      }),
    );

    expect(brief.text).toContain("## Conversation so far");
    expect(brief.text).toContain("**User:**\n> Split the parser module");
    expect(brief.text).toContain("**Codex:**\n> Done. Should the old export stay?");
    expect(brief.text).toContain("## Open questions\n\n- Should the old export stay?");
    expect(brief.text).toContain("Uncommitted: 2 files changed, 5 insertions(+)");
    expect(brief.text).toContain("M src/parser.ts\nA src/tokenizer.ts");
    expect(brief.text).toContain("`pnpm test` exited with 1");
    expect(brief.text).toContain("FAIL parser.test.ts");
    expect(brief.text).not.toContain("\u001b[31m");
  });

  it("сообщает о чистом рабочем дереве и пропускает неизвестные изменения", () => {
    expect(
      buildThreadHandoffBrief(briefInput({ changes: { kind: "clean" } })).text,
    ).toContain("No uncommitted changes.");
    expect(buildThreadHandoffBrief(briefInput()).text).not.toContain(
      "## Files changed",
    );
  });

  it("предупреждает о новом worktree и пути исходного окружения", () => {
    const brief = buildThreadHandoffBrief(
      briefInput({ sourceWorkspacePath: "/work/sample" }),
    );
    expect(brief.text).toContain("You are in a fresh worktree");
    expect(brief.text).toContain("`/work/sample`");
  });

  it("обрезает длинный вывод команды до хвоста", () => {
    const output = Array.from({ length: 200 }, (_, index) => `line ${index}`)
      .join("\n");
    const brief = buildThreadHandoffBrief(
      briefInput({
        lastCommand: { command: "make", exitCode: 0, output },
      }),
    );
    expect(brief.text).toContain("line 199");
    expect(brief.text).not.toContain("line 100\n");
    expect(brief.text).toContain("[…]\nline 160");
  });

  it("не ломает блок кода, когда вывод сам содержит тройные кавычки", () => {
    const brief = buildThreadHandoffBrief(
      briefInput({
        lastCommand: { command: "cat notes.md", exitCode: 0, output: "```ts\nx\n```" },
      }),
    );
    expect(brief.text).toContain("````\n```ts\nx\n```\n````");
  });

  it("считает только содержательные сообщения в сводке и пропусках", () => {
    const brief = buildThreadHandoffBrief(
      briefInput({
        messages: [
          { role: "user", text: " " },
          { role: "user", text: "First task" },
          ...Array.from({ length: 20 }, (_, index) => ({
            role: "assistant" as const,
            text: `Reply #${index}.`,
          })),
        ],
      }),
    );
    expect(brief).toMatchObject({
      includedMessages: 9,
      omittedMessages: 12,
      hasSeparateFirstRequest: true,
    });
    expect(brief.text).toContain("First task");
    expect(brief.text).toContain("12 earlier messages omitted");
    expect(brief.text).not.toContain("Reply #11.");
    expect(brief.text).toContain("Reply #12.");
    expect(brief.text).toContain("Reply #19.");
  });

  it("не дублирует первый запрос из последних сообщений", () => {
    const brief = buildThreadHandoffBrief(
      briefInput({
        messages: Array.from({ length: 10 }, (_, index) => ({
          role: index === 2 ? "user" : "assistant",
          text: `Entry #${index}.`,
        })),
      }),
    );
    expect(brief).toMatchObject({
      includedMessages: 8,
      omittedMessages: 2,
      hasSeparateFirstRequest: false,
    });
    expect(brief.text).toMatch(/2 earlier messages omitted\._\n\n\*\*User:/);
    expect(brief.text.match(/Entry #2\./g)).toHaveLength(1);
  });

  it("показывает пропуски без запроса и нулевой счётчик без переписки", () => {
    const messages = Array.from({ length: 10 }, () => ({
      role: "assistant" as const,
      text: "Reply",
    }));
    expect(buildThreadHandoffBrief(briefInput({ messages }))).toMatchObject({
      includedMessages: 8,
      omittedMessages: 2,
      hasSeparateFirstRequest: false,
      text: expect.stringContaining("2 earlier messages omitted"),
    });
    expect(buildThreadHandoffBrief(briefInput({ messages: [] }))).toMatchObject(
      {
        includedMessages: 0,
        omittedMessages: 0,
        hasSeparateFirstRequest: false,
        text: expect.not.stringContaining("Conversation so far"),
      },
    );
  });

  it("пишет, что открытых вопросов нет, когда ответ без вопросов", () => {
    const brief = buildThreadHandoffBrief(
      briefInput({
        messages: [{ role: "assistant", text: "All tests pass." }],
      }),
    );
    expect(brief.text).toContain("## Open questions\n\nNone in the last reply.");
  });
});

describe("selectHandoffBriefMessages", () => {
  it("сохраняет первую задачу и последние сообщения, считая пропущенные", () => {
    const messages: ThreadHandoffBriefMessage[] = Array.from(
      { length: 20 },
      (_, index) => ({
        role: index % 2 === 0 ? "user" : "assistant",
        text: `message ${index}`,
      }),
    );

    const { selected, omitted } = selectHandoffBriefMessages(messages);

    expect(selected[0]?.text).toBe("message 0");
    expect(selected).toHaveLength(HANDOFF_BRIEF_RECENT_MESSAGES + 1);
    expect(selected.at(-1)?.text).toBe("message 19");
    expect(omitted).toBe(20 - HANDOFF_BRIEF_RECENT_MESSAGES - 1);
  });

  it("пропускает пустые сообщения", () => {
    expect(
      selectHandoffBriefMessages([
        { role: "user", text: "  " },
        { role: "assistant", text: "Answer" },
      ]).selected,
    ).toEqual([{ role: "assistant", text: "Answer" }]);
  });
});

describe("extractHandoffOpenQuestions", () => {
  it("достаёт вопросы из списков и игнорирует код", () => {
    expect(
      extractHandoffOpenQuestions(
        [
          "Summary of the work.",
          "- **Keep** the flag? Or drop it?",
          "```",
          "const ok = value ? 1 : 2;",
          "```",
          "1. Which branch should I target?",
        ].join("\n"),
      ),
    ).toEqual([
      "Keep the flag?",
      "Or drop it?",
      "Which branch should I target?",
    ]);
  });

  it("возвращает не больше пяти вопросов без повторов", () => {
    const text = Array.from({ length: 8 }, (_, index) => `Ask ${index}?`)
      .concat("Ask 0?")
      .join("\n");
    expect(extractHandoffOpenQuestions(text)).toHaveLength(5);
  });
});
