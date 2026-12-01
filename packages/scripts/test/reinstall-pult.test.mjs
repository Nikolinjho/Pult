import { execFile } from "node:child_process";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished, test } from "vitest";
import {
  reinstallPult,
  verifyPultStorage,
  withInstallLock,
} from "../../../scripts/reinstall-pult.mjs";

async function fixture({ installed = "previous", staged = "next" } = {}) {
  const root = await mkdtemp(join(tmpdir(), "pult-reinstall-test-"));
  onTestFinished(() => rm(root, { force: true, recursive: true }));
  const source = join(root, "build", "Pult.app");
  const destination = join(root, "Applications", "Pult.app");
  const bundleStamp = (bundle) => join(bundle, "stamp");
  for (const [bundle, stamp] of [
    [source, staged],
    [destination, installed],
  ]) {
    if (stamp === null) continue;
    await mkdir(bundle, { recursive: true });
    await writeFile(bundleStamp(bundle), stamp);
  }
  await mkdir(dirname(destination), { recursive: true });
  const actions = [];
  let pid = installed === null ? null : 1;
  let launchId = installed === null ? null : "launch-1";
  let nextPid = 1;
  let clock = 0;

  const system = {
    inspect: (bundle) => readFile(bundleStamp(bundle), "utf8"),
    async verifyStorage() {},
    async copy(sourceBundle, targetBundle) {
      actions.push("stage");
      await cp(sourceBundle, targetBundle, { recursive: true });
    },
    async pid() {
      return pid;
    },
    async quit(expectedPid) {
      assert.equal(pid, expectedPid);
      actions.push(`quit ${pid}`);
      pid = null;
      launchId = null;
    },
    async open(bundle) {
      actions.push(`open ${await system.inspect(bundle)}`);
      pid = ++nextPid;
      launchId = `launch-${pid}`;
    },
    async health() {
      return launchId;
    },
    now: () => clock,
    async sleep(ms) {
      clock += ms;
    },
  };

  return {
    actions,
    args: { source, destination, system },
    readBundle: system.inspect,
  };
}

test("устанавливает сборку, сохраняет предыдущую и пропускает повтор без выхода из Pult", async () => {
  const { actions, args, readBundle } = await fixture();
  const first = await reinstallPult(args);
  assert.equal(first.pid, 2);
  assert.equal(await readBundle(args.destination), "next");
  assert.equal(await readBundle(first.backup), "previous");
  assert.ok(args.system.now() >= 30_000);
  const second = await reinstallPult(args);
  assert.equal(second.status, "already-installed");
  assert.equal(await args.system.pid(), first.pid);
  assert.deepEqual(actions, ["stage", "quit 1", "open next"]);
});

test("отклоняет невалидную подготовленную копию до выхода из Pult", async () => {
  const { actions, args, readBundle } = await fixture();
  const copy = args.system.copy;
  args.system.copy = async (source, target) => {
    await copy(source, target);
    await writeFile(join(target, "stamp"), "damaged");
  };
  await assert.rejects(reinstallPult(args), /signature|staged/i);
  assert.equal(await readBundle(args.destination), "previous");
  assert.equal(await args.system.pid(), 1);
  assert.deepEqual(actions, ["stage"]);
});

test("восстанавливает предыдущую сборку, если новый процесс меняется во время проверки", async () => {
  const { actions, args, readBundle } = await fixture();
  const pid = args.system.pid;
  args.system.pid = async () =>
    (await pid()) === 2 && args.system.now() >= 10_000 ? 3 : pid();
  const quit = args.system.quit;
  args.system.quit = async (observedPid) => {
    if (observedPid === 3) {
      await quit(2);
      return;
    }
    await quit(observedPid);
  };
  await assert.rejects(reinstallPult(args), /PID|process/i);
  assert.equal(await readBundle(args.destination), "previous");
  assert.deepEqual(actions, [
    "stage",
    "quit 1",
    "open next",
    "quit 2",
    "open previous",
  ]);
});

test("после неудачной первой установки убирает новую сборку с рабочего пути", async () => {
  const { actions, args, readBundle } = await fixture({ installed: null });
  args.system.health = async () => null;
  await assert.rejects(reinstallPult(args), /health/i);
  await assert.rejects(readBundle(args.destination), { code: "ENOENT" });
  assert.deepEqual(actions, ["stage", "open next", "quit 2"]);
});

test("сообщает о сбое отката, если восстановленное приложение не отвечает", async () => {
  const { args, readBundle } = await fixture();
  const health = args.system.health;
  args.system.health = async () =>
    (await args.system.pid()) === 1 ? health() : null;
  await assert.rejects(
    reinstallPult(args),
    /installation and rollback failed/i,
  );
  assert.equal(await readBundle(args.destination), "previous");
});

test.skipIf(process.platform !== "darwin")(
  "при занятой блокировке вторая установка завершается без действий",
  async () => {
    const { args } = await fixture();
    let runs = 0;
    await withInstallLock(args.destination, async () => {
      runs++;
      await assert.rejects(
        withInstallLock(args.destination, () => {
          runs++;
        }),
        /already running/i,
      );
    });
    await withInstallLock(args.destination, () => {
      runs++;
    });
    assert.equal(runs, 2);
  },
);

test("отклоняет сборку с bb.db до остановки рабочего Pult", async () => {
  const { actions, args, readBundle } = await fixture();
  args.system.verifyStorage = async () => {
    throw new Error("Pult must use pult.db; candidate selects bb.db.");
  };

  await assert.rejects(reinstallPult(args), /pult\.db.*bb\.db/i);

  assert.equal(await readBundle(args.destination), "previous");
  assert.equal(await args.system.pid(), 1);
  assert.ok(!actions.some((action) => action.startsWith("quit")));
});

test("повторная установка тоже отклоняет несовместимую сборку", async () => {
  const { actions, args } = await fixture({
    installed: "same",
    staged: "same",
  });
  args.system.verifyStorage = async () => {
    throw new Error("Pult must use pult.db; candidate selects bb.db.");
  };

  await assert.rejects(reinstallPult(args), /pult\.db.*bb\.db/i);

  assert.deepEqual(actions, []);
});

test("проверяет путь базы исполняемого приложения и отклоняет bb.db", async () => {
  const { args } = await fixture();
  const binary = join(args.source, "Contents/MacOS/Pult");
  const entry = join(
    args.source,
    "Contents/Resources/app.asar.unpacked/node_modules/bb-app/server/dist/index.js",
  );
  await mkdir(dirname(binary), { recursive: true });
  await mkdir(dirname(entry), { recursive: true });
  await symlink(process.execPath, binary);
  const body = (name) =>
    `if (process.argv.includes("--print-storage-config")) process.stdout.write(JSON.stringify({dataDir: process.env.BB_DATA_DIR, databasePath: process.env.BB_DATA_DIR + "/${name}"}));`;
  await writeFile(entry, body("bb.db"));

  await assert.rejects(
    verifyPultStorage(args.source),
    /pult\.db.*incompatible/i,
  );

  await writeFile(entry, body("pult.db"));
  await verifyPultStorage(args.source);
});

test("не запускает старую сборку без диагностики хранилища", async () => {
  const { args } = await fixture();
  const entry = join(
    args.source,
    "Contents/Resources/app.asar.unpacked/node_modules/bb-app/server/dist/index.js",
  );
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, "throw new Error('must not launch');");

  await assert.rejects(verifyPultStorage(args.source), /storage preflight/i);
});

test("отклоняет повреждённую конфигурацию подготовленной копии до остановки Pult", async () => {
  const { args, actions } = await fixture();
  args.system.verifyStorage = async (bundle) => {
    if (bundle !== args.source)
      throw new Error("Staged storage is incompatible with pult.db.");
  };

  await assert.rejects(reinstallPult(args), /storage.*pult\.db/i);

  assert.deepEqual(actions, ["stage"]);
  assert.equal(await args.system.pid(), 1);
});

test("проверяет хранилище вне Pult без унаследованных портов и режима запуска", async () => {
  const { args } = await fixture();
  const binary = join(args.source, "Contents/MacOS/Pult");
  const entry = join(
    args.source,
    "Contents/Resources/app.asar.unpacked/node_modules/bb-app/server/dist/index.js",
  );
  await mkdir(dirname(binary), { recursive: true });
  await mkdir(dirname(entry), { recursive: true });
  await symlink(process.execPath, binary);
  await writeFile(
    entry,
    `
    if (!process.env.BB_HOST_DAEMON_PORT) throw new Error("BB_HOST_DAEMON_PORT is required");
    if (process.env.NODE_ENV !== "production") throw new Error("Production mode is required");
    if (process.argv.includes("--print-storage-config")) process.stdout.write(JSON.stringify({dataDir: process.env.BB_DATA_DIR, databasePath: process.env.BB_DATA_DIR + "/pult.db"}));
  `,
  );
  const moduleUrl = new URL(
    "../../../scripts/reinstall-pult.mjs",
    import.meta.url,
  ).href;

  await promisify(execFile)(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { verifyPultStorage } from ${JSON.stringify(moduleUrl)}; await verifyPultStorage(process.argv[1]);`,
      args.source,
    ],
    {
      env: {
        HOME: process.env.HOME,
        PATH: process.env.PATH,
        NODE_ENV: "development",
      },
      timeout: 20_000,
    },
  );
});
