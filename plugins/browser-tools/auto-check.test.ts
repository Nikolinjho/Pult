import {
  createFakePluginHost,
  makePluginAgentConfigurationContext,
} from "@pult/plugin-sdk/testing";
import { experimental_PultHttpError } from "@pult/plugin-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import plugin from "./server.js";

type Host = ReturnType<typeof createFakePluginHost>;
const hosts: Host[] = [];
afterEach(async () => {
  await Promise.all(
    hosts.splice(0).map((host) => host.harness.lifecycle.dispose()),
  );
  vi.useRealTimers();
});

const garden = "project-garden";

function stub(fake: Host, threads: { id: string; createdAt: number }[]) {
  fake.harness.sdk.stub("projects.get", async ({ projectId }) => {
    if (projectId !== garden)
      throw new experimental_PultHttpError({
        status: 404,
        code: "project_not_found",
        message: "Project not found",
        body: null,
      });
    return { id: garden, name: "Сад" };
  });
  fake.harness.sdk.stub("projects.list", async () => [
    { id: garden, name: "Сад" },
  ]);
  fake.harness.sdk.stub("threads.list", async ({ offset = 0, limit }) =>
    threads.slice(offset, offset + limit),
  );
}

async function setup(threads: { id: string; createdAt: number }[] = []) {
  const fake = createFakePluginHost({
    pluginId: "pult--browser-tools",
    agentSkillIds: ["browser-tools"],
  });
  hosts.push(fake);
  stub(fake, threads);
  await plugin(fake.pult);
  return fake;
}

const call = (host: Host, method: string, input: Record<string, unknown>) =>
  host.harness.behavior.callRpc(method, input);

async function instructions(
  host: Host,
  threadId: string,
  options: { projectId?: string; originPluginId?: string } = {},
) {
  const base = makePluginAgentConfigurationContext();
  const configuration = await host.harness.resolveAgentConfiguration(
    makePluginAgentConfigurationContext({
      thread: { ...base.thread, id: threadId },
      project: { ...base.project, id: options.projectId ?? garden },
      origin: { kind: null, pluginId: options.originPluginId ?? null },
    }),
  );
  return configuration.instructions;
}

describe("автопроверка интерфейса", () => {
  it("без включения не добавляет агенту инструкций", async () => {
    const host = await setup();
    expect(await instructions(host, "thread-new")).toBeNull();
    await call(host, "autoCheckSet", { projectId: garden, url: "" });
    expect(await instructions(host, "thread-new")).toBeNull();
    await expect(
      call(host, "autoCheckGet", { projectId: garden }),
    ).resolves.toEqual({ projectId: garden, enabled: false, url: null });
  });

  it("действует только в новых тредах выбранного проекта и не трогает side chat", async () => {
    const threads = Array.from({ length: 501 }, (_, index) => ({
      id: `thread-old-${index}`,
      createdAt: 1,
    }));
    const host = await setup(threads);
    await call(host, "autoCheckSet", {
      projectId: garden,
      enabled: true,
      url: "http://localhost:3000/beds",
    });
    expect(await instructions(host, "thread-old-0")).toBeNull();
    expect(await instructions(host, "thread-old-500")).toBeNull();
    const text = await instructions(host, "thread-new");
    expect(text).toContain('"http://localhost:3000/beds"');
    expect(text).toContain("browser_errors");
    expect(text).toContain("pult browser capture");
    expect(text).toContain("--host host-test");
    expect(text).toContain("--thread thread-new");
    expect(
      await instructions(host, "thread-new", { projectId: "project-other" }),
    ).toBeNull();
    expect(
      await instructions(host, "thread-new", { originPluginId: "side-chat" }),
    ).toBeNull();
  });

  it("без адреса просит взять его из задачи или запущенного приложения", async () => {
    const host = await setup();
    await call(host, "autoCheckSet", { projectId: garden, enabled: true });
    expect(await instructions(host, "thread-new")).toContain(
      "Take the page address from the task",
    );
  });

  it("выключение сохраняет адрес, а смена адреса не меняет время включения", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const threads = [{ id: "thread-old", createdAt: 500 }];
    const host = await setup(threads);
    await call(host, "autoCheckSet", {
      projectId: garden,
      enabled: true,
      url: "http://localhost:3000",
    });
    threads.push({ id: "thread-new", createdAt: 1_500 });
    vi.setSystemTime(2_000);
    await call(host, "autoCheckSet", {
      projectId: garden,
      enabled: true,
      url: "http://localhost:4000",
    });
    expect(await instructions(host, "thread-new")).toContain("4000");
    await expect(
      call(host, "autoCheckSet", { projectId: garden, enabled: false }),
    ).resolves.toEqual({
      projectId: garden,
      enabled: false,
      url: "http://localhost:4000/",
    });
    expect(await instructions(host, "thread-new")).toBeNull();
  });

  it("после перезапуска помнит настройку и старые треды", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const threads = [{ id: "thread-old", createdAt: 500 }];
    const host = await setup(threads);
    await call(host, "autoCheckSet", { projectId: garden, enabled: true });
    threads.push({ id: "thread-new", createdAt: 1_500 });
    const reloaded = await host.harness.lifecycle.reload(plugin);
    hosts.push(reloaded);
    stub(reloaded, threads);
    expect(await instructions(reloaded, "thread-new")).toBeNull();
    await reloaded.harness.behavior.runService("auto-check-threads").done;
    expect(await instructions(reloaded, "thread-old")).toBeNull();
    expect(await instructions(reloaded, "thread-new")).toContain(
      "# Interface check",
    );
  });

  it("при сбое чтения тредов молчит, пишет предупреждение и просит повтор", async () => {
    const host = await setup();
    await call(host, "autoCheckSet", { projectId: garden, enabled: true });
    const reloaded = await host.harness.lifecycle.reload(plugin);
    hosts.push(reloaded);
    stub(reloaded, []);
    reloaded.harness.sdk.stub("threads.list", async () => {
      throw new Error("Server is busy");
    });
    await expect(
      reloaded.harness.behavior.runService("auto-check-threads").done,
    ).rejects.toThrow("Server is busy");
    expect(await instructions(reloaded, "thread-new")).toBeNull();
    expect(JSON.stringify(reloaded.harness.logEntries)).toContain(
      "Interface check is paused",
    );
  });

  it("не включается, если список тредов прочитать не удалось", async () => {
    const host = await setup();
    host.harness.sdk.stub("threads.list", async () => {
      throw new Error("Server is busy");
    });
    await expect(
      call(host, "autoCheckSet", { projectId: garden, enabled: true }),
    ).rejects.toThrow();
    await expect(
      call(host, "autoCheckGet", { projectId: garden }),
    ).resolves.toMatchObject({ enabled: false });
  });

  it.each([
    "просто текст",
    "file:///etc/hosts",
    "javascript:alert(1)",
    "http://user:pass@localhost:3000",
    `http://localhost/${"a".repeat(2000)}`,
  ])("отклоняет адрес %s", async (url) => {
    const host = await setup();
    await expect(
      call(host, "autoCheckSet", { projectId: garden, enabled: true, url }),
    ).rejects.toThrow(/Page address/);
    await expect(
      call(host, "autoCheckGet", { projectId: garden }),
    ).resolves.toEqual({ projectId: garden, enabled: false, url: null });
  });

  it("битое сохранённое значение читается как выключенная проверка", async () => {
    const fake = createFakePluginHost({
      pluginId: "pult--browser-tools",
      agentSkillIds: ["browser-tools"],
    });
    hosts.push(fake);
    stub(fake, []);
    await fake.pult.storage.kv.set("auto-check", {
      projects: { [garden]: { enabledAt: "вчера" } },
    });
    await plugin(fake.pult);
    await expect(call(fake, "autoCheckList", {})).resolves.toEqual({
      projects: [{ projectId: garden, name: "Сад", enabled: false, url: null }],
    });
  });

  it("удалённого проекта нет в списке, а команда называет причину", async () => {
    const host = await setup();
    await host.pult.storage.kv.set("auto-check", {
      projects: { "project-gone": { enabledAt: 1, url: null } },
    });
    const reloaded = await host.harness.lifecycle.reload(plugin);
    hosts.push(reloaded);
    stub(reloaded, []);
    await expect(call(reloaded, "autoCheckList", {})).resolves.toEqual({
      projects: [{ projectId: garden, name: "Сад", enabled: false, url: null }],
    });
    const run = (...argv: string[]) =>
      reloaded.harness.behavior.runCli(["auto-check", ...argv, "--json"], {});
    const gone = await run("on", "--project", "project-gone");
    expect(gone.exitCode).toBe(1);
    expect(gone.stdout).toContain('"project_not_found"');
    const invalid = await run("on", "--project", garden, "--url", "нет");
    expect(invalid.stdout).toContain('"invalid_url"');
    const saved = await run(
      "on",
      "--project",
      garden,
      "--url",
      "http://localhost:3000",
    );
    expect(JSON.parse(saved.stdout ?? "")).toEqual({
      projectId: garden,
      enabled: true,
      url: "http://localhost:3000/",
    });
    const status = await run("status", "--project", garden);
    expect(JSON.parse(status.stdout ?? "")).toEqual(
      JSON.parse(saved.stdout ?? ""),
    );
  });

  it("одновременные записи двух проектов не теряют друг друга", async () => {
    const host = await setup();
    host.harness.sdk.stub("projects.get", async ({ projectId }) => ({
      id: projectId,
    }));
    await Promise.all(
      [garden, "project-pots"].map((projectId) =>
        call(host, "autoCheckSet", { projectId, enabled: true }),
      ),
    );
    const saved = await host.pult.storage.kv.get<{
      projects: Record<string, unknown>;
    }>("auto-check");
    expect(Object.keys(saved?.projects ?? {})).toEqual([
      garden,
      "project-pots",
    ]);
  });
});
