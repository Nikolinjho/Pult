import { createRequire } from "node:module";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../..");
const requireFromDaemon = createRequire(join(repoRoot, "apps/host-daemon/package.json"));
const { spawn } = requireFromDaemon("node-pty");

const scenarioPath = resolve(process.argv[2]);
const scenario = JSON.parse(readFileSync(scenarioPath, "utf8"));
const probeRoot = resolve(process.env.PULT_PROBE_ROOT ?? "");
if (!process.env.PULT_PROBE_ROOT || !existsSync(probeRoot)) {
  throw new Error("PULT_PROBE_ROOT must name an existing synthetic probe directory");
}
const claudeBin = process.env.PULT_PROBE_CLAUDE ?? "/opt/homebrew/bin/claude";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const runDir = join(probeRoot, "runs", `${scenario.name}-${stamp}`);
const workspace = join(probeRoot, "ws", scenario.workspace ?? scenario.name);
mkdirSync(runDir, { recursive: true });
mkdirSync(workspace, { recursive: true });
for (const [name, content] of Object.entries(scenario.files ?? {})) {
  mkdirSync(dirname(join(workspace, name)), { recursive: true });
  writeFileSync(join(workspace, name), content);
}

const hookLog = join(runDir, "hooks.jsonl");
const ptyLog = join(runDir, "pty.jsonl");
const timelineLog = join(runDir, "timeline.jsonl");
const transcriptLog = join(runDir, "transcript-timeline.jsonl");
const responderPath = join(runDir, "responder.json");
writeFileSync(hookLog, "");
writeFileSync(responderPath, JSON.stringify(
  (scenario.responder ?? []).map((rule) =>
    rule.waitForFile ? { ...rule, waitForFile: join(runDir, rule.waitForFile) } : rule,
  ),
));

const hookCommand = `"${process.execPath}" "${join(here, "hook-recorder.mjs")}"`;
const hookEvents = scenario.hookEvents ?? [
  "SessionStart", "UserPromptSubmit", "MessageDisplay", "PreToolUse",
  "PermissionRequest", "PermissionDenied", "PostToolUse", "PostToolUseFailure",
  "PostToolBatch", "Notification", "SubagentStart", "SubagentStop", "Stop",
  "StopFailure", "PreCompact", "PostCompact", "PreModelSwitch",
  "PostModelSwitch", "ConfigChange", "Elicitation", "ElicitationResult",
  "TaskCreated", "TaskCompleted", "SessionEnd",
];
const settings = {
  statusLine: { type: "command", command: `${hookCommand} statusline` },
  ...(scenario.settings ?? {}),
  hooks: Object.fromEntries(
    hookEvents.map((event) => [
      event,
      [{ hooks: [{ type: "command", command: hookCommand, timeout: 600 }] }],
    ]),
  ),
};
const settingsPath = join(runDir, "settings.json");
writeFileSync(settingsPath, JSON.stringify(settings, null, 2));

const substitute = (value) =>
  value
    .replaceAll("{workspace}", workspace)
    .replaceAll("{run}", runDir)
    .replaceAll("{probeRoot}", probeRoot)
    .replace(/\{env:([A-Z_]+)\}/g, (_match, name) => {
      const resolved = process.env[name];
      if (!resolved) throw new Error(`scenario needs ${name}`);
      return resolved;
    });
const args = [
  ...(scenario.args ?? []).map(substitute),
  "--settings", settingsPath,
  "--setting-sources", scenario.settingSources ?? "project",
  ...(scenario.mcpConfig ? ["--mcp-config", substitute(scenario.mcpConfig)] : []),
  "--strict-mcp-config",
];

const env = {
  HOME: process.env.HOME,
  USER: process.env.USER,
  LOGNAME: process.env.USER,
  SHELL: "/bin/zsh",
  TMPDIR: process.env.TMPDIR,
  LANG: "en_US.UTF-8",
  TERM: "xterm-256color",
  PATH: `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
  PULT_PROBE_HOOK_LOG: hookLog,
  PULT_PROBE_RESPONDER: responderPath,
  ...(scenario.env ?? {}),
};

const startedAt = Date.now();
const mark = (label, extra = {}) =>
  appendFileSync(timelineLog, `${JSON.stringify({ t: Date.now(), label, ...extra })}\n`);
writeFileSync(join(runDir, "invocation.json"), JSON.stringify({
  scenario: scenario.name,
  claudeBin,
  args,
  cwd: workspace,
  envKeys: Object.keys(env).sort(),
  startedAt,
}, null, 2));

const pty = spawn(claudeBin, args, {
  name: "xterm-256color",
  cols: scenario.cols ?? 120,
  rows: scenario.rows ?? 40,
  cwd: workspace,
  env,
});
let screen = "";
let screenCursor = 0;
let exitInfo = null;
const stripAnsi = (text) =>
  text
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, " ")
    .replace(/\x1b[@-_]/g, "");
pty.onData((data) => {
  appendFileSync(ptyLog, `${JSON.stringify({ t: Date.now(), d: data })}\n`);
  screen += stripAnsi(data);
});
pty.onExit((info) => {
  exitInfo = { ...info, t: Date.now() };
  mark("exit", info);
});

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const readHooks = () =>
  readFileSync(hookLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const hookPayloads = () => readHooks().filter((entry) => entry.payload).map((entry) => entry.payload);

let transcriptPath = null;
let transcriptOffset = 0;
let transcriptRemainder = "";
const pollTranscript = () => {
  if (!transcriptPath) {
    const start = hookPayloads().find((payload) => payload.hook_event_name === "SessionStart");
    if (!start) return;
    transcriptPath = start.transcript_path;
    transcriptOffset = scenario.transcriptFromStart || !existsSync(transcriptPath)
      ? 0
      : statSync(transcriptPath).size;
    mark("transcript-path", { transcriptPath, initialOffset: transcriptOffset });
  }
  if (!existsSync(transcriptPath)) return;
  const size = statSync(transcriptPath).size;
  if (size <= transcriptOffset) return;
  const buffer = Buffer.alloc(size - transcriptOffset);
  const fd = openSync(transcriptPath, "r");
  readSync(fd, buffer, 0, buffer.length, transcriptOffset);
  closeSync(fd);
  transcriptOffset = size;
  const text = transcriptRemainder + buffer.toString("utf8");
  const lines = text.split("\n");
  transcriptRemainder = lines.pop() ?? "";
  const t = Date.now();
  for (const line of lines.filter(Boolean)) {
    appendFileSync(transcriptLog, `${JSON.stringify({ t, entry: JSON.parse(line) })}\n`);
  }
};
const poller = setInterval(pollTranscript, 25);

let trustAccepted = false;
const watchTrust = setInterval(() => {
  if (trustAccepted || !scenario.acceptTrust) return;
  const dialogStart = screen.lastIndexOf("Quick safety check");
  if (dialogStart < 0) return;
  const dialog = screen.slice(dialogStart);
  if (!dialog.includes("Enter to confirm")) return;
  trustAccepted = true;
  const yesFirst = dialog.indexOf("Yes, I trust") < dialog.indexOf("No, exit");
  mark("trust-dialog-accepted", { yesFirst });
  setTimeout(() => {
    if (!yesFirst) pty.write(keys.down);
    setTimeout(() => pty.write("\r"), 300);
  }, 500);
}, 100);

const keys = {
  enter: "\r",
  esc: "\x1b",
  "shift-tab": "\x1b[Z",
  "ctrl-c": "\x03",
  "ctrl-d": "\x04",
  up: "\x1b[A",
  down: "\x1b[B",
  tab: "\t",
  space: " ",
  "ctrl-u": "\x15",
};

const waitUntil = async (predicate, timeoutMs, label) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    if (exitInfo) break;
    await sleep(50);
  }
  mark("wait-timeout", { label });
  return false;
};

const countHooks = (event, tool) =>
  hookPayloads().filter(
    (payload) => payload.hook_event_name === event && (tool === undefined || payload.tool_name === tool),
  ).length;

const results = [];
steps: for (const step of scenario.steps) {
  mark("step", { step: { ...step, text: step.text === undefined ? undefined : `<${step.text.length} chars>` } });
  switch (step.do) {
    case "waitHook": {
      const target = step.count ?? 1;
      const ok = await waitUntil(() => countHooks(step.event, step.tool) >= target, step.timeoutMs ?? 60000, `hook:${step.event}`);
      results.push({ step: step.do, event: step.event, ok });
      if (!ok && step.required !== false) break steps;
      continue;
    }
    case "waitScreen": {
      const from = screenCursor;
      const ok = await waitUntil(() => screen.slice(from).includes(step.text), step.timeoutMs ?? 30000, `screen:${step.text}`);
      screenCursor = screen.length;
      results.push({ step: step.do, text: step.text, ok });
      continue;
    }
    case "markScreen":
      screenCursor = screen.length;
      continue;
    case "paste":
      pty.write(`\x1b[200~${step.text}\x1b[201~`);
      continue;
    case "type":
      pty.write(step.text);
      continue;
    case "key":
      pty.write(keys[step.key]);
      continue;
    case "sleep":
      await sleep(step.ms);
      continue;
    case "touch":
      writeFileSync(join(runDir, step.file), "");
      continue;
    case "resize":
      pty.resize(step.cols, step.rows);
      continue;
    case "exit":
      pty.write(keys["ctrl-u"]);
      await sleep(300);
      pty.write("/exit");
      await sleep(300);
      pty.write("\r");
      await waitUntil(() => exitInfo !== null, step.timeoutMs ?? 10000, "exit");
      continue;
    default:
      throw new Error(`unknown step ${step.do}`);
  }
}

await sleep(scenario.settleMs ?? 1500);
if (!exitInfo) {
  mark("kill");
  pty.kill();
  await sleep(500);
}
pollTranscript();
clearInterval(poller);
clearInterval(watchTrust);
writeFileSync(join(runDir, "screen.txt"), screen);

const hooks = readHooks();
const counts = {};
for (const entry of hooks) {
  if (!entry.payload) continue;
  const key = entry.payload.tool_name
    ? `${entry.payload.hook_event_name}:${entry.payload.tool_name}`
    : entry.payload.hook_event_name;
  counts[key] = (counts[key] ?? 0) + 1;
}
const entrypoints = existsSync(transcriptLog)
  ? [...new Set(readFileSync(transcriptLog, "utf8").split("\n").filter(Boolean)
      .map((line) => JSON.parse(line).entry.entrypoint).filter(Boolean))]
  : [];
const summary = {
  scenario: scenario.name,
  runDir,
  durationMs: Date.now() - startedAt,
  exit: exitInfo,
  trustAccepted,
  transcriptPath,
  entrypoints,
  hookCounts: counts,
  steps: results,
};
writeFileSync(join(runDir, "summary.json"), JSON.stringify(summary, null, 2));
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
process.exit(0);
