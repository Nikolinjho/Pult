import { realpathSync } from "node:fs";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PULT_CLI_REEXEC_ENV,
  maybeReexecViaPultCli,
  resolvePultCliLaunch,
} from "../pult-cli-reexec.js";

describe("maybeReexecViaPultCli", () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), "pult-cli-reexec-"));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  async function writeExecutable(name: string): Promise<string> {
    const path = join(tempRoot, name);
    await writeFile(path, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    await chmod(path, 0o755);
    return path;
  }

  it("no-ops when PULT_CLI is unset", () => {
    const reexec = vi.fn();
    maybeReexecViaPultCli({
      env: {},
      currentExecutablePath: "/tmp/current-pult",
      reexec,
    });
    expect(reexec).not.toHaveBeenCalled();
  });

  it("no-ops when PULT_CLI equals the current executable", async () => {
    const path = await writeExecutable("pult");
    const reexec = vi.fn();
    maybeReexecViaPultCli({
      env: { PULT_CLI: path },
      currentExecutablePath: path,
      reexec,
    });
    expect(reexec).not.toHaveBeenCalled();
  });

  it("no-ops when already in a re-exec hop", async () => {
    const current = await writeExecutable("current");
    const target = await writeExecutable("target");
    const reexec = vi.fn();
    maybeReexecViaPultCli({
      env: { PULT_CLI: target, [PULT_CLI_REEXEC_ENV]: "1" },
      currentExecutablePath: current,
      reexec,
    });
    expect(reexec).not.toHaveBeenCalled();
  });

  it("re-execs to PULT_CLI when it differs from the current entry", async () => {
    const current = await writeExecutable("current");
    const target = await writeExecutable("target");
    const reexec = vi.fn();
    maybeReexecViaPultCli({
      env: { PULT_CLI: target, PULT_SERVER_URL: "http://127.0.0.1:1" },
      currentExecutablePath: current,
      argv: ["status", "--json"],
      reexec,
    });
    expect(reexec).toHaveBeenCalledOnce();
    expect(reexec.mock.calls[0]?.[0]).toEqual({
      target: realpathSync(target),
      argv: ["status", "--json"],
      env: expect.objectContaining({
        PULT_CLI: target,
        PULT_SERVER_URL: "http://127.0.0.1:1",
        [PULT_CLI_REEXEC_ENV]: "1",
      }),
    });
  });

  it("no-ops when PULT_CLI path is missing", async () => {
    const current = await writeExecutable("current");
    const reexec = vi.fn();
    maybeReexecViaPultCli({
      env: { PULT_CLI: join(tempRoot, "does-not-exist") },
      currentExecutablePath: current,
      reexec,
    });
    expect(reexec).not.toHaveBeenCalled();
  });
});

describe("resolvePultCliLaunch", () => {
  it("runs an extensionless PULT_CLI script through Node on Windows", () => {
    expect(
      resolvePultCliLaunch({
        argv: ["status"],
        nodePath: "C:\\node\\node.exe",
        platform: "win32",
        target: "C:\\pult\\host-daemon\\dist\\pult",
      }),
    ).toEqual({
      command: "C:\\node\\node.exe",
      args: ["C:\\pult\\host-daemon\\dist\\pult", "status"],
    });
  });

  it("executes PULT_CLI directly when the platform can run it", () => {
    expect(
      resolvePultCliLaunch({
        argv: ["status"],
        nodePath: "C:\\node\\node.exe",
        platform: "win32",
        target: "C:\\tools\\pult.exe",
      }),
    ).toEqual({ command: "C:\\tools\\pult.exe", args: ["status"] });
    expect(
      resolvePultCliLaunch({
        argv: ["status"],
        nodePath: "/usr/bin/node",
        platform: "darwin",
        target: "/opt/pult/host-daemon/dist/pult",
      }),
    ).toEqual({ command: "/opt/pult/host-daemon/dist/pult", args: ["status"] });
  });
});
