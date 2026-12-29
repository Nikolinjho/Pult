import { execFile, spawnSync } from "node:child_process";
import {
  appendFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  realpath,
  readFile,
  rename,
  rm,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { findSigningIdentity, signBundle } from "./lib/signing-identity.mjs";

const run = promisify(execFile);
const BUNDLE_ID = "dev.pult.desktop";
const START_TIMEOUT_MS = 45_000;
const QUIT_TIMEOUT_MS = 25_000;
const VERIFY_MS = 30_000;
const POLL_MS = 1_000;
const QUERY_TIMEOUT_MS = 10_000;
const THREAD_WAIT_POLL_MS = 10_000;
const MAX_FAILED_THREAD_CHECKS = 30;
const BUSY_THREAD_STATUSES = new Set(["starting", "active", "stopping"]);
const BUNDLED_CLI = [
  "Contents",
  "Resources",
  "app.asar.unpacked",
  "node_modules",
  "pult-app",
  "host-daemon",
  "dist",
  "pult",
];
const LOG_DIR = join(homedir(), "Library", "Logs");
const LOG_NAME = "pult-reinstall.log";
const ERROR_LOG_NAME = "pult-reinstall-errors.log";
const HEALTH_URL = "http://127.0.0.1:38986/health";
const DEFAULT_BUILD = fileURLToPath(
  new URL("../apps/desktop/release/mac-arm64/Pult.app", import.meta.url),
);

const MAC_APPLICATION_QUERY = `
ObjC.import("AppKit");
function run([path, quitPid]) {
  const canonicalPath = (value) => ObjC.unwrap($(value).stringByResolvingSymlinksInPath);
  const apps = ObjC.unwrap($.NSWorkspace.sharedWorkspace.runningApplications).filter((app) =>
    Number(app.activationPolicy) === 0 &&
    ObjC.unwrap(app.bundleIdentifier) === "${BUNDLE_ID}" &&
    canonicalPath(ObjC.unwrap(app.bundleURL.path)) === canonicalPath(path));
  if (quitPid) {
    const target = apps.find((app) => Number(app.processIdentifier) === Number(quitPid));
    if (target && !target.terminate) throw new Error("macOS rejected the quit request");
    return "";
  }
  return JSON.stringify(apps.map((app) => Number(app.processIdentifier)));
}
`;

export function selectPultInstance(pids, parents) {
  const candidates = new Set(pids);
  const instances = pids.filter((pid) => {
    const seen = new Set([pid]);
    for (
      let parent = parents.get(pid);
      parent !== undefined && parent > 1 && !seen.has(parent);
      parent = parents.get(parent)
    ) {
      if (candidates.has(parent)) return false;
      seen.add(parent);
    }
    return true;
  });
  if (instances.length > 1)
    throw new Error("More than one Pult process is running from this bundle");
  return instances[0] ?? null;
}

async function processParents() {
  const { stdout } = await run("/bin/ps", ["-A", "-o", "pid=,ppid="]);
  const parents = new Map();
  for (const line of stdout.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (Number.isInteger(pid) && Number.isInteger(ppid)) parents.set(pid, ppid);
  }
  return parents;
}

async function queryApplication(bundle, quitPid) {
  const args = ["-l", "JavaScript", "-e", MAC_APPLICATION_QUERY, bundle];
  if (quitPid !== undefined) args.push(String(quitPid));
  const { stdout } = await run("/usr/bin/osascript", args, { timeout: 5_000 });
  return stdout.trim();
}

export async function verifyPultStorage(bundle) {
  const entry = join(
    bundle,
    "Contents/Resources/app.asar.unpacked/node_modules/pult-app/server/dist/index.js",
  );
  if (!(await readFile(entry, "utf8")).includes("--print-storage-config")) {
    throw new Error(
      "Pult build has no storage preflight. Rebuild before installing; pult.db is required.",
    );
  }
  const probeDir = await mkdtemp(join(tmpdir(), "pult-storage-preflight-"));
  try {
    const { stdout } = await run(
      join(bundle, "Contents/MacOS/Pult"),
      [entry, "--print-storage-config"],
      {
        env: {
          HOME: homedir(),
          PATH: process.env.PATH,
          TMPDIR: tmpdir(),
          NODE_ENV: "production",
          PULT_HOST_DAEMON_PORT: "38987",
          ELECTRON_RUN_AS_NODE: "1",
          NODE_OPTIONS: "",
          PULT_DATA_DIR: probeDir,
          PULT_SERVER_PORT: "38986",
        },
        timeout: 15_000,
        maxBuffer: 64 * 1024,
      },
    );
    const storage = JSON.parse(stdout);
    if (
      storage?.dataDir !== probeDir ||
      storage?.databasePath !== join(probeDir, "pult.db")
    ) {
      throw new Error(
        "Pult must use pult.db; candidate storage configuration is incompatible.",
      );
    }
  } finally {
    await rm(probeDir, { recursive: true, force: true });
  }
}

export function selectBusyThreads(threads) {
  return threads
    .filter(
      (thread) =>
        BUSY_THREAD_STATUSES.has(thread.status) ||
        (thread.activity?.activeWorkflowCount ?? 0) > 0 ||
        (thread.activity?.activeBackgroundAgentCount ?? 0) > 0,
    )
    .map((thread) => ({
      id: thread.id,
      title: thread.title ?? "Untitled thread",
      status: thread.status,
    }));
}

export function describeBusyThreads(threads) {
  return threads
    .map((thread) => `  ${thread.id}  ${thread.status}  ${thread.title}`)
    .join("\n");
}

async function listThreads(bundle) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("PULT_")),
  );
  try {
    const { stdout } = await run(
      join(bundle, "Contents/MacOS/Pult"),
      [join(bundle, ...BUNDLED_CLI), "thread", "list", "--json"],
      {
        env: { ...env, ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: "" },
        timeout: QUERY_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    const threads = JSON.parse(stdout);
    if (!Array.isArray(threads)) throw new Error("unexpected output");
    return threads;
  } catch (error) {
    throw new Error(
      `Could not check Pult for active threads (${error.message}). Nothing was changed.`,
    );
  }
}

export function createMacInstallSystem(healthUrl = HEALTH_URL) {
  return {
    verifyStorage: verifyPultStorage,
    async inspect(bundle) {
      const { stdout } = await run("/usr/libexec/PlistBuddy", [
        "-c",
        "Print :CFBundleIdentifier",
        join(bundle, "Contents", "Info.plist"),
      ]);
      if (stdout.trim() !== BUNDLE_ID)
        throw new Error(`Expected a Pult bundle at ${bundle}.`);
      await run("/usr/bin/codesign", [
        "--verify",
        "--deep",
        "--strict",
        bundle,
      ]);
      const { stderr } = await run("/usr/bin/codesign", [
        "--display",
        "--verbose=4",
        bundle,
      ]);
      const hash = /^CandidateCDHashFull sha256=([\da-f]{64})$/m.exec(
        stderr,
      )?.[1];
      if (!hash)
        throw new Error(
          `Pult bundle has no SHA-256 code signature at ${bundle}.`,
        );
      return hash;
    },
    copy: (source, target) => run("/usr/bin/ditto", [source, target]),
    signingIdentity: () => findSigningIdentity(),
    sign: (bundle, identity) => signBundle(bundle, identity),
    async pid(bundle) {
      const pids = JSON.parse(await queryApplication(bundle));
      if (pids.length <= 1) return pids[0] ?? null;
      return selectPultInstance(pids, await processParents());
    },
    quit: (pid, bundle) => queryApplication(bundle, pid),
    busyThreads: async (bundle) => selectBusyThreads(await listThreads(bundle)),
    open: (bundle) => run("/usr/bin/open", ["-n", "-a", bundle]),
    async health() {
      try {
        const response = await fetch(healthUrl, {
          signal: AbortSignal.timeout(2_000),
        });
        if (response.status !== 200) return null;
        const body = await response.json();
        return body.ok === true && typeof body.launchId === "string"
          ? body.launchId
          : null;
      } catch {
        return null;
      }
    },
    now: () => performance.now(),
    sleep,
  };
}

export async function withInstallLock(destination, action) {
  const path = join(
    dirname(destination),
    `.${basename(destination)}.install.lock`,
  );
  const lock = await open(path, "a", 0o600);
  try {
    const result = spawnSync("/usr/bin/lockf", ["-t", "0", "3"], {
      stdio: ["ignore", "ignore", "pipe", lock.fd],
      encoding: "utf8",
    });
    if (result.error) throw result.error;
    if (result.status === 75)
      throw new Error("A Pult installation is already running.");
    if (result.status !== 0)
      throw new Error(`Could not lock ${path}: ${result.stderr.trim()}`);
    return await action();
  } finally {
    await lock.close();
  }
}

async function waitFor(system, timeoutMs, check, signal) {
  const deadline = system.now() + timeoutMs;
  let failure = null;
  let answered = false;
  do {
    signal?.throwIfAborted();
    try {
      const result = await check();
      answered = true;
      if (result) return result;
    } catch (error) {
      failure = error;
    }
    await system.sleep(POLL_MS);
  } while (system.now() <= deadline);
  if (!answered) throw failure;
  return null;
}

async function currentPid(system, destination, signal) {
  const found = await waitFor(
    system,
    QUERY_TIMEOUT_MS,
    async () => ({ pid: await system.pid(destination) }),
    signal,
  );
  return found.pid;
}

async function stopPult(system, destination, pid) {
  await system.quit(pid, destination);
  const stopped = await waitFor(
    system,
    QUIT_TIMEOUT_MS,
    async () => (await system.pid(destination)) === null,
  );
  if (!stopped) throw new Error(`Pult did not quit (PID ${pid}).`);
}

async function waitForHealthyPult(system, destination, previousLaunch, signal) {
  const started = await waitFor(
    system,
    START_TIMEOUT_MS,
    async () => {
      const pid = await system.pid(destination);
      if (pid === null) return null;
      const launchId = await system.health();
      return launchId && launchId !== previousLaunch ? { pid, launchId } : null;
    },
    signal,
  );
  if (!started)
    throw new Error("Pult did not start with a new healthy /health response.");
  return started;
}

async function verifyPult(system, destination, previousLaunch, signal) {
  const started = await waitForHealthyPult(
    system,
    destination,
    previousLaunch,
    signal,
  );
  const deadline = system.now() + VERIFY_MS;
  do {
    await system.sleep(POLL_MS);
    signal?.throwIfAborted();
    if ((await currentPid(system, destination, signal)) !== started.pid) {
      throw new Error(
        `Pult changed PID during verification (expected ${started.pid}).`,
      );
    }
    if ((await system.health()) !== started.launchId) {
      throw new Error("Pult /health changed during verification.");
    }
  } while (system.now() < deadline);
  return started.pid;
}

async function waitForIdleThreads(
  system,
  destination,
  { mode, onWait, onCheckFailed, signal },
) {
  let reported = null;
  let failedChecks = 0;
  for (;;) {
    signal?.throwIfAborted();
    let busy;
    try {
      busy = await system.busyThreads(destination);
      failedChecks = 0;
    } catch (error) {
      failedChecks += 1;
      if (mode === "refuse" || failedChecks >= MAX_FAILED_THREAD_CHECKS)
        throw error;
      onCheckFailed?.(error);
      await system.sleep(THREAD_WAIT_POLL_MS, undefined, { signal });
      continue;
    }
    if (busy.length === 0) return;
    if (mode === "refuse") {
      throw new Error(
        `Pult has active threads; reinstalling would interrupt them:\n${describeBusyThreads(busy)}\nWait until they finish, or rerun with --wait-for-threads.`,
      );
    }
    const summary = describeBusyThreads(busy);
    if (summary !== reported) {
      onWait?.(busy);
      reported = summary;
    }
    await system.sleep(THREAD_WAIT_POLL_MS, undefined, { signal });
  }
}

export async function reinstallPult({
  source,
  destination,
  system,
  signal,
  activeThreads = "refuse",
  keepBackup = true,
  onWaitForThreads,
  onThreadCheckFailed,
  onRestart,
  beforeSwap,
}) {
  signal?.throwIfAborted();
  const candidate = await system.inspect(source);
  await system.verifyStorage(source);
  const current = await lstat(destination).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (current && !current.isDirectory())
    throw new Error(`Expected an application directory at ${destination}.`);
  const installed = current ? await system.inspect(destination) : null;
  const identity = await system.signingIdentity();
  if (!identity && installed === candidate)
    return { status: "already-installed" };

  const workDir = await mkdtemp(join(dirname(destination), ".Pult-install-"));
  const staged = join(workDir, "staged.app");
  const backup = join(workDir, "Pult.app");
  let originalPid = null;
  let quitRequested = false;
  let backedUp = false;
  let swapped = false;
  let keepWorkDir = false;

  try {
    await system.copy(source, staged);
    if ((await system.inspect(staged)) !== candidate)
      throw new Error("Staged Pult signature differs from the source.");
    if (identity) {
      await system.sign(staged, identity);
      if ((await system.inspect(staged)) === installed)
        return { status: "already-installed" };
    }
    await system.verifyStorage(staged);
    signal?.throwIfAborted();
    originalPid = await currentPid(system, destination, signal);
    const previousLaunch = await system.health();
    if (originalPid === null && previousLaunch !== null) {
      throw new Error(
        "A Pult server is already running outside the install target.",
      );
    }
    signal?.throwIfAborted();
    if (originalPid !== null && activeThreads !== "ignore") {
      await waitForIdleThreads(system, destination, {
        mode: activeThreads,
        onWait: onWaitForThreads,
        onCheckFailed: onThreadCheckFailed,
        signal,
      });
    }
    signal?.throwIfAborted();
    onRestart?.();
    if (originalPid !== null) {
      quitRequested = true;
      await stopPult(system, destination, originalPid);
    }
    signal?.throwIfAborted();
    await beforeSwap?.();
    signal?.throwIfAborted();
    if (current) {
      await rename(destination, backup);
      backedUp = true;
    }
    await rename(staged, destination);
    swapped = true;
    signal?.throwIfAborted();
    await system.open(destination);
    const pid = await verifyPult(system, destination, previousLaunch, signal);
    keepWorkDir = backedUp && keepBackup;
    return { status: "installed", pid, backup: keepWorkDir ? backup : null };
  } catch (error) {
    try {
      if (swapped) {
        const pid = await currentPid(system, destination);
        if (pid !== null) await stopPult(system, destination, pid);
        await rename(destination, staged);
      }
      if (backedUp) await rename(backup, destination);
      if (quitRequested && (await currentPid(system, destination)) === null) {
        const previousLaunch = await system.health();
        await system.open(destination);
        await waitForHealthyPult(system, destination, previousLaunch);
      }
    } catch (rollbackError) {
      keepWorkDir = true;
      throw new AggregateError(
        [error, rollbackError],
        `Pult installation and rollback failed. Recovery files: ${workDir}`,
      );
    }
    throw error;
  } finally {
    if (!keepWorkDir) await rm(workDir, { recursive: true, force: true });
  }
}

export function assertOutsidePultThread(env) {
  if (env.PULT_THREAD_ID)
    throw new Error(
      "Run the installer outside Pult. For a local build, use scripts/reinstall-pult.mjs --background.",
    );
}

const USAGE = `Usage: node scripts/reinstall-pult.mjs [--background | --wait-for-threads | --ignore-active-threads] [--discard-backup] [/path/to/Pult.app]
Install Pult in ~/Applications/Pult.app. The default mode stops if a thread is active.
  --background             Start a macOS job without Terminal. Wait for idle threads. Discard the backup after verification. Append the output to ~/Library/Logs/${LOG_NAME} and errors to ~/Library/Logs/${ERROR_LOG_NAME}.
  --wait-for-threads       Wait until all threads are idle.
  --ignore-active-threads  Interrupt active threads. Use this option only at the owner's request.
  --discard-backup         Delete the backup after 30 seconds of successful health checks.
`;

export function parseInstallArgs(args) {
  let activeThreads = "refuse";
  let background = false;
  let discardBackup = false;
  const paths = [];
  for (const arg of args) {
    if (arg === "--background" && activeThreads === "refuse") {
      background = true;
      activeThreads = "wait";
    } else if (arg === "--wait-for-threads" && activeThreads === "refuse")
      activeThreads = "wait";
    else if (arg === "--ignore-active-threads" && activeThreads === "refuse")
      activeThreads = "ignore";
    else if (arg === "--discard-backup" && !discardBackup) discardBackup = true;
    else if (!arg.startsWith("-") && paths.length === 0) paths.push(arg);
    else throw new Error(USAGE.trimEnd());
  }
  return { activeThreads, source: paths[0] ?? null, background, discardBackup };
}

export async function startBackgroundInstall(
  source,
  execute = run,
  logDir = LOG_DIR,
) {
  const label = `dev.pult.install.${randomUUID()}`;
  const output = join(logDir, LOG_NAME);
  const errors = join(logDir, ERROR_LOG_NAME);
  const heading = `\n${new Date().toLocaleString("sv-SE")} ${label}\n${source}\n`;
  await mkdir(logDir, { recursive: true });
  await appendFile(output, heading);
  await appendFile(errors, heading);
  const outputStart = (await readFile(output)).length;
  const errorsStart = (await readFile(errors)).length;
  const readFrom = async (path, start) =>
    (await readFile(path)).subarray(start).toString("utf8");
  await execute("/bin/launchctl", [
    "submit",
    "-l",
    label,
    "-o",
    output,
    "-e",
    errors,
    "--",
    "/bin/sh",
    "-c",
    '"$@"; code=$?; echo "$(/bin/date "+%Y-%m-%d %H:%M:%S") exit $code"; exec /bin/launchctl remove "$0"',
    label,
    process.execPath,
    fileURLToPath(import.meta.url),
    "--wait-for-threads",
    "--discard-backup",
    source,
  ]);
  const deadline = performance.now() + 120_000;
  do {
    const status = await readFrom(output, outputStart);
    const error = (await readFrom(errors, errorsStart)).trim();
    if (error) throw new Error(error);
    if (status.includes("\n")) return status.split("\n")[0];
    await sleep(200);
  } while (performance.now() < deadline);
  throw new Error(
    `No response from the installer. Check job ${label} and ${output}.`,
  );
}

async function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(USAGE);
    return;
  }
  const options = parseInstallArgs(args);
  if (process.platform !== "darwin")
    throw new Error("Pult installation requires macOS.");
  const source =
    options.source === null ? DEFAULT_BUILD : resolve(options.source);
  if (options.background) {
    process.stdout.write(
      `${await startBackgroundInstall(source)}\nLog: ${join(LOG_DIR, LOG_NAME)}\n`,
    );
    return;
  }
  assertOutsidePultThread(process.env);

  const apps = join(homedir(), "Applications");
  await mkdir(apps, { recursive: true });
  const destination = join(await realpath(apps), "Pult.app");
  const controller = new AbortController();
  const interrupt = () =>
    controller.abort(new Error("Pult installation interrupted."));
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  try {
    const result = await withInstallLock(destination, () =>
      reinstallPult({
        source,
        destination,
        system: createMacInstallSystem(),
        signal: controller.signal,
        activeThreads: options.activeThreads,
        keepBackup: !options.discardBackup,
        onWaitForThreads: (busy) =>
          process.stdout.write(
            `Waiting for active Pult threads to finish:\n${describeBusyThreads(busy)}\n`,
          ),
        onThreadCheckFailed: (error) =>
          process.stdout.write(`${error.message} Retrying.\n`),
      }),
    );
    if (result.status === "already-installed") {
      process.stdout.write(
        "This Pult build is already installed. No restart needed.\n",
      );
      return;
    }
    process.stdout.write(
      `Pult is running with PID ${result.pid}. GET /health returned 200 for 30 seconds.\n`,
    );
    if (result.backup) process.stdout.write(`Backup: ${result.backup}\n`);
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    const details =
      error instanceof AggregateError
        ? `\n${error.errors.map((cause) => cause.message).join("\n")}`
        : "";
    process.stderr.write(`${error.message}${details}\n`);
    process.exitCode = 1;
  }
}
