import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createProcessLifeline } from "@pult/test-helpers";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  createPultAppProcessLaunch,
  createPultAppProcessEnv,
  resolvePultAppProcessRuntime,
  startPultAppProcess,
  type PultAppProcess,
} from "../src/pult-process.js";

interface TempScript {
  path: string;
  root: string;
}

interface WaitForLogArgs {
  process: PultAppProcess;
  text: string;
}

interface CreateTempScriptArgs {
  contents: string;
}

const tempScripts: TempScript[] = [];
const processes: PultAppProcess[] = [];
const execFileAsync = promisify(execFile);
const posixIt = process.platform === "win32" ? it.skip : it;

async function createTempScript(
  args: CreateTempScriptArgs,
): Promise<TempScript> {
  const root = await mkdtemp(join(tmpdir(), "pult-desktop-process-"));
  const path = join(root, "child.mjs");
  await writeFile(path, args.contents, "utf8");
  const script = { path, root };
  tempScripts.push(script);
  return script;
}

function waitForLog(args: WaitForLogArgs): Promise<void> {
  if (args.process.logs.text().includes(args.text)) {
    return Promise.resolve();
  }

  return new Promise<void>((resolvePromise, rejectPromise) => {
    let settled = false;
    const finish = (error?: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      args.process.childProcess.stdout?.off("data", handleData);
      args.process.childProcess.stderr?.off("data", handleData);
      args.process.childProcess.off("exit", handleExit);
      if (error === undefined) {
        resolvePromise();
      } else {
        rejectPromise(error);
      }
    };
    const handleData = (): void => {
      if (args.process.logs.text().includes(args.text)) {
        finish();
      }
    };
    const handleExit = (): void => {
      finish(
        new Error(
          `Process exited before log line: ${args.text}\n${args.process.logs.text()}`,
        ),
      );
    };

    args.process.childProcess.stdout?.on("data", handleData);
    args.process.childProcess.stderr?.on("data", handleData);
    args.process.childProcess.once("exit", handleExit);
    handleData();
    if (
      args.process.childProcess.exitCode !== null ||
      args.process.childProcess.signalCode !== null
    ) {
      handleExit();
    }
  });
}

afterEach(async () => {
  for (const processEntry of processes.splice(0)) {
    if (
      processEntry.childProcess.exitCode === null &&
      processEntry.childProcess.signalCode === null
    ) {
      await processEntry.stop({
        killSignal: "SIGKILL",
        killTimeoutMs: 1_000,
        signal: "SIGTERM",
        timeoutMs: 5_000,
      });
    }
  }

  while (tempScripts.length > 0) {
    const script = tempScripts.pop();
    if (script !== undefined) {
      await rm(script.root, { force: true, recursive: true });
    }
  }
});

describe("Pult app process", () => {
  it("uses the dev Node executable without Electron node mode", () => {
    const env = createPultAppProcessEnv({
      env: {
        ELECTRON_RUN_AS_NODE: "1",
      },
      runtimeMode: "node",
    });

    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
  });

  it("uses Electron node mode for packaged runtimes", () => {
    const runtime = resolvePultAppProcessRuntime({
      env: {},
      isPackaged: true,
      platform: "darwin",
      processExecPath: "/Applications/pult.app/Contents/MacOS/pult",
    });

    expect(runtime).toEqual({
      executablePath: "/Applications/pult.app/Contents/MacOS/pult",
      kind: "direct",
      mode: "electron-node",
    });
    expect(
      createPultAppProcessEnv({
        env: {},
        runtimeMode: runtime.mode,
      }).ELECTRON_RUN_AS_NODE,
    ).toBe("1");
  });

  it("gives a packaged Linux bridge its own AppImage mount", () => {
    expect(
      resolvePultAppProcessRuntime({
        env: {
          APPIMAGE: "/home/user/Apps/pult-x86_64.AppImage",
          APPDIR: "/tmp/.mount_pult",
        },
        isPackaged: true,
        platform: "linux",
        processExecPath: "/tmp/.mount_pult/pult",
      }),
    ).toEqual({
      appDirPath: "/tmp/.mount_pult",
      executablePath: "/home/user/Apps/pult-x86_64.AppImage",
      kind: "appimage",
      mode: "electron-node",
    });
  });

  posixIt("imports the bridge from the child AppImage mount", async () => {
    const desktopMountScript = await createTempScript({
      contents: 'process.stdout.write("desktop mount\\n");\n',
    });
    const childMountScript = await createTempScript({
      contents: 'process.stdout.write("child mount\\n");\n',
    });
    const launch = createPultAppProcessLaunch({
      bridgePath: desktopMountScript.path,
      env: process.env,
      runtime: {
        appDirPath: desktopMountScript.root,
        executablePath: process.execPath,
        kind: "appimage",
        mode: "electron-node",
      },
    });

    expect(launch.args.slice(-3)).toEqual([
      "--",
      desktopMountScript.path,
      "--no-sandbox",
    ]);
    if (process.platform !== "linux") {
      return;
    }
    const result = await execFileAsync(launch.executablePath, launch.args, {
      env: {
        ...launch.env,
        APPDIR: childMountScript.root,
      },
    });

    expect(result.stdout).toBe("child mount\n");
  });

  it.skipIf(process.platform !== "linux")(
    "anchors the process group while supervising descendants after the bridge exits",
    async () => {
      const lifeline = await createProcessLifeline();
      onTestFinished(() => lifeline.close());
      const grandchildSource = [
        'const stat = require("node:fs").readFileSync("/proc/self/stat", "utf8");',
        'process.stdout.write(`grandchild-pgid=${stat.slice(stat.lastIndexOf(")") + 2).split(" ")[2]}\\n`);',
        lifeline.holdSource("grandchild"),
        "setInterval(() => undefined, 1000);",
      ].join(" ");
      const script = await createTempScript({
        contents: `
import { spawn } from "node:child_process";
spawn(process.execPath, ["--eval", ${JSON.stringify(grandchildSource)}], {
  stdio: "inherit",
});
`,
      });
      const processEntry = startPultAppProcess({
        bridgePath: script.path,
        cwd: script.root,
        env: {
          ...process.env,
          APPDIR: script.root,
        },
        logLineLimit: 20,
        runtime: {
          appDirPath: script.root,
          executablePath: process.execPath,
          kind: "appimage",
          mode: "electron-node",
        },
      });
      processes.push(processEntry);
      const [grandchild] = await lifeline.waitForHolders(1);
      await waitForLog({
        process: processEntry,
        text: "grandchild-pgid=",
      });
      expect(
        Number(processEntry.logs.text().match(/grandchild-pgid=(\d+)/u)?.[1]),
      ).toBe(processEntry.pid);
      await new Promise<void>((resolvePromise) => {
        setTimeout(resolvePromise, 50);
      });
      expect(processEntry.childProcess.exitCode).toBeNull();
      expect(grandchild?.alive()).toBe(true);

      await processEntry.stop({
        killSignal: "SIGKILL",
        killTimeoutMs: 1_000,
        signal: "SIGTERM",
        timeoutMs: 5_000,
      });

      await grandchild?.exited;
    },
  );

  it("uses the inner executable for an unpacked Linux build", () => {
    expect(
      resolvePultAppProcessRuntime({
        env: {},
        isPackaged: true,
        platform: "linux",
        processExecPath: "/opt/pult/pult",
      }),
    ).toEqual({
      executablePath: "/opt/pult/pult",
      kind: "direct",
      mode: "electron-node",
    });
  });

  it("requires the host Node executable in desktop dev mode", () => {
    expect(() =>
      resolvePultAppProcessRuntime({
        env: {},
        isPackaged: false,
        platform: "linux",
        processExecPath: "/path/to/electron",
      }),
    ).toThrow("PULT_DESKTOP_NODE_EXEC_PATH is required");

    expect(
      resolvePultAppProcessRuntime({
        env: {
          PULT_DESKTOP_NODE_EXEC_PATH: "/usr/local/bin/node",
        },
        isPackaged: false,
        platform: "linux",
        processExecPath: "/path/to/electron",
      }),
    ).toEqual({
      executablePath: "/usr/local/bin/node",
      kind: "direct",
      mode: "node",
    });
  });

  it("reports ready only when the bridge announces the runtime is ready", async () => {
    const script = await createTempScript({
      contents: `
process.on("message", (message) => {
  if (message === "connect") {
    process.send({ channel: "pult-desktop-update/status" });
    process.send({ channel: "pult-desktop-runtime/ready" });
  }
});
process.stdout.write("server healthy\\n");
setInterval(() => undefined, 1000);
`,
    });
    const processEntry = startPultAppProcess({
      bridgePath: script.path,
      cwd: script.root,
      env: process.env,
      logLineLimit: 20,
      runtime: {
        executablePath: process.execPath,
        kind: "direct",
        mode: "node",
      },
    });
    processes.push(processEntry);
    let ready = false;
    void processEntry.ready.then(() => {
      ready = true;
    });
    await waitForLog({ process: processEntry, text: "server healthy" });
    await new Promise<void>((resolvePromise) => {
      setTimeout(resolvePromise, 50);
    });
    expect(ready).toBe(false);

    processEntry.childProcess.send("connect");
    await processEntry.ready;
    expect(ready).toBe(true);
  });

  posixIt("escalates to SIGKILL when the bridge ignores SIGTERM", async () => {
    const script = await createTempScript({
      contents: `
process.on("SIGTERM", () => {
  process.stdout.write("ignored SIGTERM\\n");
});
process.stdout.write("ready\\n");
setInterval(() => undefined, 1000);
`,
    });
    const processEntry = startPultAppProcess({
      bridgePath: script.path,
      cwd: script.root,
      env: process.env,
      logLineLimit: 20,
      runtime: {
        executablePath: process.execPath,
        kind: "direct",
        mode: "node",
      },
    });
    processes.push(processEntry);
    await waitForLog({
      process: processEntry,
      text: "ready",
    });
    processEntry.childProcess.kill("SIGTERM");
    await waitForLog({
      process: processEntry,
      text: "ignored SIGTERM",
    });
    const killSpy = vi.spyOn(processEntry.childProcess, "kill");

    await processEntry.stop({
      killSignal: "SIGKILL",
      killTimeoutMs: 1_000,
      signal: "SIGTERM",
      timeoutMs: 50,
    });

    const exit = await processEntry.exit;
    expect(killSpy).toHaveBeenNthCalledWith(1, "SIGTERM");
    expect(killSpy).toHaveBeenNthCalledWith(2, "SIGKILL");
    expect(exit.signal).toBe("SIGKILL");
  });
});
