import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { query } from "@anthropic-ai/claude-agent-sdk";

const here = dirname(fileURLToPath(import.meta.url));
const scenario = JSON.parse(readFileSync(resolve(process.argv[2]), "utf8"));
const probeRoot = resolve(process.env.PULT_PROBE_ROOT ?? "");
if (!process.env.PULT_PROBE_ROOT) throw new Error("PULT_PROBE_ROOT is required");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const runDir = join(probeRoot, "runs", `sdk-${scenario.name}-${stamp}`);
const workspace = join(probeRoot, "ws", scenario.workspace ?? scenario.name);
mkdirSync(runDir, { recursive: true });
mkdirSync(workspace, { recursive: true });
const eventLog = join(runDir, "sdk-events.jsonl");
writeFileSync(eventLog, "");

const env = {
  HOME: process.env.HOME,
  USER: process.env.USER,
  PATH: `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
  TMPDIR: process.env.TMPDIR,
  LANG: "en_US.UTF-8",
  CLAUDE_CODE_ENTRYPOINT: "cli",
};

const prompt = scenario.sdk.prompt;
const startedAt = Date.now();
const record = (message) => {
  const event = message.type === "stream_event" ? message.event : undefined;
  appendFileSync(eventLog, `${JSON.stringify({ t: Date.now() - startedAt, type: message.type, subtype: message.subtype, event: event ? { type: event.type, index: event.index, delta: event.delta, content_block: event.content_block } : undefined, message: message.type === "stream_event" ? undefined : message })}\n`);
};

const permissionLog = [];
const options = {
  cwd: workspace,
  env,
  model: scenario.sdk.model ?? "haiku",
  includePartialMessages: true,
  settingSources: [],
  pathToClaudeCodeExecutable: process.env.PULT_PROBE_CLAUDE ?? "/opt/homebrew/bin/claude",
  permissionMode: scenario.sdk.permissionMode ?? "default",
  ...(scenario.sdk.effort ? { effort: scenario.sdk.effort } : {}),
  ...(scenario.sdk.thinking ? { thinking: scenario.sdk.thinking } : {}),
  canUseTool: async (toolName, input, context) => {
    permissionLog.push({ t: Date.now() - startedAt, toolName, input, toolUseID: context.toolUseID });
    if (toolName === "AskUserQuestion") {
      const answers = Object.fromEntries(input.questions.map((question) => [question.question, question.options[0].label]));
      return { behavior: "allow", updatedInput: { ...input, answers } };
    }
    return { behavior: "allow", updatedInput: input };
  },
};

let resume = scenario.sdk.resume;
for (const nextPrompt of scenario.sdk.prompts ?? [prompt]) {
  const stream = query({ prompt: nextPrompt, options: { ...options, ...(resume ? { resume } : {}) } });
  for await (const message of stream) {
    record(message);
    if (message.type === "system" && message.subtype === "init") resume = message.session_id;
    if (message.type === "result") break;
  }
}
writeFileSync(join(runDir, "permissions.json"), JSON.stringify(permissionLog, null, 2));
const events = readFileSync(eventLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const textDeltas = events.filter((event) => event.event?.type === "content_block_delta" && event.event.delta?.type === "text_delta");
const thinkingDeltas = events.filter((event) => event.event?.type === "content_block_delta" && event.event.delta?.type === "thinking_delta");
const init = events.find((event) => event.type === "system" && event.subtype === "init");
const summary = {
  scenario: scenario.name,
  runDir,
  sessionId: init?.message.session_id,
  textDeltaCount: textDeltas.length,
  firstTextDeltaMs: textDeltas[0]?.t ?? null,
  lastTextDeltaMs: textDeltas.at(-1)?.t ?? null,
  deltasWithoutNewlineBeforeFinal: textDeltas.filter((event) => !event.event.delta.text.includes("\n")).length,
  thinkingDeltaCount: thinkingDeltas.length,
  resultMs: events.find((event) => event.type === "result")?.t ?? null,
  permissionCalls: permissionLog.map((entry) => entry.toolName),
};
writeFileSync(join(runDir, "summary.json"), JSON.stringify(summary, null, 2));
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
process.exit(0);
