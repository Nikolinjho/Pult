import { handoffThreadRequestSchema } from "@pult/server-contract";
import { describe, expect, it, vi } from "vitest";
import {
  collectLogLines,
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
