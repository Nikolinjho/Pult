import { archiveThread, getThread } from "@pult/db";
import {
  encodeClientTurnRequestIdNumber,
  threadScope,
  turnScope,
} from "@pult/domain";
import { threadResponseSchema } from "@pult/server-contract";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { availableModelFixture } from "../helpers/available-models.js";
import { waitForQueuedCommand } from "../helpers/commands.js";
import { registerProviderHostRpcResponder } from "../helpers/host-rpc.js";
import { readJson } from "../helpers/json.js";
import {
  seedEnvironment,
  seedEvent,
  seedHostSession,
  seedProjectWithSource,
  seedThread,
} from "../helpers/seed.js";
import { withTestHarness, type TestAppHarness } from "../helpers/test-app.js";
import { resolveHandoffEnvironment } from "../../src/services/threads/thread-handoff.js";

const SOURCE_PROVIDER_THREAD = "provider-handoff-source";

function seedHandoffSource(
  harness: TestAppHarness,
  args: { withEnvironment?: boolean } = {},
) {
  const { host, session } = seedHostSession(harness.deps);
  registerProviderHostRpcResponder(harness, {
    hostId: host.id,
    sessionId: session.id,
    restoreCommandCaptureAfterResponse: true,
    modelsByProviderId: {
      "claude-code": {
        models: [
          availableModelFixture({ model: "claude-handoff", isDefault: true }),
        ],
        selectedOnlyModels: [],
      },
    },
  });
  const { project } = seedProjectWithSource(harness.deps, {
    hostId: host.id,
    path: "/tmp/handoff-source",
  });
  const environment =
    args.withEnvironment === false
      ? null
      : seedEnvironment(harness.deps, {
          hostId: host.id,
          projectId: project.id,
          path: "/tmp/handoff-source",
        });
  const sourceThread = seedThread(harness.deps, {
    environmentId: environment?.id ?? null,
    projectId: project.id,
    providerId: "codex",
    title: "Parser cleanup",
  });
  const seedTurn = (sequence: number, data: Record<string, unknown>) =>
    seedEvent(harness.deps, {
      threadId: sourceThread.id,
      environmentId: environment?.id ?? null,
      providerThreadId: SOURCE_PROVIDER_THREAD,
      scope: turnScope("turn-handoff"),
      sequence,
      type: "item/completed",
      data,
    });
  seedEvent(harness.deps, {
    threadId: sourceThread.id,
    environmentId: environment?.id ?? null,
    providerThreadId: SOURCE_PROVIDER_THREAD,
    sequence: 1,
    type: "client/turn/requested",
    scope: threadScope(),
    data: {
      direction: "outbound",
      requestId: encodeClientTurnRequestIdNumber({ value: 1 }),
      input: [
        { type: "text", text: "Split the parser module", mentions: [] },
      ],
      target: { kind: "new-turn" },
      execution: {
        model: "gpt-handoff",
        serviceTier: "default",
        reasoningLevel: "medium",
        permissionMode: "full",
        source: "client/turn/requested",
      },
      initiator: "user",
      senderThreadId: null,
      request: { method: "turn/start", params: {} },
      source: "tell",
    },
  });
  seedEvent(harness.deps, {
    threadId: sourceThread.id,
    environmentId: environment?.id ?? null,
    providerThreadId: SOURCE_PROVIDER_THREAD,
    scope: turnScope("turn-handoff"),
    sequence: 2,
    type: "turn/started",
    data: {},
  });
  seedTurn(3, {
    item: {
      type: "commandExecution",
      id: "handoff-command",
      command: "pnpm test parser",
      cwd: "/tmp/handoff-source",
      approvalStatus: null,
      status: "completed",
      exitCode: 1,
      aggregatedOutput: "FAIL parser.test.ts\nExpected 2, received 3\n",
    },
  });
  seedTurn(4, {
    item: {
      type: "agentMessage",
      id: "handoff-answer",
      text: "The tokenizer moved out. Should the old export stay for one release?",
    },
  });
  return { environment, host, project, sourceThread };
}

async function postHandoff(
  harness: TestAppHarness,
  body: Record<string, unknown>,
) {
  return harness.app.request("/api/v1/threads/handoff", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const startInputSchema = z.array(
  z.object({ type: z.string(), text: z.string().optional() }).passthrough(),
);

describe("маршрут POST /threads/handoff", () => {
  it("создаёт поток в другом агенте с брифом и связью с исходным", async () => {
    await withTestHarness(async (harness) => {
      const { environment, sourceThread } = seedHandoffSource(harness);

      const response = await postHandoff(harness, {
        sourceThreadId: sourceThread.id,
        providerId: "claude-code",
        model: "claude-handoff",
        input: [{ type: "text", text: "Finish the parser tests", mentions: [] }],
      });

      expect(response.status).toBe(201);
      const created = threadResponseSchema.parse(await readJson(response));
      expect(created.providerId).toBe("claude-code");
      expect(created.originKind).toBe("handoff");
      expect(created.sourceThreadId).toBe(sourceThread.id);
      expect(created.parentThreadId).toBeNull();
      expect(getThread(harness.db, created.id)?.environmentId).toBe(
        environment?.id,
      );

      const start = await waitForQueuedCommand(
        harness,
        ({ command }) =>
          command.type === "thread.start" && command.threadId === created.id,
      );
      if (start.command.type !== "thread.start") {
        throw new Error("Expected thread.start");
      }
      const text = startInputSchema
        .parse(start.command.input)
        .map((item) => item.text ?? "")
        .join("");
      expect(text).toContain(`Continue the work from @thread:${sourceThread.id}`);
      expect(text).toContain("Split the parser module");
      expect(text).toContain("Should the old export stay for one release?");
      expect(text).toContain("`pnpm test parser` exited with 1");
      expect(text).toContain("Expected 2, received 3");
      expect(text.trimEnd().endsWith("Finish the parser tests")).toBe(true);
    });
  });

  it("находит продолжение исходного потока по фильтру originKind", async () => {
    await withTestHarness(async (harness) => {
      const { sourceThread } = seedHandoffSource(harness);
      const response = await postHandoff(harness, {
        sourceThreadId: sourceThread.id,
        providerId: "claude-code",
        model: "claude-handoff",
      });
      const created = threadResponseSchema.parse(await readJson(response));

      const list = await harness.app.request(
        `/api/v1/threads?projectId=${sourceThread.projectId}&sourceThreadId=${sourceThread.id}&originKind=handoff`,
      );
      expect(list.status).toBe(200);
      const body = z
        .array(z.object({ id: z.string() }))
        .parse(await readJson(list));
      expect(body.map((thread) => thread.id)).toEqual([created.id]);
    });
  });

  it("отклоняет новый worktree, когда у исходного потока нет окружения", async () => {
    await withTestHarness(async (harness) => {
      const { sourceThread } = seedHandoffSource(harness, {
        withEnvironment: false,
      });

      const response = await postHandoff(harness, {
        sourceThreadId: sourceThread.id,
        providerId: "claude-code",
        environment: { type: "new-worktree" },
      });

      expect(response.status).toBe(400);
      expect(await readJson(response)).toMatchObject({
        code: "invalid_request",
      });
    });
  });

  it("отклоняет архивный исходный поток и неизвестного провайдера", async () => {
    await withTestHarness(async (harness) => {
      const { sourceThread } = seedHandoffSource(harness);

      const unknownProvider = await postHandoff(harness, {
        sourceThreadId: sourceThread.id,
        providerId: "missing-provider",
      });
      expect(unknownProvider.status).toBe(400);

      archiveThread(harness.db, harness.deps.hub, sourceThread.id);
      const archived = await postHandoff(harness, {
        sourceThreadId: sourceThread.id,
        providerId: "claude-code",
      });
      expect(archived.status).toBe(400);
    });
  });

  it("возвращает 404 для неизвестного исходного потока", async () => {
    await withTestHarness(async (harness) => {
      const response = await postHandoff(harness, {
        sourceThreadId: "thr_missing",
        providerId: "claude-code",
      });
      expect(response.status).toBe(404);
    });
  });
});

describe("resolveHandoffEnvironment", () => {
  const source = { id: "env_source", hostId: "host_source" };

  it("переиспользует окружение исходного потока по умолчанию", () => {
    expect(
      resolveHandoffEnvironment({ environment: { type: "source" } }, source),
    ).toEqual({ type: "reuse", environmentId: "env_source" });
  });

  it("падает обратно на окружение проекта, когда исходного окружения нет", () => {
    expect(
      resolveHandoffEnvironment({ environment: { type: "source" } }, null),
    ).toEqual({ type: "project-default" });
  });

  it("создаёт worktree на машине исходного окружения с базовой веткой", () => {
    expect(
      resolveHandoffEnvironment(
        { environment: { type: "new-worktree", baseBranch: "release" } },
        source,
      ),
    ).toEqual({
      type: "host",
      hostId: "host_source",
      workspace: {
        type: "managed-worktree",
        baseBranch: { kind: "named", name: "release" },
      },
    });
    expect(
      resolveHandoffEnvironment(
        { environment: { type: "new-worktree" } },
        source,
      ),
    ).toMatchObject({ workspace: { baseBranch: { kind: "default" } } });
  });
});
