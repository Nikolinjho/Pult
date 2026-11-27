import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const runDir = process.argv[2];
const readJsonl = (name) =>
  existsSync(join(runDir, name))
    ? readFileSync(join(runDir, name), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    : [];
const hooks = readJsonl("hooks.jsonl").filter((entry) => entry.payload);
const transcript = readJsonl("transcript-timeline.jsonl");
const pty = readJsonl("pty.jsonl");
const submit = hooks.find((entry) => entry.payload.hook_event_name === "UserPromptSubmit");
const origin = submit?.t ?? hooks[0]?.t ?? 0;
const rel = (t) => t - origin;

const rows = [];
for (const { t, payload } of hooks) {
  const detail = {};
  if (payload.hook_event_name === "MessageDisplay") {
    Object.assign(detail, { index: payload.index, final: payload.final, deltaChars: payload.delta.length, newlines: (payload.delta.match(/\n/g) ?? []).length, message_id: payload.message_id, turn_id: payload.turn_id });
  }
  if (payload.tool_name) Object.assign(detail, { tool: payload.tool_name, tool_use_id: payload.tool_use_id ?? null });
  if (payload.hook_event_name === "Stop") detail.lastChars = payload.last_assistant_message?.length;
  if (payload.agent_id) detail.agent_id = payload.agent_id;
  rows.push({ ms: rel(t), source: "hook", kind: payload.hook_event_name, ...detail });
}
for (const { t, entry } of transcript) {
  const content = entry.message?.content;
  const blocks = Array.isArray(content)
    ? content.map((block) => `${block.type}${block.type === "text" ? `(${block.text.length})` : ""}${block.type === "thinking" ? `(${block.thinking.length})` : ""}`).join(",")
    : typeof content === "string" ? `string(${content.length})` : undefined;
  rows.push({ ms: rel(t), source: "transcript", kind: entry.type, subtype: entry.subtype, blocks, msgId: entry.message?.id, usage: entry.message?.usage ? { in: entry.message.usage.input_tokens, out: entry.message.usage.output_tokens } : undefined, entrypoint: entry.entrypoint });
}

const stop = [...hooks].reverse().find((entry) => entry.payload.hook_event_name === "Stop");
const finalText = stop?.payload.last_assistant_message ?? "";
if (finalText) {
  const stripped = [];
  let acc = "";
  for (const { t, d } of pty) {
    acc += d.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, " ");
    stripped.push({ t, len: acc.length });
  }
  const words = finalText.split(/\s+/).filter((word) => word.length >= 8 && finalText.split(word).length === 2);
  const probes = [0.1, 0.3, 0.5, 0.7, 0.9].map((fraction) => words[Math.floor(words.length * fraction)]).filter(Boolean);
  for (const word of probes) {
    const position = acc.indexOf(word, stripped.find(({ t }) => t >= origin)?.len ?? 0);
    const hit = stripped.find(({ len }) => len > position);
    rows.push({ ms: hit ? rel(hit.t) : null, source: "pty", kind: "word-visible", word, offsetInReply: finalText.indexOf(word) });
  }
}
rows.sort((left, right) => (left.ms ?? Infinity) - (right.ms ?? Infinity));
for (const row of rows) process.stdout.write(`${JSON.stringify(row)}\n`);
