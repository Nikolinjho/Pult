import {
  chmod,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MANAGED_STATE_FILE, ManagedTailscale } from "./connection.js";
import { execTailscale } from "./tailscale-cli.js";

const directories: string[] = [];
const runtimes: ManagedTailscale[] = [];

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose();
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function fixture(daemonBody?: string, stateDirectory?: string) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pult-tailscale-"));
  directories.push(directory);
  const cliPath = path.join(directory, "tailscale");
  const node = JSON.stringify({ BackendState: "NeedsLogin" });
  await writeFile(
    cliPath,
    `#!/bin/sh\ncase "$*" in *status*) printf '%s' '${node}';; esac\n`,
  );
  await writeFile(
    path.join(directory, "tailscaled"),
    daemonBody ??
      `#!${process.execPath}\nconst fs = require('node:fs');\nconst net = require('node:net');\nfs.writeFileSync(process.env.CAPTURE, process.argv.slice(2).join('\\n') + '\\n');\nfs.writeFileSync(process.env.CAPTURE + '.env', process.env.TS_BIND_TO_INTERFACE_BY_ROUTE);\nnet.createServer().listen(process.argv.find(arg => arg.startsWith('--socket=')).slice(9));\n`,
  );
  await chmod(cliPath, 0o755);
  await chmod(path.join(directory, "tailscaled"), 0o755);
  const capture = path.join(directory, "args");
  const runtime = new ManagedTailscale({
    directory: () => directory,
    ...(stateDirectory === undefined
      ? {}
      : { stateDirectory: () => stateDirectory }),
    platform: "darwin",
    env: { ...process.env, PULT_TAILSCALE_SOCKET: "", CAPTURE: capture },
    locate: async () => execTailscale(cliPath),
    startupMs: 1_000,
  });
  runtimes.push(runtime);
  return { runtime, cli: execTailscale(cliPath), directory, capture };
}

describe.skipIf(process.platform === "win32")(
  "служба Tailscale под управлением Pult",
  () => {
    it("хранит вход управляемой службы в каталоге данных с правами только владельца", async () => {
      const stateRoot = await mkdtemp(path.join(os.tmpdir(), "pult-ts-state-"));
      directories.push(stateRoot);
      const stateDirectory = path.join(stateRoot, "tailscaled");
      const { runtime, cli, capture } = await fixture(undefined, stateDirectory);
      expect(await runtime.hasSavedLogin()).toBe(false);
      await runtime.start(cli).catch(() => undefined);
      await expect
        .poll(() => readFile(capture, "utf8").catch(() => ""))
        .toContain("--state=");
      const args = (await readFile(capture, "utf8")).split("\n");
      expect(args).toContain(
        `--state=${path.join(stateDirectory, MANAGED_STATE_FILE)}`,
      );
      expect(args).toContain(`--statedir=${stateDirectory}`);
      expect(args).not.toContain("--state=mem:");
      expect((await stat(stateDirectory)).mode & 0o777).toBe(0o700);
      await writeFile(path.join(stateDirectory, MANAGED_STATE_FILE), "{}", {
        mode: 0o600,
      });
      expect(await runtime.hasSavedLogin()).toBe(true);
      await runtime.dispose();
      expect(
        (await stat(path.join(stateDirectory, MANAGED_STATE_FILE))).isFile(),
      ).toBe(true);
    });

    it("запускает отдельный процесс без сохранения ключей и повторно использует его", async () => {
      const { runtime, cli, capture, directory } = await fixture();
      expect(await runtime.canStart(cli)).toBe(true);
      await runtime.start(cli);
      await runtime.start(cli);
      expect(runtime.managed).toBe(true);
      expect((await readFile(capture, "utf8")).split("\n")).toEqual(
        expect.arrayContaining([
          "--tun=userspace-networking",
          "--state=mem:",
          "--port=0",
        ]),
      );
      expect(await readFile(`${capture}.env`, "utf8")).toBe("1");
      expect((await runtime.locate())?.path).toBe(cli.path);
      await runtime.dispose();
      expect(runtime.managed).toBe(false);
      expect(
        (await readdir(directory)).some((name) => name.startsWith("pult-ts-")),
      ).toBe(false);
    });

    it("закрывает зависший HTTPS-туннель после отмены проверки", async () => {
      const { runtime, cli, directory } = await fixture();
      await runtime.start(cli);
      const managed = await runtime.locate();
      if (!managed?.fetchHealth) throw new Error("Нет управляемого транспорта");
      const marker = path.join(directory, "probe");
      await writeFile(
        cli.path,
        `#!${process.execPath}
const fs = require("node:fs");
const marker = ${JSON.stringify(marker)};
process.on("SIGTERM", () => {
  fs.writeFileSync(marker + ".closed", "yes");
  process.exit();
});
fs.writeFileSync(marker, JSON.stringify(process.argv.slice(2)));
setInterval(() => {}, 1000);
`,
      );
      const abort = new AbortController();
      const request = managed.fetchHealth(
        "https://node.example.test:8443/health",
        abort.signal,
      );
      const outcome = expect(request).rejects.toThrow();
      try {
        await expect
          .poll(() => readFile(marker, "utf8").catch(() => ""))
          .toContain("node.example.test");
        const args: unknown = JSON.parse(await readFile(marker, "utf8"));
        expect(args).toEqual([
          "--socket",
          expect.stringContaining("ts.sock"),
          "nc",
          "node.example.test",
          "8443",
        ]);
      } finally {
        abort.abort();
      }
      await outcome;
      await expect
        .poll(() => readFile(marker + ".closed", "utf8").catch(() => ""))
        .toBe("yes");
    });

    it("останавливает зависший запуск и удаляет временные файлы", async () => {
      const { runtime, cli, directory } = await fixture(
        `#!${process.execPath}\nsetInterval(() => {}, 1000);\n`,
      );
      await expect(runtime.start(cli)).rejects.toThrow(/did not become ready/u);
      expect(runtime.managed).toBe(false);
      expect(
        (await readdir(directory)).some((name) => name.startsWith("pult-ts-")),
      ).toBe(false);
    });

    it("использует Homebrew, если выбранный GUI-клиент не может запустить службу", async () => {
      const { cli, directory } = await fixture();
      const gui = execTailscale(
        "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
      );
      const runtime = new ManagedTailscale({
        platform: "darwin",
        directory: () => directory,
        env: {
          ...process.env,
          PULT_TAILSCALE_SOCKET: "",
          PULT_TAILSCALE_CLI: "",
          CAPTURE: path.join(directory, "fallback-args"),
        },
        candidates: [cli.path],
        locate: async () => gui,
      });
      runtimes.push(runtime);
      expect(await runtime.canStart(gui)).toBe(true);
      await runtime.start(gui);
      expect(runtime.managed).toBe(true);
      expect((await runtime.locate())?.path).toBe(cli.path);
    });

    it("сообщает об аварийном завершении процесса без вывода его логов", async () => {
      const { runtime, cli } = await fixture(
        '#!/bin/sh\necho "private daemon output" >&2\nexit 3\n',
      );
      await expect(runtime.start(cli)).rejects.toThrow(
        /Tailscale service exited/u,
      );
      expect(runtime.managed).toBe(false);
    });

    it("не запускает службу вместо явно заданного внешнего сокета", async () => {
      const { cli, directory } = await fixture();
      const runtime = new ManagedTailscale({
        directory: () => directory,
        platform: "darwin",
        env: { PULT_TAILSCALE_SOCKET: "/external/tailscaled.sock" },
        locate: async () => cli,
      });
      runtimes.push(runtime);
      expect(await runtime.canStart(cli)).toBe(false);
      await expect(runtime.start(cli)).rejects.toThrow(/Start Tailscale on/u);
    });
  },
);
