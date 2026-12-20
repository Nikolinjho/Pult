import { handoffThreadRequestSchema } from "@pult/server-contract";
import { describe, expect, it, vi } from "vitest";
import {
  collectLogLines,
  createClientMock,
  runCommand,
  setupCommandOutputTestEnvironment,
  stubServerApi,
} from "../helpers/command-output-harness.js";
import type { CommandRegistrar } from "../helpers/command-output-harness.js";
import * as fixtures from "../helpers/command-output-fixtures.js";
import { registerThreadCommands } from "../../commands/thread/index.js";
import { parseHandoffEnvironment } from "../../commands/thread/handoff.js";

describe("вывод команды pult thread handoff", () => {
  setupCommandOutputTestEnvironment();

  const register: CommandRegistrar = (program) =>
    registerThreadCommands(program, () => "http://server");

  const handedOff = fixtures.makeThread({
    id: "thread-handoff",
    originKind: "handoff",
    projectId: "proj-1",
    providerId: "claude-code",
    sourceThreadId: "thread-source",
    status: "starting",
  });

  const preview = {
    text: "Continue the parser work",
    includedMessages: 9,
    omittedMessages: 12,
    hasSeparateFirstRequest: true,
    revision: "preview-1",
  };

  it("показывает сводку без выбора агента и создания треда", async () => {
    const read = vi.fn(async () => preview);
    const post = vi.fn(async () => handedOff);
    stubServerApi({
      "v1.threads.handoff.preview.$post": read,
      "v1.threads.handoff.$post": post,
    });

    await runCommand(
      [
        "thread",
        "handoff",
        "thread-source",
        "--preview",
        "--new-environment",
        "worktree",
      ],
      register,
    );

    expect(read).toHaveBeenCalledWith({
      json: {
        sourceThreadId: "thread-source",
        environment: { type: "new-worktree" },
      },
    });
    expect(post).not.toHaveBeenCalled();
    const lines = collectLogLines(vi.mocked(console.log));
    expect(lines).toContain("Messages: 9 of 21 (12 omitted)");
    expect(lines.join("\n")).toContain("Revision: preview-1");
    expect(lines).toContain(preview.text);
  });

  it("возвращает JSON сводки и передаёт её версию при продолжении", async () => {
    const post = vi.fn(async () => handedOff);
    stubServerApi({
      "v1.threads.handoff.preview.$post": async () => preview,
      "v1.threads.handoff.$post": post,
    });
    await runCommand(
      ["thread", "handoff", "thread-source", "--preview", "--json"],
      register,
    );
    expect(
      JSON.parse(collectLogLines(vi.mocked(console.log)).join("")),
    ).toEqual(preview);
    await runCommand(
      [
        "thread",
        "handoff",
        "thread-source",
        "--provider",
        "agent-b",
        "--expect-revision",
        preview.revision,
      ],
      register,
    );
    expect(post).toHaveBeenCalledWith({
      json: expect.objectContaining({
        expectedPreviewRevision: preview.revision,
      }),
    });
  });

  it("отклоняет вложения до загрузки файлов при предпросмотре", async () => {
    const read = vi.fn(async () => preview);
    stubServerApi({ "v1.threads.handoff.preview.$post": read });
    await expect(
      runCommand(
        [
          "thread",
          "handoff",
          "thread-source",
          "--preview",
          "--file",
          "/sample/file",
        ],
        register,
      ),
    ).rejects.toThrow("process.exit:1");
    expect(read).not.toHaveBeenCalled();
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("по умолчанию продолжает поток в исходном окружении", async () => {
    const post = vi.fn(async ({ json }: { json: unknown }) => {
      handoffThreadRequestSchema.parse(json);
      return handedOff;
    });
    stubServerApi({ "v1.threads.handoff.$post": post });

    await runCommand(
      ["thread", "handoff", "thread-source", "--provider", "claude-code"],
      register,
    );

    expect(post).toHaveBeenCalledWith({
      json: {
        sourceThreadId: "thread-source",
        providerId: "claude-code",
        origin: "cli",
        environment: { type: "source" },
        input: [],
      },
    });
    const lines = collectLogLines(vi.mocked(console.log));
    expect(lines).toContain("Thread handed off: thread-handoff");
    expect(lines).toContain("Environment: source environment");
  });

  it("передаёт модель, новый worktree и дополнительные инструкции", async () => {
    const post = vi.fn(async () => handedOff);
    stubServerApi({ "v1.threads.handoff.$post": post });

    await runCommand(
      [
        "thread",
        "handoff",
        "thread-source",
        "--provider",
        "claude-code",
        "--model",
        "sample-model",
        "--reasoning-level",
        "high",
        "--permission-mode",
        "auto",
        "--new-environment",
        "worktree",
        "--base-branch",
        "release",
        "--prompt",
        "Finish the tests",
      ],
      register,
    );

    expect(post).toHaveBeenCalledWith({
      json: expect.objectContaining({
        model: "sample-model",
        reasoningLevel: "high",
        permissionMode: "auto",
        environment: { type: "new-worktree", baseBranch: "release" },
        input: [
          expect.objectContaining({ type: "text", text: "Finish the tests" }),
        ],
      }),
    });
  });

  it("требует провайдера", async () => {
    const post = vi.fn(async () => handedOff);
    stubServerApi({ "v1.threads.handoff.$post": post });

    await expect(
      runCommand(["thread", "handoff", "thread-source"], register),
    ).rejects.toThrow("process.exit:1");
    expect(post).not.toHaveBeenCalled();
  });
});

describe("parseHandoffEnvironment", () => {
  it("отклоняет базовую ветку без нового worktree и неизвестный вид окружения", () => {
    expect(() => parseHandoffEnvironment({ baseBranch: "main" })).toThrow(
      "--base-branch requires --new-environment worktree.",
    );
    expect(() =>
      parseHandoffEnvironment({ newEnvironment: "personal" }),
    ).toThrow("Supported for handoff: worktree");
    expect(parseHandoffEnvironment({})).toEqual({ type: "source" });
  });
});
