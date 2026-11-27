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
  "p07-fork-after-compact.cli",
  "p07-checkpoint-flag.cli",
  "p07-checkpoint-copy.cli",
  "p07-checkpoint-after-compact.cli",
  "p09-ask-user-question.cli",
  "p09-plan-mode.cli",
  "p17-maintenance-local.cli",
  "p17-catalog-refresh.cli",
];

const catalogSnapshotSchema = z.object({
  version: z.literal(2),
  fetchedAt: z.number(),
  staleAt: z.number(),
  stateModel: z.string(),
  aliasTargets: z.record(z.string(), z.string()),
  models: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string().nullable(),
      section: z.string(),
      thinkingType: z.string().nullable(),
      effortLevels: z.array(z.string()).nullable(),
      fastMode: z.boolean(),
      runtimeCapabilities: z.array(z.string()),
      autoPermissionMode: z.string().nullable(),
      minClaudeCodeVersion: z.string().nullable(),
    }),
  ),
});

function catalogSnapshot(): z.infer<typeof catalogSnapshotSchema> {
  return catalogSnapshotSchema.parse(load("p17-model-catalog.cache").meta);
}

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
    function forkAnswer(name: string): { start: HookEvent; answer: string | undefined } {
      const cli = load(name);
      const [start] = hooks(cli, "SessionStart");
      if (!start) throw new Error(`no SessionStart in ${name}`);
      return {
        start,
        answer: single(hooks(cli, "Stop")).lastAssistantMessage,
      };
    }

    it("fork SDK-сессии через --resume --fork-session получает новую identity, compaction проходит, исходник не меняется", () => {
      const source = load("p07-sdk-source.sdk");
      const sourceSessions = new Set(
        transcript(source).map((entry) => entry.sessionId),
      );
      expect(new Set(transcript(source).map((entry) => entry.entrypoint))).toEqual(
        new Set(["sdk-cli"]),
      );
      const cli = load("p07-fork-compact.cli");
      expect(cli.meta?.["args"]).toEqual(["--resume", "--fork-session"]);
      const starts = hooks(cli, "SessionStart");
      expect(starts.map((entry) => entry.startSource)).toEqual(["fork", "compact"]);
      expect(new Set(starts.map((entry) => entry.sessionId)).size).toBe(1);
      expect(sourceSessions.has(starts[0]?.sessionId)).toBe(false);
      expect(hooks(cli, "PreCompact")).toHaveLength(1);
      expect(hooks(cli, "PostCompact")).toHaveLength(1);
      expect(single(hooks(cli, "Stop")).lastAssistantMessage).toBe("PELICAN, WALRUS");
      expect(source.meta?.["sha256AfterCliForks"]).toBe(
        source.meta?.["sha256AtCreation"],
      );
    });

    it("fork после compaction сохраняет историю, --resume-session-at в интерактивном режиме игнорируется, срез копии даёт checkpoint", () => {
      const afterCompaction = forkAnswer("p07-fork-after-compact.cli");
      expect(afterCompaction.start.startSource).toBe("fork");
      expect(afterCompaction.answer).toBe("PELICAN, WALRUS");

      const flag = load("p07-checkpoint-flag.cli");
      expect(flag.meta?.["args"]).toEqual([
        "--resume",
        "--fork-session",
        "--resume-session-at",
      ]);
      expect(single(hooks(flag, "Stop")).lastAssistantMessage).toBe(
        "PELICAN, WALRUS",
      );

      const copy = forkAnswer("p07-checkpoint-copy.cli");
      expect(copy.start.startSource).toBe("resume");
      expect(copy.answer).toBe("PELICAN");

      const compactedCopy = forkAnswer("p07-checkpoint-after-compact.cli");
      expect(compactedCopy.start.startSource).toBe("resume");
      expect(compactedCopy.answer).toBe("PELICAN, WALRUS");

      const identities = [afterCompaction, copy, compactedCopy].map(
        (entry) => entry.start.sessionId,
      );
      expect(new Set(identities).size).toBe(identities.length);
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

    it("CLI сам подменяет встроенный список моделей серверным каталогом из кэша", () => {
      const cli = load("p17-maintenance-local.cli");
      const cache = catalogSnapshot();
      const log = z.array(z.string()).parse(cli.meta?.["servedCatalogLog"]);
      expect(
        log.some((line) =>
          line.includes(`using served rows (${cache.models.length} rows via cache`),
        ),
      ).toBe(true);
      expect(
        log.some((line) => line.includes("served list replaces the compiled picker")),
      ).toBe(true);
    });

    it("кэш каталога моделей CLI покрывает id, alias, имя и effort из ModelInfo SDK; description есть только у основных моделей", () => {
      const sdkModels = z
        .array(
          z.object({
            value: z.string(),
            resolvedModel: z.string(),
            displayName: z.string(),
            description: z.string(),
            supportedEffortLevels: z.array(z.string()).optional(),
            supportsAdaptiveThinking: z.boolean().optional(),
            supportsFastMode: z.boolean().optional(),
            supportsAutoMode: z.boolean().optional(),
            supportsThinkingOff: z.boolean().optional(),
          }),
        )
        .parse(load("p17-maintenance.sdk").meta?.["models"]);
      const cache = catalogSnapshot();
      const byId = new Map(cache.models.map((model) => [model.id, model]));
      const concrete = sdkModels.filter((model) => model.value !== "default");
      expect(new Set(concrete.map((model) => model.resolvedModel))).toEqual(
        new Set(byId.keys()),
      );
      expect(
        sdkModels.find((model) => model.value === "default")?.resolvedModel,
      ).toBe(cache.stateModel);
      const fastMismatches: string[] = [];
      const missingDescriptions: string[] = [];
      for (const model of concrete) {
        const cached = byId.get(model.resolvedModel);
        if (!cached) throw new Error(`no cached row for ${model.resolvedModel}`);
        if (!model.value.startsWith("claude-")) {
          expect(cache.aliasTargets[model.value]).toBe(model.resolvedModel);
        }
        expect(cached.name).toBe(model.displayName);
        if (cached.description === null) {
          missingDescriptions.push(model.resolvedModel);
        } else {
          expect(cached.description).toBe(model.description);
        }
        expect(cached.effortLevels ?? undefined).toEqual(model.supportedEffortLevels);
        expect(cached.thinkingType === "effort").toBe(
          model.supportsAdaptiveThinking === true,
        );
        expect(cached.autoPermissionMode === null).toBe(
          model.supportsAutoMode === true,
        );
        if (cached.fastMode !== (model.supportsFastMode === true)) {
          fastMismatches.push(model.resolvedModel);
        }
      }
      expect(fastMismatches).toEqual(["claude-opus-4-6"]);
      expect(new Set(missingDescriptions)).toEqual(
        new Set(
          cache.models
            .filter((model) => model.section !== "main")
            .map((model) => model.id),
        ),
      );
      const thinkingOffWithoutCacheSignal = concrete.filter(
        (model) =>
          model.supportsThinkingOff === false &&
          !byId
            .get(model.resolvedModel)
            ?.runtimeCapabilities.includes("rejects_disabled_thinking"),
      );
      expect(thinkingOffWithoutCacheSignal.length).toBeGreaterThan(0);
    });

    it("кэш каталога обновляется интерактивным запуском без пользовательского сообщения", () => {
      const cli = load("p17-catalog-refresh.cli");
      const state = z.object({
        now: z.number(),
        states: z.array(
          z.object({ fetchedAt: z.number(), staleAt: z.number(), models: z.number() }),
        ),
      });
      const before = state.parse(cli.meta?.["catalogBefore"]);
      const after = state.parse(cli.meta?.["catalogAfter"]);
      const startedAt = z.number().parse(cli.meta?.["runStartedAt"]);
      const previous = single(before.states);
      const refreshed = single(after.states);
      expect(before.now).toBeGreaterThan(previous.staleAt);
      expect(refreshed.fetchedAt).toBeGreaterThan(startedAt);
      expect(refreshed.staleAt).toBeGreaterThan(after.now);
      expect(refreshed.models).toBeGreaterThan(0);
      expect(hooks(cli, "UserPromptSubmit")).toHaveLength(0);
      expect(
        transcript(cli).filter((entry) => entry.type === "assistant"),
      ).toHaveLength(0);
    });

    it("SDK initialization отдаёт полный список команд без запроса модели", () => {
      const sdk = load("p17-maintenance.sdk");
      const names = z.array(z.string()).parse(sdk.meta?.["commandNames"]);
      expect(names).toHaveLength(z.number().parse(sdk.meta?.["commandCount"]));
      expect(names).toEqual(expect.arrayContaining(["compact", "context", "model", "effort"]));
    });
  });
});
