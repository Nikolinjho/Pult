import { appendFileSync, existsSync, readFileSync } from "node:fs";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const receivedAt = Date.now();
const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const logPath = process.env.PULT_PROBE_HOOK_LOG;
if (!logPath) process.exit(0);
if (process.argv[2] === "statusline") {
  appendFileSync(logPath.replace(/hooks\.jsonl$/, "statusline.jsonl"), `${JSON.stringify({ t: receivedAt, statusline: payload })}\n`);
  process.stdout.write("probe");
  process.exit(0);
}
appendFileSync(logPath, `${JSON.stringify({ t: receivedAt, payload })}\n`);

const rulesPath = process.env.PULT_PROBE_RESPONDER;
const rules = rulesPath && existsSync(rulesPath)
  ? JSON.parse(readFileSync(rulesPath, "utf8"))
  : [];

const matches = (candidate, entry) =>
  candidate.event === entry.hook_event_name &&
  (candidate.tool === undefined || candidate.tool === entry.tool_name);
const occurrence = readFileSync(logPath, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .filter((entry) => entry.payload && entry.payload.hook_event_name === payload.hook_event_name && entry.payload.tool_name === payload.tool_name)
  .length;
const rule = rules.find(
  (candidate) =>
    matches(candidate, payload) &&
    (candidate.occurrence === undefined || candidate.occurrence === occurrence),
);
if (!rule) process.exit(0);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
if (rule.delayMs) await sleep(rule.delayMs);
if (rule.waitForFile) {
  const deadline = Date.now() + (rule.waitTimeoutMs ?? 120000);
  while (!existsSync(rule.waitForFile) && Date.now() < deadline) await sleep(50);
}

function answersFor(questions, pick) {
  return Object.fromEntries(
    questions.map((question) => [
      question.question,
      pick.text ?? question.options[pick.optionIndex ?? 0].label,
    ]),
  );
}

function buildOutput() {
  switch (rule.respond) {
    case "pre-allow":
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          permissionDecisionReason: "probe allow",
        },
      };
    case "pre-allow-echo":
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          updatedInput: payload.tool_input,
        },
      };
    case "pre-answer":
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "allow",
          updatedInput: {
            ...payload.tool_input,
            answers: answersFor(payload.tool_input.questions, rule.pick ?? {}),
          },
        },
      };
    case "pre-deny":
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: rule.message ?? "probe deny",
        },
      };
    case "permission-allow":
      return {
        hookSpecificOutput: {
          hookEventName: "PermissionRequest",
          decision: {
            behavior: "allow",
            ...(rule.echoInput ? { updatedInput: payload.tool_input } : {}),
            ...(rule.updatedPermissions
              ? { updatedPermissions: rule.updatedPermissions }
              : {}),
          },
        },
      };
    case "permission-answer":
      return {
        hookSpecificOutput: {
          hookEventName: "PermissionRequest",
          decision: {
            behavior: "allow",
            updatedInput: {
              ...payload.tool_input,
              answers: answersFor(payload.tool_input.questions, rule.pick ?? {}),
            },
          },
        },
      };
    case "permission-deny":
      return {
        hookSpecificOutput: {
          hookEventName: "PermissionRequest",
          decision: {
            behavior: "deny",
            message: rule.message ?? "probe deny",
            ...(rule.interrupt ? { interrupt: true } : {}),
          },
        },
      };
    default:
      return undefined;
  }
}

const output = buildOutput();
appendFileSync(
  logPath,
  `${JSON.stringify({ t: Date.now(), response: { event: payload.hook_event_name, tool: payload.tool_name ?? null, rule: rule.respond, output: output ?? null } })}\n`,
);
if (output) process.stdout.write(JSON.stringify(output));
