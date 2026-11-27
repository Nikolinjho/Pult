import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const FIXTURES = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/cli",
);

const blockSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
  thinkingLength: z.number().optional(),
  toolUseId: z.string().optional(),
  name: z.string().optional(),
});

const eventSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("hook"),
    ms: z.number(),
    event: z.string(),
    sessionId: z.string().optional(),
    promptId: z.string().optional(),
    turnId: z.string().optional(),
    messageId: z.string().optional(),
    index: z.number().optional(),
    final: z.boolean().optional(),
    delta: z.string().optional(),
    toolName: z.string().optional(),
    toolUseId: z.string().optional(),
    toolInput: z.unknown().optional(),
    toolResponse: z.unknown().optional(),
    permissionMode: z.string().optional(),
    startSource: z.string().optional(),
    lastAssistantMessage: z.string().optional(),
    prompt: z.string().optional(),
  }),
  z.object({
    source: z.literal("hook-response"),
    ms: z.number(),
    event: z.string(),
    toolName: z.string().nullable(),
    rule: z.string(),
    output: z.unknown(),
  }),
  z.object({
    source: z.literal("transcript"),
    ms: z.number(),
    type: z.string(),
    subtype: z.string().optional(),
    entrypoint: z.string().optional(),
    sessionId: z.string().optional(),
    messageId: z.string().optional(),
    blocks: z.array(blockSchema).optional(),
    operation: z.string().optional(),
    content: z.string().optional(),
    attachmentType: z.string().optional(),
    attachmentPrompt: z.string().optional(),
  }),
  z.object({
    source: z.literal("visible"),
    ms: z.number(),
    offsetInReply: z.number(),
  }),
  z.object({
    source: z.literal("statusline"),
    ms: z.number(),
    model: z.string().optional(),
    effort: z.string().optional(),
    contextWindowSize: z.number().optional(),
    usedPercentage: z.number().nullable().optional(),
    rateLimits: z
      .object({
        five_hour: z
          .object({ used_percentage: z.number(), resets_at: z.number() })
          .optional(),
        seven_day: z
          .object({ used_percentage: z.number(), resets_at: z.number() })
          .optional(),
      })
      .nullable(),
  }),
  z.object({
    source: z.literal("sdk"),
    ms: z.number(),
    type: z.string(),
    subtype: z.string().optional(),
    streamEvent: z
      .object({
        type: z.string(),
        index: z.number().optional(),
        deltaType: z.string().optional(),
        blockType: z.string().optional(),
        text: z.string().optional(),
      })
      .optional(),
  }),
]);

const fixtureSchema = z.object({
  scenario: z.string(),
  transport: z.enum(["cli", "sdk"]),
  cliVersion: z.literal("2.1.332"),
  events: z.array(eventSchema),
  meta: z.record(z.string(), z.unknown()).optional(),
});

type Fixture = z.infer<typeof fixtureSchema>;
type FixtureEvent = Fixture["events"][number];
type HookEvent = Extract<FixtureEvent, { source: "hook" }>;
type TranscriptEvent = Extract<FixtureEvent, { source: "transcript" }>;
type SdkEvent = Extract<FixtureEvent, { source: "sdk" }>;

function load(name: string): Fixture {
  return fixtureSchema.parse(
    JSON.parse(readFileSync(resolve(FIXTURES, `${name}.json`), "utf8")),
  );
}

function hooks(fixture: Fixture, event?: string): HookEvent[] {
  return fixture.events.filter(
    (entry): entry is HookEvent =>
      entry.source === "hook" && (event === undefined || entry.event === event),
  );
}

function transcript(fixture: Fixture): TranscriptEvent[] {
  return fixture.events.filter(
    (entry): entry is TranscriptEvent => entry.source === "transcript",
  );
}

function sdkDeltas(fixture: Fixture, deltaType: string): SdkEvent[] {
  return fixture.events.filter(
    (entry): entry is SdkEvent =>
      entry.source === "sdk" &&
      entry.streamEvent?.type === "content_block_delta" &&
      entry.streamEvent.deltaType === deltaType,
  );
}

function single<T>(items: T[]): T {
  expect(items).toHaveLength(1);
  const [item] = items;
  if (item === undefined) throw new Error("expected one item");
  return item;
}

function cliEntrypoints(fixture: Fixture): string[] {
  return [
    ...new Set(
      transcript(fixture).flatMap((entry) =>
        entry.entrypoint === undefined ? [] : [entry.entrypoint],
      ),
    ),
  ];
}

const CLI_FIXTURES = [
  "p02-long-line.cli",
  "p02-thinking.cli",
  "p02-tool-only.cli",
  "p04-steer-during-tool.cli",
  "p07-fork-compact.cli",
  "p09-ask-user-question.cli",
  "p09-plan-mode.cli",
  "p17-maintenance-local.cli",
];

describe("паритет CLI: записанные payloads интерактивного Claude Code 2.1.332", () => {
  it.each(CLI_FIXTURES)(
    "%s: интерактивный запуск пишет в transcript только entrypoint=cli",
    (name) => {
      expect(cliEntrypoints(load(name))).toEqual(["cli"]);
    },
  );

  describe("P02 поток текста", () => {
    it("SDK отдаёт длинную строку без перевода строки десятками text_delta до конца сообщения", () => {
      const sdk = load("p02-long-line.sdk");
      const deltas = sdkDeltas(sdk, "text_delta");
      expect(deltas.length).toBeGreaterThan(50);
      expect(deltas.every((entry) => !entry.streamEvent?.text?.includes("\n"))).toBe(true);
      const first = deltas[0];
      const last = deltas.at(-1);
      if (!first || !last) throw new Error("no deltas");
      expect(last.ms - first.ms).toBeGreaterThan(1000);
    });

    it("CLI не даёт ни одного промежуточного обновления той же строки: MessageDisplay, transcript и экран появляются только в конце хода", () => {
      const cli = load("p02-long-line.cli");
      const stop = single(hooks(cli, "Stop"));
      const display = single(hooks(cli, "MessageDisplay"));
      expect(display.index).toBe(0);
      expect(display.final).toBe(true);
      expect(display.delta).toBe(stop.lastAssistantMessage);
      expect(display.delta?.includes("\n")).toBe(false);
      expect(display.ms).toBeGreaterThanOrEqual(stop.ms - 50);
      const assistantText = transcript(cli).filter(
        (entry) =>
          entry.type === "assistant" &&
          entry.blocks?.some((block) => block.type === "text"),
      );
      expect(single(assistantText).ms).toBeGreaterThanOrEqual(stop.ms);
      const visible = cli.events.filter((entry) => entry.source === "visible");
      expect(visible.length).toBeGreaterThan(0);
      expect(visible.every((entry) => entry.ms >= stop.ms - 50)).toBe(true);
    });

    it("SDK стримит текст summarized thinking до начала ответа, CLI записывает thinking одним финальным блоком", () => {
      const sdk = load("p02-thinking.sdk");
      const thinking = sdkDeltas(sdk, "thinking_delta").filter(
        (entry) => (entry.streamEvent?.text?.length ?? 0) > 0,
      );
      const firstText = sdkDeltas(sdk, "text_delta")[0];
      expect(thinking.length).toBeGreaterThan(1);
      expect(firstText).toBeDefined();
      expect(thinking.every((entry) => entry.ms <= (firstText?.ms ?? 0))).toBe(true);

      const cli = load("p02-thinking.cli");
      const stop = single(hooks(cli, "Stop"));
      const thinkingEntries = transcript(cli).filter((entry) =>
        entry.blocks?.some((block) => block.type === "thinking"),
      );
      const thinkingEntry = single(thinkingEntries);
      expect(thinkingEntry.ms).toBeGreaterThanOrEqual(stop.ms);
      expect(
        thinkingEntry.blocks?.find((block) => block.type === "thinking")
          ?.thinkingLength,
      ).toBeGreaterThan(0);
      expect(
        hooks(cli).every(
          (entry) => !JSON.stringify(entry).toLowerCase().includes("thinking_delta"),
        ),
      ).toBe(true);
    });

    it("многострочный ответ приходит партиями целых строк с одним final, склейка совпадает с last_assistant_message", () => {
      const cli = load("p02-tool-only.cli");
      const batches = hooks(cli, "MessageDisplay");
      expect(batches.length).toBeGreaterThan(1);
      expect(batches.map((entry) => entry.index)).toEqual(
        batches.map((_entry, index) => index),
      );
      expect(batches.filter((entry) => entry.final)).toHaveLength(1);
      expect(batches.at(-1)?.final).toBe(true);
      for (const batch of batches.slice(0, -1)) {
        expect(batch.delta?.endsWith("\n")).toBe(true);
      }
      expect(new Set(batches.map((entry) => entry.messageId)).size).toBe(1);
      const stop = single(hooks(cli, "Stop"));
      expect(batches.map((entry) => entry.delta).join("").trimEnd()).toBe(
        stop.lastAssistantMessage?.trimEnd(),
      );
    });
  });

  describe("P02/P03 tool-only и параллельные инструменты", () => {
    it("сообщение только с tool_use не вызывает MessageDisplay, а Pre/PostToolUse несут tool_use_id из transcript", () => {
      const cli = load("p02-tool-only.cli");
      const toolUseEntries = transcript(cli).filter(
        (entry) =>
          entry.type === "assistant" &&
          entry.blocks?.every((block) => block.type === "tool_use"),
      );
      expect(toolUseEntries).toHaveLength(2);
      expect(new Set(toolUseEntries.map((entry) => entry.messageId)).size).toBe(1);
      const transcriptIds = toolUseEntries.flatMap(
        (entry) => entry.blocks?.map((block) => block.toolUseId) ?? [],
      );
      const preIds = hooks(cli, "PreToolUse").map((entry) => entry.toolUseId);
      const postIds = hooks(cli, "PostToolUse").map((entry) => entry.toolUseId);
      expect(new Set(preIds)).toEqual(new Set(transcriptIds));
      expect(new Set(postIds)).toEqual(new Set(transcriptIds));
      const firstDisplay = hooks(cli, "MessageDisplay")[0];
      const lastPost = hooks(cli, "PostToolUse").at(-1);
      expect(firstDisplay && lastPost && firstDisplay.ms > lastPost.ms).toBe(true);
      expect(hooks(cli, "PostToolBatch")).toHaveLength(1);
    });
  });

  describe("P04 steering во время инструмента", () => {
    it("UserPromptSubmit подтверждает ввод сразу, сообщение входит в тот же ход как queued_command и даёт один Stop", () => {
      const cli = load("p04-steer-during-tool.cli");
      const submits = hooks(cli, "UserPromptSubmit");
      expect(submits).toHaveLength(2);
      const [first, steer] = submits;
      const pre = single(hooks(cli, "PreToolUse"));
      const post = single(hooks(cli, "PostToolUse"));
      expect(steer && steer.ms > pre.ms && steer.ms < post.ms).toBe(true);
      expect(steer?.promptId).toBe(first?.promptId);
      const operations = transcript(cli)
        .filter((entry) => entry.type === "queue-operation")
        .map((entry) => entry.operation);
      expect(operations).toEqual(["enqueue", "remove"]);
      const queued = single(
        transcript(cli).filter((entry) => entry.attachmentType === "queued_command"),
      );
      expect(queued.attachmentPrompt).toBe(steer?.prompt);
      const stop = single(hooks(cli, "Stop"));
      expect(stop.promptId).toBe(first?.promptId);
      expect(stop.lastAssistantMessage).toContain("STEERED");
    });
  });

  describe("P07 fork, compaction и checkpoint", () => {
    it("fork SDK-сессии через --resume --fork-session получает новую identity, compaction проходит, история сохранена", () => {
      const cli = load("p07-fork-compact.cli");
      const starts = hooks(cli, "SessionStart");
      expect(starts.map((entry) => entry.startSource)).toEqual(["fork", "compact"]);
      expect(new Set(starts.map((entry) => entry.sessionId)).size).toBe(1);
      expect(starts[0]?.sessionId).not.toBe(cli.meta?.["sourceSessionId"]);
      expect(hooks(cli, "PreCompact")).toHaveLength(1);
      expect(hooks(cli, "PostCompact")).toHaveLength(1);
      expect(single(hooks(cli, "Stop")).lastAssistantMessage).toBe("PELICAN, WALRUS");
      expect(cli.meta?.["sourceEntrypoint"]).toBe("sdk-cli");
      expect(cli.meta?.["sourceUnchanged"]).toBe(true);
    });

    it("повторный fork после compaction, флаг --resume-session-at и срез копии дают разные срезы истории", () => {
      const cli = load("p07-fork-compact.cli");
      expect(cli.meta?.["answers"]).toEqual({
        forkAfterCompaction: "PELICAN, WALRUS",
        resumeSessionAtFlagInteractive: "PELICAN, WALRUS",
        slicedCopyAtFirstTurn: "PELICAN",
        slicedCopyOfCompactedFork: "PELICAN, WALRUS",
      });
    });
  });

  describe("P09 вопросы и план через hooks в интерактивном режиме", () => {
    it("AskUserQuestion отвечается PreToolUse allow + updatedInput.answers: вариант и свободный ответ доходят до модели", () => {
      const cli = load("p09-ask-user-question.cli");
      const responses = cli.events.filter(
        (entry) => entry.source === "hook-response",
      );
      expect(responses.map((entry) => entry.rule)).toEqual([
        "pre-answer",
        "pre-answer",
      ]);
      const posts = hooks(cli, "PostToolUse");
      expect(
        posts.map((entry) =>
          z
            .object({ answers: z.record(z.string(), z.string()) })
            .parse(entry.toolResponse).answers,
        ),
      ).toEqual([
        { "Which color do you prefer?": "Blue" },
        { "Which color do you prefer?": "Green, my own answer" },
      ]);
      expect(hooks(cli, "PermissionRequest")).toHaveLength(0);
      expect(hooks(cli, "Stop").map((entry) => entry.lastAssistantMessage)).toEqual([
        "Blue",
        "Green, my own answer",
      ]);
    });

    it("ExitPlanMode: отказ через PreToolUse deny, утверждение через PermissionRequest с setMode, Shift+Tab возвращает plan", () => {
      const cli = load("p09-plan-mode.cli");
      const exits = hooks(cli, "PreToolUse").filter(
        (entry) => entry.toolName === "ExitPlanMode",
      );
      expect(exits).toHaveLength(2);
      const rules = cli.events
        .filter((entry) => entry.source === "hook-response")
        .map((entry) => `${entry.event}:${entry.rule}`);
      expect(rules).toEqual([
        "PreToolUse:pre-deny",
        "PermissionRequest:permission-allow",
      ]);
      const approved = single(
        hooks(cli, "PostToolUse").filter((entry) => entry.toolName === "ExitPlanMode"),
      );
      expect(approved.permissionMode).toBe("acceptEdits");
      const writes = hooks(cli, "PreToolUse").filter(
        (entry) =>
          entry.toolName === "Write" &&
          z
            .object({ file_path: z.string() })
            .parse(entry.toolInput)
            .file_path.endsWith("/hello.txt"),
      );
      expect(single(writes).permissionMode).toBe("acceptEdits");
      const submits = hooks(cli, "UserPromptSubmit");
      expect(submits.map((entry) => entry.permissionMode)).toEqual([
        "plan",
        "plan",
      ]);
    });
  });

  describe("P15/P17 служебные данные без Agent SDK", () => {
    it("statusline интерактивного запуска даёт rate_limits и размер контекста без пользовательского сообщения", () => {
      const cli = load("p17-maintenance-local.cli");
      expect(hooks(cli, "UserPromptSubmit")).toHaveLength(0);
      expect(
        transcript(cli).filter((entry) => entry.type === "assistant"),
      ).toHaveLength(0);
      const statuslines = cli.events.filter(
        (entry): entry is Extract<FixtureEvent, { source: "statusline" }> =>
          entry.source === "statusline",
      );
      expect(statuslines[0]?.rateLimits).toBeNull();
      const withLimits = statuslines.filter((entry) => entry.rateLimits !== null);
      expect(withLimits.length).toBeGreaterThan(0);
      expect(withLimits[0]?.rateLimits?.five_hour?.resets_at).toBeTypeOf("number");
      expect(withLimits[0]?.contextWindowSize).toBeGreaterThan(0);
      expect(cli.meta?.["messagesRequestSources"]).toEqual(["quota_check"]);
    });

    it("SDK initialization отдаёт структурный каталог моделей и команд, у CLI его нет вне экрана TUI", () => {
      const sdk = load("p17-maintenance.sdk");
      const models = z
        .array(
          z.object({
            value: z.string(),
            supportedEffortLevels: z.array(z.string()).optional(),
          }),
        )
        .parse(sdk.meta?.["models"]);
      expect(models.length).toBeGreaterThan(5);
      expect(sdk.meta?.["commandCount"]).toBeTypeOf("number");
      const cli = load("p17-maintenance-local.cli");
      expect(cli.meta?.["modelCatalogSource"]).toBe("tui-screen-only");
      expect(cli.meta?.["commandCatalogSource"]).toBe("tui-screen-only");
      expect(cli.meta?.["modelPickerVisibleEntries"]).toBeLessThan(models.length);
    });
  });
});
