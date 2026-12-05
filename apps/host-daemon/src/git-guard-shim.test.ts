import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { installGitGuardShim } from "./git-guard-shim.js";

const run = promisify(execFile);
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "pult-git-guard-"));
  roots.push(root);
  const toolsDir = path.join(root, "tools");
  await mkdir(toolsDir);
  const log = path.join(root, "calls.log");
  await writeFile(
    path.join(toolsDir, "git"),
    `#!/bin/sh\necho "git $*" >> ${JSON.stringify(log)}\n`,
    { mode: 0o755 },
  );
  const cli = path.join(toolsDir, "pult");
  await writeFile(
    cli,
    `#!/bin/sh\necho "pult $* real=$PULT_REAL_GIT" >> ${JSON.stringify(log)}\n`,
    { mode: 0o755 },
  );
  const guardDirectory = await installGitGuardShim({ dataDir: root });
  if (guardDirectory === null) throw new Error("shim not installed");
  const env = {
    PATH: [guardDirectory, toolsDir, "/usr/bin", "/bin"].join(":"),
    PULT_THREAD_ID: "thr_alpha",
    PULT_CLI: cli,
  };
  const invoke = async (args: string[], extraEnv: Record<string, string> = {}) => {
    await run(path.join(guardDirectory, "git"), args, {
      env: { ...env, ...extraEnv },
    });
    return (await readFile(log, "utf8")).trim().split("\n").at(-1);
  };
  return { invoke, toolsDir };
}

describe("git guard shim", () => {
  it("передаёт обычные команды настоящему git", async () => {
    const { invoke } = await setup();
    await expect(invoke(["status", "--short"])).resolves.toBe(
      "git status --short",
    );
  });

  it("отправляет коммит, мерж и пуш в pult git-guard с путём к настоящему git", async () => {
    const { invoke, toolsDir } = await setup();
    await expect(invoke(["commit", "-m", "x"])).resolves.toBe(
      `pult git-guard -- commit -m x real=${toolsDir}/git`,
    );
    await expect(invoke(["-C", "app", "push"])).resolves.toBe(
      `pult git-guard -- -C app push real=${toolsDir}/git`,
    );
  });

  it("не вмешивается вне треда и внутри уже принятого решения", async () => {
    const { invoke } = await setup();
    await expect(invoke(["commit"], { PULT_THREAD_ID: "" })).resolves.toBe(
      "git commit",
    );
    await expect(
      invoke(["commit"], { PULT_GIT_GUARD_ACTIVE: "1" }),
    ).resolves.toBe("git commit");
  });

  it("не ставится на Windows", async () => {
    await expect(
      installGitGuardShim({ dataDir: "C:\\data", platform: "win32" }),
    ).resolves.toBeNull();
  });
});
