import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { experimental_execHostFile as run } from "@pult/plugin-sdk/process";
import type { LocalServer, Scope, Stop } from "./contract.js";

const toolEnv = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", LC_ALL: "C" };
async function lsof(args: string[]) {
  try {
    return (
      await run("lsof", ["-nP", "-w", ...args], {
        env: toolEnv,
        timeout: 5000,
        maxBuffer: 8 * 1024 * 1024,
      })
    ).stdout;
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === 1 &&
      "stdout" in error &&
      typeof error.stdout === "string"
    )
      return error.stdout;
    throw new Error("Cannot inspect TCP listeners. This host needs lsof.");
  }
}

function records(output: string) {
  const values = new Map<number, string[]>();
  let fields: string[] | undefined;
  for (const line of output.split("\n")) {
    if (/^p\d+$/.test(line)) {
      fields = [];
      values.set(Number(line.slice(1)), fields);
    } else if (line && fields) fields.push(line);
  }
  return values;
}

async function listeners(filter?: { pid: number } | { ports: number[] }) {
  const uid = process.getuid?.();
  if (uid === undefined)
    throw new Error("Local server discovery requires a macOS or Linux host.");
  return records(
    await lsof([
      "-a",
      "-u",
      String(uid),
      ...(filter && "pid" in filter ? ["-p", String(filter.pid)] : []),
      filter && "ports" in filter ? `-iTCP:${filter.ports.join(",")}` : "-iTCP",
      "-sTCP:LISTEN",
      "-Fpcn",
    ]),
  );
}

async function processTable() {
  const out = await run("ps", ["-axo", "pid=,ppid=,lstart=,comm="], {
    env: toolEnv,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 5000,
  });
  const table = new Map<
    number,
    { parent: number; birth: string; name: string; executable: string }
  >();
  for (const line of out.stdout.split("\n")) {
    const m =
      /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.+)$/.exec(line);
    if (m)
      table.set(Number(m[1]), {
        parent: Number(m[2]),
        birth: m[3],
        name: basename(m[4].trim()),
        executable: m[4].trim(),
      });
  }
  return table;
}

type ListenerOrigin = {
  source: LocalServer["source"];
  command: string;
};

async function listenerSource(
  pid: number,
  scope: Scope,
): Promise<ListenerOrigin | null> {
  const keys = [
    `PULT_THREAD_ID=${scope.threadId}`,
    ...scope.terminalIds.map((id) => `PULT_TERMINAL_SESSION_ID=${id}`),
  ];
  function classify(fields: string[]): LocalServer["source"] | null {
    if (keys.some((key) => fields.includes(key))) return "thread";
    if (
      fields.some(
        (field) =>
          field.startsWith("PULT_THREAD_ID=") ||
          field.startsWith("PULT_TERMINAL_SESSION_ID="),
      )
    )
      return null;
    return "workspace";
  }
  function origin(command: string, fields: string[]): ListenerOrigin | null {
    const source = classify(fields);
    return source === null ? null : { source, command };
  }
  try {
    if (process.platform === "linux") {
      const [environ, cmdline] = await Promise.all([
        readFile(`/proc/${pid}/environ`, "utf8"),
        readFile(`/proc/${pid}/cmdline`, "utf8"),
      ]);
      return origin(
        cmdline.split("\0").filter(Boolean).join(" "),
        environ.split("\0"),
      );
    }
    const command = (mode: string) =>
      run("ps", [mode, "-p", String(pid), "-o", "command="], {
        env: toolEnv,
        timeout: 2000,
        maxBuffer: 1024 * 1024,
      }).then((result) => result.stdout.trim());
    const [args, withEnv] = await Promise.all([command("ww"), command("eww")]);
    if (!args) return null;
    if (args === withEnv) return { source: "workspace", command: args };
    const environment = withEnv.startsWith(args + " ")
      ? withEnv.slice(args.length)
      : withEnv.endsWith(" " + args)
        ? withEnv.slice(0, -args.length)
        : "";
    return origin(args, environment.trim().split(/\s+/));
  } catch {
    return null;
  }
}

function inside(path: string, directory: string) {
  const rel = relative(directory, path);
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  );
}

export async function discover(
  scope: Scope,
  processId?: number,
): Promise<LocalServer[]> {
  const [sockets, processes, directory] = await Promise.all([
    listeners(processId === undefined ? undefined : { pid: processId }),
    processTable(),
    realpath(scope.path),
  ]);
  if (!sockets.size) return [];
  const cwds = records(
    await lsof([
      "-a",
      "-p",
      [...sockets.keys()].join(","),
      "-d",
      "cwd",
      "-Fpn",
    ]),
  );
  const protectedPids = new Set<number>();
  for (
    let pid = process.pid;
    pid > 0 && !protectedPids.has(pid);
    pid = processes.get(pid)?.parent ?? 0
  )
    protectedPids.add(pid);
  const rows = await Promise.all(
    [...sockets].map(async ([pid, fields]): Promise<LocalServer[]> => {
      const entry = processes.get(pid);
      if (
        !entry ||
        protectedPids.has(pid) ||
        /\/Pult\.app\/Contents\//i.test(entry.executable) ||
        /^(pult|pult-server|pult-host-daemon)$/i.test(entry.name)
      )
        return [];
      const cwd = cwds
        .get(pid)
        ?.find((field) => field.startsWith("n"))
        ?.slice(1);
      if (!cwd || !inside(cwd, directory)) return [];
      const origin = await listenerSource(pid, scope);
      if (origin === null) return [];
      const started = Date.parse(entry.birth);
      const ports = new Set(
        fields
          .filter((f) => f.startsWith("n"))
          .map((f) => Number(/:(\d+)$/.exec(f)?.[1]))
          .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535),
      );
      const orderedPorts = [...ports].sort((a, b) => a - b);
      const snapshot = createHash("sha256").update(
        JSON.stringify([
          scope.threadId,
          directory,
          pid,
          entry.birth,
          entry.name,
          origin.source,
          orderedPorts,
        ]),
      );
      return orderedPorts.map((port) => ({
        name: entry.name,
        command: origin.command,
        startedAt: Number.isFinite(started) ? started : null,
        pid,
        port,
        source: origin.source,
        identity: snapshot.copy().update(String(port)).digest("hex"),
      }));
    }),
  );
  return rows.flat().sort((a, b) => a.port - b.port || a.pid - b.pid);
}

export async function stopServer(scope: Scope & Stop) {
  const found = (await discover(scope)).find(
    (row) => row.identity === scope.identity,
  );
  if (!found)
    throw new Error(
      "The listener changed or already stopped. Refresh the list.",
    );
  if (found.source !== "thread" && !scope.confirmExternal)
    throw new Error("Confirm stopping this workspace process.");
  const processRows = await discover(scope, found.pid);
  const verified = processRows.find((row) => row.identity === found.identity);
  if (!verified || (verified.source !== "thread" && !scope.confirmExternal))
    throw new Error("The listener changed. Refresh the list.");
  const ports = processRows.map((row) => row.port);
  process.kill(verified.pid, "SIGTERM");
  for (let attempt = 0; attempt < 15; attempt++) {
    await delay(150);
    const current = await listeners({ ports });
    if (!current.size) return { stopped: true as const };
    if (!current.has(found.pid))
      throw new Error("A different process now owns this port.");
  }
  throw new Error("The process still listens on the port after SIGTERM.");
}
