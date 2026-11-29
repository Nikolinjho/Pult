import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished, test } from "vitest";
import { legacyEnvName } from "@pult/config/legacy-names";
import {
  assertOutsidePultThread,
  reinstallPult,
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

test("отказывается запускаться внутри треда Pult по текущему и легаси-имени", () => {
  const legacyThreadId = legacyEnvName("PULT_THREAD_ID");
  assert.notEqual(legacyThreadId, null);
  assert.throws(
    () => assertOutsidePultThread({ PULT_THREAD_ID: "thr_sample" }),
    /outside Pult/,
  );
  assert.throws(
    () => assertOutsidePultThread({ [legacyThreadId]: "thr_sample" }),
    /outside Pult/,
  );
  assert.doesNotThrow(() => assertOutsidePultThread({ HOME: "/home/me" }));
});
