import { describe, expect, it } from "vitest";
import type { PluginProviderOptionsContext } from "@pult/plugin-sdk";
import {
  createFakePluginHost,
  makePluginAgentConfigurationContext,
} from "@pult/plugin-sdk/testing";
import claudeCodePlugin from "../server.js";

async function loadClaudeCodePlugin(settings: Record<string, boolean> = {}) {
  const host = createFakePluginHost({
    pluginId: "provider-claude-code",
    agentSkillIds: ["claude-code-provider"],
    settings,
  });
  await claudeCodePlugin(host.pult);
  const declaration = host.harness.registrations.providerRegistrations.find(
    (entry) => entry.id === "claude-code",
  );
  if (declaration === undefined) {
    throw new Error("expected Claude Code to be registered");
  }
  return { declaration, host };
}

function providerOptions(
  declaration: Awaited<ReturnType<typeof loadClaudeCodePlugin>>["declaration"],
  settings: PluginProviderOptionsContext["settings"],
) {
  const deriveProviderOptions = declaration.deriveProviderOptions;
  if (deriveProviderOptions === undefined) {
    throw new Error("expected Claude Code provider options");
  }
  return deriveProviderOptions({
    threadId: "thread-1",
    projectId: "project-1",
    model: "claude-sonnet-5",
    permissionMode: "accept-edits",
    settings,
  });
}

describe("настройки провайдера Claude Code", () => {
  it.each([
    "chromeEnabled",
    "disable1MContext",
    "artifactsEnabled",
    "fullAccessApprovalsEnabled",
    "commandDescriptionsEnabled",
  ])("включает %s только по явной настройке", async (key) => {
    const { declaration, host } = await loadClaudeCodePlugin();

    expect(host.harness.registrations.settingsDescriptors[key]).toMatchObject({
      type: "boolean",
      default: false,
    });
    expect(providerOptions(declaration, {})[key]).toBe(false);
    expect(providerOptions(declaration, { [key]: true })[key]).toBe(true);
  });

  it("включает песочницу по умолчанию и допускает явное отключение", async () => {
    const { declaration, host } = await loadClaudeCodePlugin();

    expect(
      host.harness.registrations.settingsDescriptors.sandboxEnabled,
    ).toMatchObject({ type: "boolean", default: true });
    expect(providerOptions(declaration, {}).sandboxEnabled).toBe(true);
    expect(
      providerOptions(declaration, { sandboxEnabled: false }).sandboxEnabled,
    ).toBe(false);
  });

  it.each([
    [{}, true, true],
    [{ subagentsDisabled: false, workflowsDisabled: false }, true, true],
    [{ subagentsDisabled: false, workflowsDisabled: true }, true, false],
    [{ subagentsDisabled: true }, false, false],
    [{ subagentsDisabled: true, workflowsDisabled: false }, false, false],
    [{ subagentsDisabled: true, workflowsDisabled: true }, false, false],
  ] as const)(
    "согласует нативное делегирование и Workflow для настроек %j",
    async (settings, providerSubagentsEnabled, workflowsEnabled) => {
      const { declaration } = await loadClaudeCodePlugin();

      expect(providerOptions(declaration, settings)).toMatchObject({
        providerSubagentsEnabled,
        workflowsEnabled,
      });
    },
  );

  it("добавляет инструкцию при загрузке с сохранённым запретом нативных субагентов", async () => {
    const { host } = await loadClaudeCodePlugin({ subagentsDisabled: true });
    const context = makePluginAgentConfigurationContext({
      provider: { id: "claude-code" },
    });

    const { instructions } =
      await host.harness.resolveAgentConfiguration(context);

    expect(instructions).toContain("pult thread spawn");
    expect(instructions).toContain(
      "This setting alone does not authorize unsolicited delegation",
    );
  });

  it("предупреждает о версии PyTorch, которая падает в песочнице, пока песочница включена", async () => {
    const { host } = await loadClaudeCodePlugin();
    const context = makePluginAgentConfigurationContext({
      provider: { id: "claude-code" },
    });

    const { instructions } =
      await host.harness.resolveAgentConfiguration(context);
    expect(instructions).toContain("bad err=11 in Xbyak::Error");
    expect(instructions).toContain("`torch<2.16`");

    await host.harness.setSettings({ subagentsDisabled: true });
    const combined = (await host.harness.resolveAgentConfiguration(context))
      .instructions;
    expect(combined).toContain("`torch<2.16`");
    expect(combined).toContain("pult thread spawn");

    await host.harness.setSettings({
      subagentsDisabled: false,
      sandboxEnabled: false,
    });
    expect(
      (await host.harness.resolveAgentConfiguration(context)).instructions,
    ).toBeNull();
  });

  it("направляет согласованное делегирование в треды Pult и обновляет инструкцию при смене настройки", async () => {
    const { host } = await loadClaudeCodePlugin({ sandboxEnabled: false });
    const context = makePluginAgentConfigurationContext({
      provider: { id: "claude-code" },
    });

    expect(await host.harness.resolveAgentConfiguration(context)).toMatchObject(
      {
        instructions: null,
        skills: ["claude-code-provider"],
      },
    );

    await host.harness.setSettings({ subagentsDisabled: true });
    const { instructions } =
      await host.harness.resolveAgentConfiguration(context);

    expect(instructions).toContain("pult guide threads");
    expect(instructions).toContain("pult thread spawn");
    expect(instructions).toContain("--parent-thread");
    expect(instructions).toContain("Subagent-Driven");
    expect(instructions).toContain("Do not ask for that permission again");
    expect(instructions).toContain("Workflow");

    const otherProvider = makePluginAgentConfigurationContext({
      provider: { id: "codex" },
    });
    expect(
      (await host.harness.resolveAgentConfiguration(otherProvider))
        .instructions,
    ).toBeNull();

    await host.harness.setSettings({ subagentsDisabled: false });
    expect(
      (await host.harness.resolveAgentConfiguration(context)).instructions,
    ).toBeNull();
  });
});
