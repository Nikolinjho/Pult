import { describe, expect, it, vi } from "vitest";
import type { FeatureCatalogEntry, FeatureCatalogResponse } from "@pult/domain";
import {
  collectLogLines,
  runCommand,
  setupCommandOutputTestEnvironment,
  stubServerApi,
} from "../helpers/command-output-harness.js";
import type { CommandRegistrar } from "../helpers/command-output-harness.js";
import { registerGuideCommand } from "../../commands/guide.js";

function feature(
  overrides: Partial<FeatureCatalogEntry> & { id: string },
): FeatureCatalogEntry {
  return {
    pluginId: "acme",
    section: "Threads",
    title: overrides.id,
    description: "Does a thing.",
    where: "Sidebar",
    cli: null,
    show: null,
    exploredOn: null,
    since: "2026-11-01",
    explored: false,
    isNew: false,
    ...overrides,
  };
}

const CATALOG: FeatureCatalogResponse = {
  sections: ["Threads", "Code review"],
  lastOpenedAt: null,
  features: [
    feature({
      id: "acme/snooze",
      title: "Snooze",
      where: "Thread menu → Snooze",
      cli: "pult thread snooze <id> --until 2h",
      explored: true,
    }),
    feature({
      id: "acme/board",
      title: "Board",
      section: "Code review",
      where: "Navigation → Board",
      isNew: true,
      since: "2026-12-05",
    }),
    feature({ id: "other/board", pluginId: "other", title: "Other board" }),
  ],
};

const register: CommandRegistrar = (program) =>
  registerGuideCommand(program, () => "http://server");

describe("pult guide features", () => {
  setupCommandOutputTestEnvironment();

  it("печатает каталог по разделам с отметками, New, местом и командой", async () => {
    stubServerApi({ "v1.system.features.$get": vi.fn(async () => CATALOG) });
    await runCommand(["guide", "features"], register);
    const output = collectLogLines(vi.mocked(console.log)).join("\n");
    expect(output).toContain("Explored 1 of 3 · 1 new to explore");
    expect(output).toContain(
      "Threads\n  [x] Snooze  (acme/snooze)\n      Does a thing.\n      Where: Thread menu → Snooze\n      CLI: pult thread snooze <id> --until 2h",
    );
    expect(output).toContain("Code review\n  [ ] Board  New  (acme/board)");
  });

  it("фильтрует по --new и --section без учёта регистра", async () => {
    stubServerApi({ "v1.system.features.$get": vi.fn(async () => CATALOG) });
    await runCommand(["guide", "features", "--new", "--json"], register);
    await runCommand(
      ["guide", "features", "--section", "threads", "--json"],
      register,
    );
    const [fresh, threads] = collectLogLines(vi.mocked(console.log)).map(
      (line) => JSON.parse(line) as FeatureCatalogResponse,
    );
    expect(fresh?.features.map((entry) => entry.id)).toEqual(["acme/board"]);
    expect(threads?.features.map((entry) => entry.id)).toEqual([
      "acme/snooze",
      "other/board",
    ]);
  });

  it("отклоняет неизвестный раздел и называет существующие", async () => {
    stubServerApi({ "v1.system.features.$get": vi.fn(async () => CATALOG) });
    await expect(
      runCommand(["guide", "features", "--section", "Nope"], register),
    ).rejects.toThrow("process.exit:1");
    const errors = collectLogLines(vi.mocked(console.error)).join("\n");
    expect(errors).toContain("Unknown section 'Nope'");
    expect(errors).toContain("Threads, Code review");
  });

  it("отмечает фичу по короткому id и снимает отметку", async () => {
    const put = vi.fn(async ({ json }: { json: { id: string } }) => ({
      ...CATALOG,
      features: CATALOG.features.map((entry) =>
        entry.id === json.id ? { ...entry, explored: true } : entry,
      ),
    }));
    stubServerApi({
      "v1.system.features.$get": vi.fn(async () => CATALOG),
      "v1.system.features.explored.$put": put,
    });
    await runCommand(["guide", "features", "done", "snooze"], register);
    await runCommand(["guide", "features", "undone", "acme/board"], register);
    expect(put.mock.calls.map(([request]) => request)).toEqual([
      { json: { id: "acme/snooze", explored: true } },
      { json: { id: "acme/board", explored: false } },
    ]);
    expect(collectLogLines(vi.mocked(console.log))[0]).toBe(
      "Snooze (acme/snooze) is explored.",
    );
  });

  it("не пишет ничего при неоднозначном или неизвестном id", async () => {
    const put = vi.fn();
    stubServerApi({
      "v1.system.features.$get": vi.fn(async () => CATALOG),
      "v1.system.features.explored.$put": put,
    });
    await expect(
      runCommand(["guide", "features", "done", "board"], register),
    ).rejects.toThrow("process.exit:1");
    await expect(
      runCommand(["guide", "features", "done", "missing"], register),
    ).rejects.toThrow("process.exit:1");
    const errors = collectLogLines(vi.mocked(console.error)).join("\n");
    expect(errors).toContain("matches several features");
    expect(errors).toContain("acme/board, other/board");
    expect(errors).toContain("Unknown feature 'missing'");
    expect(put).not.toHaveBeenCalled();
  });

  it("не принимает фильтры фич в других главах", async () => {
    await expect(
      runCommand(["guide", "threads", "--new"], register),
    ).rejects.toThrow("process.exit:1");
    expect(collectLogLines(vi.mocked(console.error)).join("\n")).toContain(
      "--new and --section apply to `pult guide features` only.",
    );
  });
});
