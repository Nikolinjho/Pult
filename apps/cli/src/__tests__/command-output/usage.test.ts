import { describe, expect, it, vi } from "vitest";
import type { SystemUsageReport } from "@pult/server-contract";
import {
  collectLogLines,
  collectLogPayloads,
  runCommand,
  setupCommandOutputTestEnvironment,
  stubServerApi,
  type CommandRegistrar,
} from "../helpers/command-output-harness.js";
import { registerUsageCommands } from "../../commands/usage.js";

const EMPTY_AMOUNTS = {
  inputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  estimatedCostUsd: null,
  unpricedTokens: 0,
};

function report(overrides: Partial<SystemUsageReport> = {}): SystemUsageReport {
  return {
    days: 7,
    by: "model",
    trackedSince: Date.UTC(2026, 11, 30),
    pricesCheckedAt: "2026-12-30",
    rows: [],
    totals: EMPTY_AMOUNTS,
    ...overrides,
  };
}

describe("pult usage report", () => {
  setupCommandOutputTestEnvironment();

  const register: CommandRegistrar = (program) =>
    registerUsageCommands(program, () => "http://server");

  it("передаёт период и разрез и печатает ответ целиком с --json", async () => {
    const answer = report({ days: 30, by: "project" });
    const get = vi.fn(async () => answer);
    stubServerApi({ "v1.system.usage-report.$get": get });

    await runCommand(
      ["usage", "report", "--days", "30", "--by", "project", "--json"],
      register,
    );

    expect(get).toHaveBeenCalledWith({ query: { days: "30", by: "project" } });
    const [output] = collectLogPayloads(vi.mocked(console.log));
    expect(JSON.parse(String(output))).toEqual(answer);
  });

  it("печатает таблицу с итогом, моделью без цены и неизвестной моделью", async () => {
    stubServerApi({
      "v1.system.usage-report.$get": vi.fn(async () =>
        report({
          rows: [
            {
              ...EMPTY_AMOUNTS,
              id: "model-a",
              name: "model-a",
              totalTokens: 1_234_567,
              estimatedCostUsd: 12.345,
            },
            {
              ...EMPTY_AMOUNTS,
              id: null,
              name: null,
              totalTokens: 70,
              unpricedTokens: 70,
            },
          ],
          totals: {
            ...EMPTY_AMOUNTS,
            totalTokens: 1_234_637,
            estimatedCostUsd: 12.345,
            unpricedTokens: 70,
          },
        }),
      ),
    });

    await runCommand(["usage", "report"], register);

    const lines = collectLogLines(vi.mocked(console.log)).join("\n");
    expect(lines).toMatch(/model-a .*1,234,567 +\$12\.3[45]/u);
    expect(lines).toMatch(/Unknown model .*70 +no price/u);
    expect(lines).toMatch(
      /Total .*1,234,637 +\$12\.3[45] \(70 tokens without a price\)/u,
    );
    expect(lines).toContain("This is not a subscription bill.");
  });

  it("подписывает удалённый проект", async () => {
    stubServerApi({
      "v1.system.usage-report.$get": vi.fn(async () =>
        report({
          by: "project",
          rows: [{ ...EMPTY_AMOUNTS, id: "proj_removed", name: null }],
        }),
      ),
    });

    await runCommand(["usage", "report", "--by", "project"], register);

    expect(collectLogLines(vi.mocked(console.log)).join("\n")).toContain(
      "Deleted project",
    );
  });

  it("сообщает, что расхода нет", async () => {
    stubServerApi({
      "v1.system.usage-report.$get": vi.fn(async () => report()),
    });

    await runCommand(["usage", "report"], register);

    expect(collectLogLines(vi.mocked(console.log))).toEqual([
      "No usage recorded for this period.",
    ]);
  });

  it("отклоняет неизвестный период без запроса к серверу", async () => {
    const get = vi.fn();
    stubServerApi({ "v1.system.usage-report.$get": get });

    await expect(
      runCommand(["usage", "report", "--days", "14"], register),
    ).rejects.toThrow("process.exit:1");
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("7, 30, 90"),
    );
    expect(get).not.toHaveBeenCalled();
  });
});
