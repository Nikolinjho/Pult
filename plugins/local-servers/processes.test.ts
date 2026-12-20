import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { expect, it } from "vitest";
import { discover, stopServer } from "./processes.js";

it.skipIf(!["darwin", "linux"].includes(process.platform)).each([
  {
    source: "workspace",
    env: {},
    label: "запрашивает подтверждение для внешнего процесса",
  },
  {
    source: "thread",
    env: { PULT_THREAD_ID: "harbor-thread" },
    label: "находит сервер агента",
  },
  {
    source: "thread",
    env: { PULT_TERMINAL_SESSION_ID: "harbor-shell" },
    label: "находит сервер терминала треда",
  },
  {
    source: "other",
    env: { PULT_THREAD_ID: "somebody-else" },
    label: "скрывает процесс другого треда",
  },
])(
  "$label и проверяет освобождение порта",
  async ({ source, env }) => {
    const workspace = await mkdtemp(join(tmpdir(), "harbor-listener-"));
    const child = spawn(
      process.execPath,
      [
        "-e",
        "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>console.log(s.address().port));",
        "PULT_THREAD_ID=harbor-thread",
      ],
      { cwd: workspace, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    const exit = once(child, "exit");
    const scope = {
      threadId: "harbor-thread",
      terminalIds: ["harbor-shell"],
      path: workspace,
    };
    try {
      const [line] = await once(
        createInterface({ input: child.stdout }),
        "line",
      );
      const rows = await discover(scope);
      const row = rows.find(
        (row) => row.pid === child.pid && row.port === Number(line),
      );
      if (source === "other") {
        expect(row).toBeUndefined();
        return;
      }
      expect(row?.source).toBe(source);
      if (!row) throw new Error("Missing test listener");
      expect(row.command).toContain("PULT_THREAD_ID=harbor-thread");
      expect(row.command).not.toMatch(/^PULT_|\sPATH=/);
      expect(row.startedAt).not.toBeNull();
      expect(Math.abs(Date.now() - (row.startedAt ?? 0))).toBeLessThan(60_000);
      await expect(
        stopServer({
          ...scope,
          identity: "0".repeat(64),
          confirmExternal: true,
        }),
      ).rejects.toThrow("listener changed");
      if (source === "workspace")
        await expect(
          stopServer({
            ...scope,
            identity: row.identity,
            confirmExternal: false,
          }),
        ).rejects.toThrow("Confirm stopping");
      await expect(
        stopServer({
          ...scope,
          identity: row.identity,
          confirmExternal: source === "workspace",
        }),
      ).resolves.toEqual({ stopped: true });
      await exit;
      expect(
        (await discover(scope)).some((item) => item.identity === row.identity),
      ).toBe(false);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exit;
      await rm(workspace, { recursive: true, force: true });
    }
  },
  30_000,
);

it.skipIf(!["darwin", "linux"].includes(process.platform))(
  "отклоняет старое подтверждение после открытия второго порта и проверяет оба порта после остановки",
  async () => {
    const path = await mkdtemp(join(tmpdir(), "harbor-ports-"));
    const scope = { threadId: "harbor", terminalIds: [], path };
    const child = spawn(
      process.execPath,
      [
        "-e",
        `function listen() {
          const s = require("node:net").createServer();
          s.listen(0, "127.0.0.1", () => console.log(s.address().port));
        }
        process.stdin.once("data", listen);
        listen();`,
      ],
      { cwd: path, env: { PULT_THREAD_ID: scope.threadId } },
    );
    const exit = once(child, "exit");
    const lines = createInterface({ input: child.stdout });
    const owned = async () =>
      (await discover(scope)).filter((row) => row.pid === child.pid);
    try {
      const [first] = await once(lines, "line");
      const [initial] = await owned();
      expect(initial.port).toBe(Number(first));
      const next = once(lines, "line");
      child.stdin.write("another");
      const [second] = await next;
      await expect(
        stopServer({
          ...scope,
          identity: initial.identity,
          confirmExternal: false,
        }),
      ).rejects.toThrow("listener changed");
      const rows = await owned();
      expect(rows.map((row) => row.port)).toEqual(
        [Number(first), Number(second)].sort((a, b) => a - b),
      );
      expect(new Set(rows.map((row) => row.identity)).size).toBe(2);
      await expect(
        stopServer({
          ...scope,
          identity: rows[0].identity,
          confirmExternal: false,
        }),
      ).resolves.toEqual({ stopped: true });
      await exit;
      expect(await owned()).toEqual([]);
    } finally {
      lines.close();
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exit;
      await rm(path, { recursive: true, force: true });
    }
  },
  30_000,
);
