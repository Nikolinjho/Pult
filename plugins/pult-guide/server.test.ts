import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createFakePluginHost,
  makePluginAgentConfigurationContext,
} from "@pult/plugin-sdk/testing";
import plugin from "./server.js";

const bundledSkills = readdirSync(new URL("./skills", import.meta.url), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

it("представляет Пульт и сохраняет команды для ссылок на чаты", async () => {
  const { pult, harness } = createFakePluginHost({
    pluginId: "pult-guide",
    agentSkillIds: bundledSkills,
  });
  try {
    await plugin(pult);
    const introduction = harness.registrations.instructionProvider?.({
      threadId: "thr_test",
      projectId: "proj_test",
    });
    expect(introduction).toContain("You are working inside Pult");
    expect(introduction).toContain("agentic IDE");
    expect(introduction).toContain(
      "Reference a Pult thread as `@thread:thr_abc123`",
    );
    expect(introduction).toContain("Do not construct thread URLs manually");
    expect(introduction).toContain("`pult voice transcribe <path>`");
    expect(introduction).not.toContain(
      "Ask the user a blocking question only when",
    );
    expect(introduction).toBe(introduction?.trim());
  } finally {
    await harness.lifecycle.dispose();
  }
});

it("keeps the introduction and skill switches independent across reloads", async () => {
  const { pult, harness } = createFakePluginHost({
    pluginId: "pult-guide",
    agentSkillIds: bundledSkills,
  });
  try {
    await plugin(pult);
    const instructions = () =>
      harness.registrations.instructionProvider?.({
        threadId: "thr_test",
        projectId: "proj_test",
      });
    const skills = async () =>
      (
        await harness.behavior.resolveAgentConfiguration(
          makePluginAgentConfigurationContext(),
        )
      ).skills;
    expect(instructions()).toContain("You are working inside Pult");
    expect((await skills()).sort()).toEqual([...bundledSkills].sort());
    await harness.behavior.setSettings({
      introduction: false,
      pluginAuthoring: false,
    });
    expect(instructions()).toBeNull();
    expect(await skills()).toEqual(["pult-cli", "skill-creator"]);
    await harness.behavior.setSettings({ skills: false });
    expect(await skills()).toEqual([]);
    await harness.lifecycle.reload(plugin);
    expect(instructions()).toBeNull();
    expect(await skills()).toEqual([]);
    await harness.behavior.setSettings({ introduction: true, skills: true });
    expect(instructions()).toContain("pult status");
    expect(await skills()).toEqual(["pult-cli", "skill-creator"]);
  } finally {
    await harness.lifecycle.dispose();
  }
});

it("sends the shared child environment rule only when enabled, with or without the introduction", async () => {
  const { pult, harness } = createFakePluginHost({
    pluginId: "pult-guide",
    agentSkillIds: bundledSkills,
  });
  try {
    await plugin(pult);
    const instructions = () =>
      harness.registrations.instructionProvider?.({
        threadId: "thr_test",
        projectId: "proj_test",
      });
    const rule = "`--environment <environment ID of this thread>`";
    expect(instructions()).not.toContain(rule);
    await harness.behavior.setSettings({ sharedChildEnvironment: true });
    expect(instructions()).toContain("You are working inside Pult");
    expect(instructions()).toContain(rule);
    await harness.behavior.setSettings({ introduction: false });
    expect(instructions()).not.toContain("You are working inside Pult");
    expect(instructions()).toContain(rule);
    await harness.behavior.setSettings({ sharedChildEnvironment: false });
    expect(instructions()).toBeNull();
  } finally {
    await harness.lifecycle.dispose();
  }
});

describe("individual skill selection", () => {
  it.each([
    ["pultCli", ["pult-plugin-authoring", "skill-creator"]],
    ["pluginAuthoring", ["pult-cli", "skill-creator"]],
    ["skillCreator", ["pult-cli", "pult-plugin-authoring"]],
  ])("disables %s", async (key, expected) => {
    const { pult, harness } = createFakePluginHost({
      pluginId: "pult-guide",
      agentSkillIds: bundledSkills,
    });
    try {
      await plugin(pult);
      await harness.behavior.setSettings({ [key]: false });
      expect(
        (
          await harness.behavior.resolveAgentConfiguration(
            makePluginAgentConfigurationContext(),
          )
        ).skills,
      ).toEqual(expected);
    } finally {
      await harness.lifecycle.dispose();
    }
  });
});
