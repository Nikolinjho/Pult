import { describe, expect, it, vi } from "vitest";
import {
  createBrowserToolsCli,
  type AutoCheckRequest,
  type BrowserToolsRequest,
} from "./cli.js";
import type { PluginCliResult, PluginCliContext } from "@pult/plugin-sdk";

function setup() {
  const execute = vi.fn(
    async (
      _request: BrowserToolsRequest,
      _context: PluginCliContext,
    ): Promise<PluginCliResult> => ({ exitCode: 0, stdout: "{}" }),
  );
  const autoCheck = vi.fn(
    async (_request: AutoCheckRequest): Promise<PluginCliResult> => ({
      exitCode: 0,
      stdout: "{}",
    }),
  );
  const cli = createBrowserToolsCli({ execute, autoCheck });
  const invoke = (argv: string[], threadId: string | null = "thread") =>
    Promise.resolve(cli.run(argv, threadId === null ? {} : { threadId }));
  return { execute, autoCheck, cli, invoke };
}

describe("Команды браузера", () => {
  it("передаёт точную цель и глубину снимка", async () => {
    const h = setup();
    const result = await h.invoke([
      "snapshot",
      "--host",
      "host",
      "--instance",
      "native",
      "--generation",
      "generation",
      "--tab",
      "tab",
      "--depth",
      "20",
    ]);
    expect(result.exitCode).toBe(0);
    expect(h.execute.mock.calls[0]).toEqual([
      {
        method: "snapshot",
        input: {
          threadId: "thread",
          target: {
            hostId: "host",
            instanceId: "native",
            generation: "generation",
            tabId: "tab",
          },
          depth: 20,
        },
      },
      { threadId: "thread" },
    ]);
    expect((await h.invoke(["snapshot", "--host", "host"])).exitCode).toBe(1);
    expect(
      (
        await h.invoke([
          "snapshot",
          "--host",
          "host",
          "--instance",
          "native",
          "--generation",
          "generation",
          "--tab",
          "tab",
          "--depth",
          "41",
        ])
      ).exitCode,
    ).toBe(1);
  });

  it("привязывает команды к треду и запрещает подмену контекста", async () => {
    const h = setup();
    expect((await h.invoke(["tabs"])).exitCode).toBe(0);
    expect(h.execute.mock.calls[0]?.[0]).toEqual({
      method: "tabs",
      input: { threadId: "thread" },
    });
    expect((await h.invoke(["tabs", "--thread", "other"])).exitCode).toBe(1);
    expect((await h.invoke(["tabs"], null)).exitCode).toBe(1);
    expect(
      (await h.invoke(["tabs", "--thread", "explicit"], null)).exitCode,
    ).toBe(0);
  });

  it("читает ошибки страницы и перезагружает её только по флагу", async () => {
    const h = setup();
    const snapshotId = "4c016e47-c263-4393-9c90-a201f7ecb16f";
    await h.invoke(["errors", snapshotId]);
    await h.invoke(["errors", snapshotId, "--reload", "--json"]);
    expect(h.execute.mock.calls.map(([request]) => request)).toEqual(
      [false, true].map((reload) => ({
        method: "errors",
        input: { threadId: "thread", snapshotId, reload },
      })),
    );
    expect((await h.invoke(["errors"])).exitCode).toBe(1);
  });

  it("включает, выключает и показывает автопроверку выбранного проекта", async () => {
    const h = setup();
    const project = ["--project", "project-garden"];
    await h.invoke(
      ["auto-check", "on", ...project, "--url", "http://localhost:3000"],
      null,
    );
    await h.invoke(["auto-check", "on", ...project], null);
    await h.invoke(["auto-check", "off", ...project], null);
    await h.invoke(["auto-check", "status", ...project], null);
    expect(h.autoCheck.mock.calls.map(([request]) => request)).toEqual([
      {
        action: "on",
        projectId: "project-garden",
        url: "http://localhost:3000",
      },
      { action: "on", projectId: "project-garden" },
      { action: "off", projectId: "project-garden" },
      { action: "status", projectId: "project-garden" },
    ]);
    expect((await h.invoke(["auto-check", "on"])).exitCode).toBe(1);
    expect((await h.invoke(["auto-check"])).exitCode).toBe(1);
  });

  it("разбирает ссылки и значение ввода без изменения строки", async () => {
    const h = setup();
    const snapshotId = "4c016e47-c263-4393-9c90-a201f7ecb16f";
    expect(
      (await h.invoke(["fill", snapshotId, "e3", "--value", " Ника\nПривет "]))
        .exitCode,
    ).toBe(0);
    expect(h.execute.mock.calls[0]?.[0]).toEqual({
      method: "fill",
      input: {
        threadId: "thread",
        snapshotId,
        ref: "e3",
        value: " Ника\nПривет ",
      },
    });
    expect((await h.invoke(["click", snapshotId])).exitCode).toBe(1);
    const help = await h.invoke(["fill", "--help"]);
    expect(help.stdout).toContain("--value-stdin");
    expect((await h.invoke(["tabs", "--tab", "x"])).exitCode).toBe(1);
  });
});
