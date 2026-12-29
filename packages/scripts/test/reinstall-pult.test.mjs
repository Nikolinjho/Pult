import { execFile } from "node:child_process";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import {
  appendFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { onTestFinished, test } from "vitest";
import {
  assertOutsidePultThread,
  parseInstallArgs,
  reinstallPult,
  selectBusyThreads,
  selectPultInstance,
  startBackgroundInstall,
  verifyPultStorage,
  withInstallLock,
} from "../../../scripts/reinstall-pult.mjs";

async function fixture({
  installed = "previous",
  staged = "next",
  running = installed !== null,
} = {}) {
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
  let pid = running ? 1 : null;
  let launchId = running ? "launch-1" : null;
  let nextPid = 1;
  let clock = 0;

  const system = {
    inspect: (bundle) => readFile(bundleStamp(bundle), "utf8"),
    async verifyStorage() {},
    async signingIdentity() {
      return null;
    },
    async sign(bundle, identity) {
      actions.push("sign");
      await writeFile(
        bundleStamp(bundle),
        `${await system.inspect(bundle)} by ${identity}`,
      );
    },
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
    async busyThreads() {
      return [];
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

test("подписывает подготовленную копию до выхода из Pult и не меняет исходную сборку", async () => {
  const { actions, args, readBundle } = await fixture();
  args.system.signingIdentity = async () => "local";
  const first = await reinstallPult(args);
  assert.equal(first.status, "installed");
  assert.equal(await readBundle(args.source), "next");
  assert.equal(await readBundle(args.destination), "next by local");
  assert.deepEqual(actions, ["stage", "sign", "quit 1", "open next by local"]);
  const second = await reinstallPult(args);
  assert.equal(second.status, "already-installed");
  assert.equal(await args.system.pid(), first.pid);
  assert.deepEqual(actions.slice(4), ["stage", "sign"]);
  assert.deepEqual(await readdir(dirname(args.destination)), [
    basename(dirname(first.backup)),
    "Pult.app",
  ]);
});

test("переподписывает уже установленную сборку, когда появился сертификат", async () => {
  const { args, readBundle } = await fixture({
    installed: "same",
    staged: "same",
  });
  args.system.signingIdentity = async () => "local";
  assert.equal((await reinstallPult(args)).status, "installed");
  assert.equal(await readBundle(args.destination), "same by local");
});

test("при сбое подписи оставляет Pult работать в прежней сборке", async () => {
  const { actions, args, readBundle } = await fixture();
  args.system.signingIdentity = async () => "local";
  args.system.sign = async () => {
    throw new Error("keychain is locked");
  };
  await assert.rejects(reinstallPult(args), /keychain is locked/);
  assert.equal(await readBundle(args.destination), "previous");
  assert.equal(await args.system.pid(), 1);
  assert.deepEqual(actions, ["stage"]);
});

test("готовит данные между выходом из Pult и заменой, а при сбое возвращает прежнюю сборку", async () => {
  const { actions, args, readBundle } = await fixture();
  await assert.rejects(
    reinstallPult({
      ...args,
      beforeSwap: async () => {
        assert.equal(await args.system.pid(), null);
        assert.equal(await readBundle(args.destination), "previous");
        actions.push("prepare");
        throw new Error("no space");
      },
    }),
    /no space/,
  );
  assert.equal(await readBundle(args.destination), "previous");
  assert.deepEqual(actions, ["stage", "quit 1", "prepare", "open previous"]);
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

function failPidQueries(system, { after, count, every = 1 }) {
  const pid = system.pid;
  let calls = 0;
  let failures = 0;
  system.pid = async () => {
    const current = await pid();
    if (current === null || current < after) return current;
    calls++;
    if (failures < count && calls % every === 0) {
      failures++;
      throw new Error("More than one Pult process is running from this bundle");
    }
    return current;
  };
}

test("переживает кратковременный второй процесс Pult при первом запуске новой сборки", async () => {
  const { actions, args, readBundle } = await fixture({ running: false });
  failPidQueries(args.system, { after: 2, count: 3 });
  const result = await reinstallPult(args);
  assert.equal(result.status, "installed");
  assert.equal(result.pid, 2);
  assert.equal(await readBundle(args.destination), "next");
  assert.equal(await readBundle(result.backup), "previous");
  assert.deepEqual(actions, ["stage", "open next"]);
});

test("доводит откат до конца, если запрос процессов временно падает во время отката", async () => {
  const { actions, args, readBundle } = await fixture();
  const health = args.system.health;
  args.system.health = async () => {
    const launchId = await health();
    return launchId === "launch-2" ? null : launchId;
  };
  failPidQueries(args.system, { after: 2, count: 50, every: 2 });
  const failure = await reinstallPult(args).then(
    () => null,
    (error) => error,
  );
  assert.ok(failure instanceof Error);
  assert.ok(!(failure instanceof AggregateError), failure.message);
  assert.match(failure.message, /did not start/);
  assert.equal(await readBundle(args.destination), "previous");
  assert.deepEqual(actions, [
    "stage",
    "quit 1",
    "open next",
    "quit 2",
    "open previous",
  ]);
});

test("не считает дочерний процесс Pult вторым экземпляром", () => {
  const parents = new Map([
    [71144, 1],
    [71375, 71144],
    [71376, 71375],
    [72010, 71376],
  ]);
  assert.equal(selectPultInstance([], parents), null);
  assert.equal(selectPultInstance([71144], parents), 71144);
  assert.equal(selectPultInstance([72010, 71144], parents), 71144);
  assert.throws(
    () => selectPultInstance([71144, 80000], new Map([...parents, [80000, 1]])),
    /More than one Pult process/,
  );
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

test("отклоняет сборку с pult.db до остановки рабочего Pult", async () => {
  const { actions, args, readBundle } = await fixture();
  args.system.verifyStorage = async () => {
    throw new Error("Pult must use pult.db; candidate selects pult.db.");
  };

  await assert.rejects(reinstallPult(args), /pult\.db.*pult\.db/i);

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
    throw new Error("Pult must use pult.db; candidate selects pult.db.");
  };

  await assert.rejects(reinstallPult(args), /pult\.db.*pult\.db/i);

  assert.deepEqual(actions, []);
});

test("проверяет путь базы исполняемого приложения и отклоняет чужое имя базы", async () => {
  const { args } = await fixture();
  const binary = join(args.source, "Contents/MacOS/Pult");
  const entry = join(
    args.source,
    "Contents/Resources/app.asar.unpacked/node_modules/pult-app/server/dist/index.js",
  );
  await mkdir(dirname(binary), { recursive: true });
  await mkdir(dirname(entry), { recursive: true });
  await symlink(process.execPath, binary);
  const body = (name) =>
    `if (process.argv.includes("--print-storage-config")) process.stdout.write(JSON.stringify({dataDir: process.env.PULT_DATA_DIR, databasePath: process.env.PULT_DATA_DIR + "/${name}"}));`;
  await writeFile(entry, body("other.db"));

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
    "Contents/Resources/app.asar.unpacked/node_modules/pult-app/server/dist/index.js",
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
    "Contents/Resources/app.asar.unpacked/node_modules/pult-app/server/dist/index.js",
  );
  await mkdir(dirname(binary), { recursive: true });
  await mkdir(dirname(entry), { recursive: true });
  await symlink(process.execPath, binary);
  await writeFile(
    entry,
    `
    if (!process.env.PULT_HOST_DAEMON_PORT) throw new Error("PULT_HOST_DAEMON_PORT is required");
    if (process.env.NODE_ENV !== "production") throw new Error("Production mode is required");
    if (process.argv.includes("--print-storage-config")) process.stdout.write(JSON.stringify({dataDir: process.env.PULT_DATA_DIR, databasePath: process.env.PULT_DATA_DIR + "/pult.db"}));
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

const busyThread = {
  id: "thr_alpha",
  title: "Refactor billing",
  status: "active",
};

test("отказывается переустанавливать, пока в Pult есть активный тред, и не трогает приложение", async () => {
  const { actions, args, readBundle } = await fixture();
  args.system.busyThreads = async () => [busyThread];
  await assert.rejects(
    reinstallPult(args),
    /active threads[\s\S]*thr_alpha[\s\S]*--wait-for-threads/,
  );
  assert.equal(await readBundle(args.destination), "previous");
  assert.equal(await args.system.pid(), 1);
  assert.deepEqual(actions, ["stage"]);
});

test("с ожиданием дожидается, пока треды освободятся, и только потом выходит из Pult", async () => {
  const { actions, args, readBundle } = await fixture();
  let checks = 0;
  const waits = [];
  args.system.busyThreads = async () => {
    checks += 1;
    if (checks <= 2) return [busyThread];
    actions.push("threads idle");
    return [];
  };
  const result = await reinstallPult({
    ...args,
    activeThreads: "wait",
    onWaitForThreads: (busy) => waits.push(busy.map((thread) => thread.id)),
    onRestart: () => actions.push("restart"),
  });
  assert.equal(result.status, "installed");
  assert.equal(await readBundle(args.destination), "next");
  assert.deepEqual(waits, [["thr_alpha"]]);
  assert.deepEqual(actions, [
    "stage",
    "threads idle",
    "restart",
    "quit 1",
    "open next",
  ]);
});

test("не спрашивает про треды, если Pult не запущен", async () => {
  const { args } = await fixture({ running: false });
  args.system.busyThreads = async () => {
    throw new Error("must not be called");
  };
  const result = await reinstallPult(args);
  assert.equal(result.status, "installed");
});

test("ошибка проверки тредов останавливает установку до выхода из Pult", async () => {
  const { actions, args } = await fixture();
  args.system.busyThreads = async () => {
    throw new Error("Could not check Pult for active threads");
  };
  await assert.rejects(reinstallPult(args), /Could not check/);
  assert.equal(await args.system.pid(), 1);
  assert.deepEqual(actions, ["stage"]);
});

test("в режиме ожидания переживает временные сбои проверки и не выходит из Pult без успешного ответа", async () => {
  const { actions, args } = await fixture();
  const answers = ["fail", "busy", "fail", "fail", "idle"];
  const failures = [];
  args.system.busyThreads = async () => {
    const answer = answers.shift();
    if (answer === "fail") throw new Error("Could not check Pult");
    if (answer === "busy") return [busyThread];
    actions.push("threads idle");
    return [];
  };
  const result = await reinstallPult({
    ...args,
    activeThreads: "wait",
    onThreadCheckFailed: (error) => failures.push(error.message),
  });
  assert.equal(result.status, "installed");
  assert.equal(failures.length, 3);
  assert.deepEqual(actions, ["stage", "threads idle", "quit 1", "open next"]);
});

test("в режиме ожидания отменяет установку, если проверка тредов не проходит много раз подряд", async () => {
  const { actions, args, readBundle } = await fixture();
  let checks = 0;
  args.system.busyThreads = async () => {
    checks += 1;
    throw new Error("Could not check Pult for active threads");
  };
  await assert.rejects(
    reinstallPult({ ...args, activeThreads: "wait" }),
    /Could not check/,
  );
  assert.equal(checks, 30);
  assert.equal(await readBundle(args.destination), "previous");
  assert.equal(await args.system.pid(), 1);
  assert.deepEqual(actions, ["stage"]);
});

test("считает занятыми работающие треды и треды с фоновыми агентами, но не ждёт фоновые команды", () => {
  const idleActivity = {
    activeWorkflowCount: 0,
    activeBackgroundAgentCount: 0,
    activeBackgroundCommandCount: 0,
  };
  const busy = selectBusyThreads([
    { id: "thr_a", title: "A", status: "active", activity: idleActivity },
    {
      id: "thr_b",
      title: null,
      status: "idle",
      activity: { ...idleActivity, activeBackgroundAgentCount: 1 },
    },
    {
      id: "thr_c",
      title: "C",
      status: "idle",
      activity: { ...idleActivity, activeBackgroundCommandCount: 2 },
    },
    { id: "thr_d", title: "D", status: "stopping", activity: idleActivity },
    { id: "thr_e", title: "E", status: "pending", activity: idleActivity },
  ]);
  assert.deepEqual(
    busy.map((thread) => thread.id),
    ["thr_a", "thr_b", "thr_d"],
  );
  assert.equal(busy[1].title, "Untitled thread");
});

test("разбирает флаги ожидания тредов и отклоняет их сочетание", () => {
  assert.deepEqual(parseInstallArgs([]), {
    activeThreads: "refuse",
    background: false,
    discardBackup: false,
    source: null,
  });
  assert.deepEqual(parseInstallArgs(["--wait-for-threads", "Build/Pult.app"]), {
    activeThreads: "wait",
    background: false,
    discardBackup: false,
    source: "Build/Pult.app",
  });
  assert.equal(
    parseInstallArgs(["--ignore-active-threads"]).activeThreads,
    "ignore",
  );
  assert.throws(
    () => parseInstallArgs(["--wait-for-threads", "--ignore-active-threads"]),
    /Usage/,
  );
  assert.throws(() => parseInstallArgs(["--force"]), /Usage/);
});

test("в фоне ждёт треды, сохраняет возможность отката и удаляет копию после проверки", async () => {
  const { args, actions, readBundle } = await fixture();
  const apps = dirname(args.destination);
  let busy = true;
  args.system.busyThreads = async () => (busy ? [busyThread] : []);
  const result = await reinstallPult({
    ...args,
    activeThreads: "wait",
    keepBackup: false,
    onWaitForThreads: () => {
      assert.deepEqual(actions, ["stage"]);
      busy = false;
    },
  });
  assert.equal(result.backup, null);
  assert.equal(await readBundle(args.destination), "next");
  assert.ok(args.system.now() >= 40_000);
  assert.deepEqual(await readdir(apps), ["Pult.app"]);
});

test("при сбое фоновой проверки восстанавливает прежнее приложение до очистки", async () => {
  const { args, readBundle } = await fixture();
  const health = args.system.health;
  args.system.health = async () =>
    (await args.system.pid()) === 2 ? null : health();
  await assert.rejects(
    reinstallPult({ ...args, keepBackup: false }),
    /did not start/,
  );
  assert.equal(await readBundle(args.destination), "previous");
  assert.deepEqual(await readdir(dirname(args.destination)), ["Pult.app"]);
});

test("из треда разрешает только фоновый запуск с ожиданием", () => {
  assert.throws(
    () => assertOutsidePultThread({ PULT_THREAD_ID: "thr_busy" }),
    /outside Pult/,
  );
  const request = parseInstallArgs(["--background"]);
  assert.equal(request.background, true);
  assert.equal(request.activeThreads, "wait");
  const worker = parseInstallArgs(["--wait-for-threads", "--discard-backup"]);
  assert.equal(worker.background, false);
  assert.equal(worker.discardBackup, true);
  assert.equal(worker.activeThreads, "wait");
  assert.throws(
    () => parseInstallArgs(["--background", "--ignore-active-threads"]),
    /Usage/,
  );
  assert.throws(
    () => parseInstallArgs(["--ignore-active-threads", "--background"]),
    /Usage/,
  );
  assert.throws(
    () => parseInstallArgs(["--background", "--background"]),
    /Usage/,
  );
});

test("передаёт путь отдельным аргументом и дописывает журнал, не принимая старые записи за ответ", async () => {
  const { args } = await fixture();
  const source = join(dirname(args.source), "Build '$(never)'", "Pult.app");
  const logDir = join(dirname(args.source), "Logs");
  const log = join(logDir, "pult-reinstall.log");
  const errorLog = join(logDir, "pult-reinstall-errors.log");
  await mkdir(logDir, { recursive: true });
  await writeFile(log, "Старая запись\n");
  await writeFile(errorLog, "Старая ошибка\n");
  for (const failed of [false, true]) {
    const runJob = async (command, argv) => {
      assert.equal(command, "/bin/launchctl");
      assert.equal(argv[0], "submit");
      const label = argv[argv.indexOf("-l") + 1];
      assert.equal(argv[argv.indexOf("-o") + 1], log);
      assert.equal(argv[argv.indexOf("-e") + 1], errorLog);
      assert.match(label, /^dev\.pult\.install\./);
      assert.deepEqual(argv.slice(-6), [
        label,
        process.execPath,
        fileURLToPath(
          new URL("../../../scripts/reinstall-pult.mjs", import.meta.url),
        ),
        "--wait-for-threads",
        "--discard-backup",
        source,
      ]);
      if (failed) {
        await appendFile(errorLog, "Storage check failed\n");
        await appendFile(log, "2026-01-01 10:00:00 exit 1\n");
      } else
        await appendFile(log, "Waiting for active Pult threads to finish:\n");
    };
    if (failed)
      await assert.rejects(
        startBackgroundInstall(source, runJob, logDir),
        /^Error: Storage check failed$/,
      );
    else
      assert.equal(
        await startBackgroundInstall(source, runJob, logDir),
        "Waiting for active Pult threads to finish:",
      );
  }
  assert.match(
    await readFile(log, "utf8"),
    /^Старая запись\n[\s\S]*Waiting for active[\s\S]*exit 1\n$/,
  );
});
