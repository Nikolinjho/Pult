import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";

const probeRoot = resolve(process.env.PULT_PROBE_ROOT ?? "");
if (!process.env.PULT_PROBE_ROOT) throw new Error("PULT_PROBE_ROOT is required");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const runDir = join(probeRoot, "runs", `sdk-maintenance-${stamp}`);
const workspace = join(probeRoot, "ws", "p17");
mkdirSync(runDir, { recursive: true });
mkdirSync(workspace, { recursive: true });

const promptEnd = new AbortController();
async function* noMessages() {
  await new Promise((done) => promptEnd.signal.addEventListener("abort", () => done(), { once: true }));
}
const session = query({
  prompt: noMessages(),
  options: {
    cwd: workspace,
    env: {
      HOME: process.env.HOME,
      USER: process.env.USER,
      PATH: `${dirname(process.execPath)}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
      TMPDIR: process.env.TMPDIR,
      CLAUDE_CODE_ENTRYPOINT: "cli",
    },
    persistSession: false,
    settingSources: [],
    strictMcpConfig: true,
    pathToClaudeCodeExecutable: process.env.PULT_PROBE_CLAUDE ?? "/opt/homebrew/bin/claude",
  },
});
const initialization = await session.initializationResult();
const usage = await session.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true });
promptEnd.abort();
session.close();

const redactAccount = (account) =>
  Object.fromEntries(Object.entries(account ?? {}).map(([key, value]) => [key, typeof value === "string" && /email|organization|org/i.test(key) ? "<redacted>" : value]));
const result = {
  initializationKeys: Object.keys(initialization).sort(),
  models: initialization.models,
  commands: initialization.commands.map((command) => ({ name: command.name, argumentHint: command.argumentHint })),
  commandCount: initialization.commands.length,
  account: redactAccount(initialization.account),
  usageKeys: Object.keys(usage ?? {}).sort(),
  usage,
};
writeFileSync(join(runDir, "maintenance.json"), JSON.stringify(result, null, 2));
process.stdout.write(`${JSON.stringify({ runDir, initializationKeys: result.initializationKeys, modelCount: result.models.length, modelFields: Object.keys(result.models[0] ?? {}), commandCount: result.commandCount, accountKeys: Object.keys(result.account), usageKeys: result.usageKeys }, null, 2)}\n`);
process.exit(0);
