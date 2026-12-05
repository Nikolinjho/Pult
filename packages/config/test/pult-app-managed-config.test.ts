import { describe, expect, it } from "vitest";
import {
  parsePultAppManagedConfig,
  
} from "../src/pult-app-managed-config.js";

function parseWithWarnings(rawConfig: unknown) {
  const warnings: Record<string, unknown>[] = [];
  const parsed = parsePultAppManagedConfig(rawConfig, {
    logger: {
      warn(fields): void {
        warnings.push(fields);
      },
    },
  });
  return { parsed, warnings };
}

describe("parsePultAppManagedConfig", () => {
  it("drops the removed AI service keys with one warning", () => {
    const { parsed, warnings } = parseWithWarnings({
      config: {
        PULT_APP_URL: "https://pult.example.test",
        PULT_INFERENCE: "codex/gpt-5.6-luna",
        PULT_TRANSCRIPTION: "openai/gpt-4o-mini-transcribe",
      },
    });

    expect(parsed.config).toEqual({
      PULT_APP_URL: "https://pult.example.test",
    });
    expect(warnings).toEqual([
      { keys: ["PULT_INFERENCE", "PULT_TRANSCRIPTION"] },
    ]);
  });

  it("parses shared user and project skill roots", () => {
    expect(
      parsePultAppManagedConfig({
        sharedSkillRoots: {
          user: [".agents/skills"],
          project: [".agents/skills"],
        },
      }).sharedSkillRoots,
    ).toEqual({
      user: [".agents/skills"],
      project: [".agents/skills"],
    });
  });

  it("parses custom models with a known provider", () => {
    const parsed = parsePultAppManagedConfig({
      customModels: [
        {
          providerId: "claude-code",
          model: "claude-example-preview[1m]",
          displayName: "Example Preview (1M)",
        },
        { providerId: "codex", model: "gpt-5.4" },
      ],
    });

    expect(parsed.customModels).toHaveLength(2);
    expect(parsed.customModels?.[0]?.providerId).toBe("claude-code");
    expect(parsed.customModels?.[1]?.displayName).toBeUndefined();
  });

  it("игнорирует модели удалённых провайдеров и пишет предупреждение", () => {
    for (const providerId of [
      "pi",
      "acp-cursor",
      "acp-opencode",
      "acp-my-agent",
    ]) {
      const { parsed, warnings } = parseWithWarnings({
        customModels: [{ providerId, model: "provider/model" }],
      });
      expect(parsed.customModels).toEqual([]);
      expect(warnings).toHaveLength(1);
    }
  });

  it("drops invalid custom model entries with warnings at the config boundary", () => {
    const { parsed, warnings } = parseWithWarnings({
      customModels: [
        { providerId: "codex", model: "my-proxy/custom-model" },
        { providerId: "not-a-provider", model: "other-model" },
        { providerId: "claude-code", model: "" },
      ],
    });

    expect(parsed.customModels).toEqual([
      { providerId: "codex", model: "my-proxy/custom-model" },
    ]);
    expect(warnings).toHaveLength(2);
    expect(warnings.map((warning) => warning.index)).toEqual([1, 2]);
    expect(warnings[0]?.error).toMatch(/"providerId"/u);
  });

  it("loads a config that still carries the removed customAcpAgents array, drops it, and warns", () => {
    const { parsed, warnings } = parseWithWarnings({
      config: { PULT_APP_URL: "https://pult.example.test" },
      customAcpAgents: [
        { id: "my-agent", displayName: "My Agent", command: "my-agent" },
        { id: "not a valid agent" },
      ],
      customModels: [{ providerId: "codex", model: "gpt-5.4" }],
    });

    expect(parsed).toEqual({
      config: { PULT_APP_URL: "https://pult.example.test" },
      customModels: [{ providerId: "codex", model: "gpt-5.4" }],
    });
    expect(warnings).toEqual([{ key: "customAcpAgents" }]);
  });

  it("still rejects an unknown top-level key", () => {
    expect(() => parsePultAppManagedConfig({ customAgents: [] })).toThrow(
      /Unrecognized key/u,
    );
  });

  it("refuses the removed `absolute` side by name on sharedSkillRoots", () => {
    expect(() =>
      parsePultAppManagedConfig({
        sharedSkillRoots: { user: [], project: [], absolute: ["/srv/skills"] },
      }),
    ).toThrow(/Unrecognized key/u);
  });

  it("по-прежнему отвергает неизвестный ключ PULT_ в config", () => {
    expect(() =>
      parsePultAppManagedConfig({
        config: { PULT_UNKNOWN_SETTING: "x" },
      }),
    ).toThrow(/Unrecognized key/u);
  });
});

