import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const probeRoot = resolve(process.argv[2]);
const outDir = resolve(process.argv[3]);
const cliVersion = "2.1.332";
mkdirSync(outDir, { recursive: true });

const runsDir = join(probeRoot, "runs");
const latestRun = (prefix) => {
  const matches = readdirSync(runsDir)
    .filter((name) => name.startsWith(`${prefix}-2`))
    .sort();
  if (matches.length === 0) throw new Error(`no run for ${prefix}`);
  return join(runsDir, matches.at(-1));
};
const readJsonl = (path) =>
  existsSync(path)
    ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    : [];

const encodedProbeRoot = probeRoot.replace(/[/.]/g, "-");
const sanitizeString = (value) =>
  value
    .replaceAll(probeRoot, "/probe")
    .replaceAll(encodedProbeRoot, "-probe")
    .replaceAll(homedir(), "/Users/probe")
    .replace(/\/private\/tmp\/claude-\d+/g, "/tmp/probe");
const sanitize = (value) => {
  if (typeof value === "string") return sanitizeString(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, sanitize(inner)]));
  }
  return value;
};

const createNormalizer = () => {
  const ids = new Map();
  return (value) => {
    if (value === undefined || value === null) return undefined;
    if (!ids.has(value)) ids.set(value, `id-${ids.size + 1}`);
    return ids.get(value);
  };
};

const defined = (record) =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));

const KEEP_RESPONSE_TOOLS = new Set(["AskUserQuestion", "ExitPlanMode"]);
const SKIPPED_TRANSCRIPT_TYPES = new Set([
  "api-request-blob",
  "api-request",
  "api-request-shape",
  "data-flow-records",
]);

function blocksOf(entry, norm) {
  const content = entry.message?.content;
  if (typeof content === "string") return [{ type: "text", text: sanitizeString(content).slice(0, 400) }];
  if (!Array.isArray(content)) return undefined;
  return content.map((block) => defined({
    type: block.type,
    text: block.type === "text" ? sanitizeString(block.text) : undefined,
    thinkingLength: block.type === "thinking" ? block.thinking.length : undefined,
    toolUseId: norm(block.id ?? block.tool_use_id),
    name: block.name,
  }));
}

function buildCliFixture(scenario, runDir, meta = {}, norm = createNormalizer()) {
  const hookLines = readJsonl(join(runDir, "hooks.jsonl"));
  const payloads = hookLines.filter((entry) => entry.payload);
  const origin = payloads.find((entry) => entry.payload.hook_event_name === "UserPromptSubmit")?.t ?? payloads[0]?.t ?? 0;
  const events = [];
  for (const line of hookLines) {
    if (line.response) {
      events.push({ source: "hook-response", ms: line.t - origin, event: line.response.event, toolName: line.response.tool, rule: line.response.rule, output: sanitize(line.response.output) });
      continue;
    }
    const payload = line.payload;
    const toolName = payload.tool_name;
    events.push(defined({
      source: "hook",
      ms: line.t - origin,
      event: payload.hook_event_name,
      sessionId: norm(payload.session_id),
      promptId: norm(payload.prompt_id),
      turnId: norm(payload.turn_id),
      messageId: norm(payload.message_id),
      index: payload.index,
      final: payload.final,
      delta: payload.delta === undefined ? undefined : sanitizeString(payload.delta),
      toolName,
      toolUseId: norm(payload.tool_use_id),
      toolInput: payload.tool_input === undefined ? undefined : sanitize(payload.tool_input),
      toolResponse: toolName && KEEP_RESPONSE_TOOLS.has(toolName) && payload.tool_response !== undefined ? sanitize(payload.tool_response) : undefined,
      permissionMode: payload.permission_mode,
      startSource: payload.hook_event_name === "SessionStart" ? payload.source : undefined,
      lastAssistantMessage: payload.hook_event_name === "SubagentStop" || payload.last_assistant_message === undefined || payload.last_assistant_message === null ? undefined : sanitizeString(payload.last_assistant_message),
      prompt: payload.prompt === undefined ? undefined : sanitizeString(payload.prompt),
    }));
  }
  for (const { t, entry } of readJsonl(join(runDir, "transcript-timeline.jsonl"))) {
    if (SKIPPED_TRANSCRIPT_TYPES.has(entry.type)) continue;
    const isTurnEntry = entry.type === "user" || entry.type === "assistant";
    events.push(defined({
      source: "transcript",
      ms: t - origin,
      type: entry.type,
      subtype: entry.subtype,
      entrypoint: entry.entrypoint,
      sessionId: norm(entry.sessionId),
      messageId: entry.type === "assistant" ? norm(entry.message?.id) : undefined,
      blocks: isTurnEntry ? blocksOf(entry, norm) : undefined,
      operation: entry.type === "queue-operation" ? entry.operation : undefined,
      content: entry.type === "queue-operation" && typeof entry.content === "string" ? sanitizeString(entry.content) : undefined,
      attachmentType: entry.type === "attachment" ? entry.attachment?.type : undefined,
      attachmentPrompt: entry.attachment?.type === "queued_command" ? sanitizeString(entry.attachment.prompt) : undefined,
    }));
  }
  for (const line of readJsonl(join(runDir, "statusline.jsonl"))) {
    const status = line.statusline;
    events.push(defined({
      source: "statusline",
      ms: line.t - origin,
      model: status.model?.id,
      effort: status.effort?.level,
      contextWindowSize: status.context_window?.context_window_size,
      usedPercentage: status.context_window?.used_percentage ?? null,
      rateLimits: status.rate_limits
        ? defined({ five_hour: status.rate_limits.five_hour, seven_day: status.rate_limits.seven_day })
        : null,
    }));
  }
  const stop = [...payloads].reverse().find((entry) => entry.payload.hook_event_name === "Stop");
  const finalText = stop?.payload.last_assistant_message ?? "";
  if (finalText && finalText.length > 200) {
    let screen = "";
    const offsets = [];
    for (const { t, d } of readJsonl(join(runDir, "pty.jsonl"))) {
      screen += d.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, " ");
      offsets.push({ t, length: screen.length });
    }
    const promptAt = offsets.find(({ t }) => t >= origin)?.length ?? 0;
    const words = finalText.split(/\s+/).filter((word) => word.length >= 8 && finalText.split(word).length === 2);
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const word = words[Math.floor(words.length * fraction)];
      if (!word) continue;
      const position = screen.indexOf(word, promptAt);
      const hit = offsets.find(({ length }) => length > position);
      if (position >= 0 && hit) events.push({ source: "visible", ms: hit.t - origin, offsetInReply: finalText.indexOf(word) });
    }
  }
  events.sort((left, right) => left.ms - right.ms);
  const resolvedMeta = typeof meta === "function" ? meta(norm) : meta;
  return { scenario, transport: "cli", cliVersion, events, ...(Object.keys(resolvedMeta).length ? { meta: resolvedMeta } : {}) };
}

function buildSdkFixture(scenario, runDir) {
  const events = readJsonl(join(runDir, "sdk-events.jsonl")).map((entry) => defined({
    source: "sdk",
    ms: entry.t,
    type: entry.type,
    subtype: entry.subtype,
    streamEvent: entry.event
      ? defined({
          type: entry.event.type,
          index: entry.event.index,
          deltaType: entry.event.delta?.type,
          blockType: entry.event.content_block?.type,
          text: entry.event.delta?.text ?? entry.event.delta?.thinking,
        })
      : undefined,
  }));
  return { scenario, transport: "sdk", cliVersion, events };
}

const write = (name, fixture) => {
  writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(fixture, null, 2)}\n`);
  process.stdout.write(`${name}: ${fixture.events.length} events\n`);
};

write("p02-long-line.cli", buildCliFixture("p02-long-line", latestRun("p02-long-line")));
write("p02-long-line.sdk", buildSdkFixture("p02-long-line", latestRun("sdk-p02-long-line")));
write("p02-thinking.cli", buildCliFixture("p02-thinking", latestRun("p02-thinking")));
write("p02-thinking.sdk", buildSdkFixture("p02-thinking", latestRun("sdk-p02-thinking")));
write("p02-tool-only.cli", buildCliFixture("p02-tool-only", latestRun("p02-tool-only")));
write("p04-steer-during-tool.cli", buildCliFixture("p04-steer-during-tool", latestRun("p04-steer-during-tool")));
write("p09-ask-user-question.cli", buildCliFixture("p09-ask-user-question", latestRun("p09-ask-user-question")));
write("p09-plan-mode.cli", buildCliFixture("p09-plan-mode", latestRun("p09-plan-mode")));

const p07 = join(probeRoot, "p07");
const sourceOriginal = join(p07, "source-original.jsonl");
const [recordedHash, sourcePath] = readFileSync(join(p07, "source.sha256"), "utf8").trim().split(/\s+/);
const sourceNorm = createNormalizer();
write("p07-sdk-source.sdk", {
  scenario: "p07-sdk-source",
  transport: "sdk",
  cliVersion,
  events: readJsonl(sourceOriginal)
    .filter((entry) => entry.type === "user" || entry.type === "assistant")
    .map((entry) => defined({
      source: "transcript",
      ms: 0,
      type: entry.type,
      entrypoint: entry.entrypoint,
      sessionId: sourceNorm(entry.sessionId),
      blocks: blocksOf(entry, sourceNorm),
    })),
  meta: {
    sha256AtCreation: recordedHash,
    sha256AfterCliForks: createHash("sha256").update(readFileSync(sourcePath)).digest("hex"),
  },
});
for (const scenario of ["p07-fork-compact", "p07-fork-after-compact", "p07-checkpoint-flag", "p07-checkpoint-copy", "p07-checkpoint-after-compact"]) {
  write(`${scenario}.cli`, buildCliFixture(scenario, latestRun(scenario), {
    args: JSON.parse(readFileSync(join(latestRun(scenario), "invocation.json"), "utf8")).args
      .filter((arg) => arg.startsWith("--") && !["--settings", "--setting-sources", "--strict-mcp-config", "--model"].includes(arg)),
  }, sourceNorm));
}

const servedCatalogLines = (runDir) =>
  readFileSync(join(runDir, "debug.log"), "utf8")
    .split("\n")
    .filter((line) => line.includes("[servedCatalog]"))
    .map((line) => line.replace(/^\S+ \[DEBUG\] /, ""));
const messagesRequestSources = (runDir) =>
  [...readFileSync(join(runDir, "debug.log"), "utf8").matchAll(/\[API REQUEST\] \/v1\/messages(?!\/)\S* .*?source=(\S+)/g)].map((match) => match[1]);

const maintenanceRun = latestRun("p17-maintenance-local");
write("p17-maintenance-local.cli", buildCliFixture("p17-maintenance-local", maintenanceRun, {
  messagesRequestSources: messagesRequestSources(maintenanceRun),
  servedCatalogLog: servedCatalogLines(maintenanceRun),
}));

const catalogDir = join(probeRoot, "catalog");
const refreshLog = join(probeRoot, "catalog-refresh.log");
if (existsSync(refreshLog)) {
  const states = readFileSync(refreshLog, "utf8").split("\n").filter((line) => line.startsWith("{\"now\""));
  const refreshRun = latestRun("p17-catalog-refresh");
  write("p17-catalog-refresh.cli", buildCliFixture("p17-catalog-refresh", refreshRun, {
    runStartedAt: JSON.parse(readFileSync(join(refreshRun, "invocation.json"), "utf8")).startedAt,
    catalogBefore: JSON.parse(states[0]),
    catalogAfter: JSON.parse(states.at(-1)),
    messagesRequestSources: messagesRequestSources(refreshRun),
    servedCatalogLog: servedCatalogLines(refreshRun),
  }));
}
write("p17-model-catalog.cache", {
  scenario: "p17-model-catalog",
  transport: "cli",
  cliVersion,
  events: [],
  meta: JSON.parse(readFileSync(join(catalogDir, "snapshot-before-refresh.json"), "utf8")),
});

const sdkMaintenance = JSON.parse(readFileSync(join(latestRun("sdk-maintenance"), "maintenance.json"), "utf8"));
write("p17-maintenance.sdk", {
  scenario: "p17-maintenance",
  transport: "sdk",
  cliVersion,
  events: [],
  meta: {
    initializationKeys: sdkMaintenance.initializationKeys,
    models: sdkMaintenance.models.map((model) => defined({
      value: model.value,
      resolvedModel: model.resolvedModel,
      displayName: model.displayName,
      description: model.description,
      supportsEffort: model.supportsEffort,
      supportedEffortLevels: model.supportedEffortLevels,
      supportsAdaptiveThinking: model.supportsAdaptiveThinking,
      supportsFastMode: model.supportsFastMode,
      supportsAutoMode: model.supportsAutoMode,
      supportsThinkingOff: model.supportsThinkingOff,
    })),
    commandCount: sdkMaintenance.commandCount,
    commandNames: sdkMaintenance.commands.map((command) => command.name),
    accountKeys: Object.keys(sdkMaintenance.account),
    usageKeys: sdkMaintenance.usageKeys,
  },
});
