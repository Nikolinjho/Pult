import { describe, expect, it } from "vitest";
import {
  createFakePluginHost,
  makePluginAgentConfigurationContext,
} from "@pult/plugin-sdk/testing";
import plugin from "../server.js";

describe("Делегирование в дочерний тред", () => {
  it("предлагает инструмент только для сессии с делегированием через приложение", async () => {
    const { pult, harness } = createFakePluginHost({
      pluginId: "provider-codex",
      agentSkillIds: ["codex-provider"],
      experimental_declaredIconNames: ["ultrafast"],
    });
    await plugin(pult);
    const context = makePluginAgentConfigurationContext({
      provider: { id: "codex" },
    });

    expect(
      (await harness.resolveAgentConfiguration(context)).tools.map(
        (tool) => tool.name,
      ),
    ).toEqual(["pult_spawn_child_thread"]);
    expect(
      (
        await harness.resolveAgentConfiguration(
          makePluginAgentConfigurationContext({ provider: { id: "ember" } }),
        )
      ).tools,
    ).toEqual([]);

    await harness.setSettings({ subagentsDisabled: false });
    expect((await harness.resolveAgentConfiguration(context)).tools).toEqual(
      [],
    );
  });

  it("создаёт тред в рабочей среде вызывающего агента и возвращает ссылку на ребёнка", async () => {
    const { pult, harness } = createFakePluginHost({
      pluginId: "provider-codex",
      agentSkillIds: ["codex-provider"],
      experimental_declaredIconNames: ["ultrafast"],
      sdk: {
        threads: {
          get: () => ({ environmentId: "env_glade" }),
          spawn: () => ({ id: "thr_lilac" }),
        },
      },
    });
    await plugin(pult);
    const input = { prompt: "Check the queue", title: "Queue review" };
    const context = { threadId: "thr_alder", projectId: "proj_larch" };

    const result = await harness.callAgentTool(
      "pult_spawn_child_thread",
      input,
      context,
    );

    expect(result).toBe("Started subagent @thread:thr_lilac");
    expect(harness.sdk.callsTo("threads.get")).toEqual([
      [{ threadId: context.threadId }],
    ]);
    expect(harness.sdk.callsTo("threads.spawn")).toEqual([
      [
        {
          ...input,
          projectId: context.projectId,
          parentThreadId: context.threadId,
          senderThreadId: context.threadId,
          parentNotifications: "auto",
          environment: { type: "reuse", environmentId: "env_glade" },
          origin: "plugin",
          originPluginId: "provider-codex",
        },
      ],
    ]);

    await expect(
      harness.callAgentTool(
        "pult_spawn_child_thread",
        { ...input, parentThreadId: "thr_other" },
        context,
      ),
    ).rejects.toThrow();
    expect(harness.sdk.callsTo("threads.spawn")).toHaveLength(1);
  });
});
