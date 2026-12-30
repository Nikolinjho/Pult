import { experimental_sliceUtf16Head as sliceUtf16Head } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  closeAutomationRun,
  parseAutomationExecution,
  type AutomationRow,
  type AutomationRunRow,
  type Db,
} from "./data.js";
import {
  finishEventCheck,
  type AutomationEvent,
  type EventCheckOutcome,
} from "./event-data.js";
import { EVENT_SKIP_REASONS } from "./event-skip-reasons.js";
import {
  AUTOMATION_EVENT_ID_MAX_LENGTH,
  AUTOMATION_EVENT_TEXT_MAX_LENGTH,
  AUTOMATION_EVENT_TITLE_MAX_LENGTH,
  AUTOMATION_EVENTS_PER_CHECK_MAX,
} from "./limits.js";
import { publishAutomationChange } from "./realtime.js";
import type { AutomationEventTrigger } from "./rpc-types.js";
import {
  errorMessage,
  executeAgentRun,
  runAutomationScript,
  type AgentRunApi,
  type ScriptRunApi,
} from "./run.js";
import { mapScriptResultToRun, type ScriptRunScope } from "./script-runner.js";
import type { ScriptWorkingDirectoryResolver } from "./working-directory.js";

const eventLineSchema = z.object({
  id: z
    .union([z.string().trim().min(1), z.number().finite()])
    .transform(String)
    .pipe(z.string().max(AUTOMATION_EVENT_ID_MAX_LENGTH)),
  title: z.string().trim().min(1),
  text: z.string().default(""),
});

function parseEventLine(line: string): AutomationEvent | null {
  try {
    const parsed = eventLineSchema.safeParse(JSON.parse(line));
    if (!parsed.success) return null;
    return {
      id: parsed.data.id,
      title: sliceUtf16Head(
        parsed.data.title.replace(/\s+/gu, " "),
        AUTOMATION_EVENT_TITLE_MAX_LENGTH,
      ),
      text: sliceUtf16Head(parsed.data.text, AUTOMATION_EVENT_TEXT_MAX_LENGTH),
    };
  } catch {
    return null;
  }
}

export function parseEvents(
  stdout: string,
): { events: AutomationEvent[] } | { error: string } {
  const events = new Map<string, AutomationEvent>();
  for (const [index, line] of stdout.split(/\r?\n/u).entries()) {
    if (line.trim().length === 0) continue;
    const event = parseEventLine(line);
    if (event === null) {
      return {
        error: `Line ${index + 1} of the watch script output is not an event. Print one JSON object per line: {"id":"…","title":"…","text":"…"}`,
      };
    }
    if (!events.has(event.id)) events.set(event.id, event);
    if (events.size > AUTOMATION_EVENTS_PER_CHECK_MAX) {
      return {
        error: `The watch script printed more than ${AUTOMATION_EVENTS_PER_CHECK_MAX} events`,
      };
    }
  }
  return { events: [...events.values()] };
}

interface EventCheckArgs {
  pluginDataDir: string;
  automation: AutomationRow;
  trigger: AutomationEventTrigger;
  manualRun: AutomationRunRow | null;
  resolveWorkingDirectory: ScriptWorkingDirectoryResolver;
  scriptRuns: ScriptRunScope;
}

export function runEventCheck(
  pult: AgentRunApi & ScriptRunApi,
  db: Db,
  args: EventCheckArgs,
): Promise<void> {
  return args.scriptRuns.track(checkEvents(pult, db, args));
}

async function readEvents(
  pult: ScriptRunApi,
  args: EventCheckArgs,
): Promise<
  | { events: AutomationEvent[] }
  | { error: string }
  | { interrupted: string | null }
> {
  try {
    const result = await runAutomationScript(pult, {
      ...args,
      script: args.trigger.check,
      runId: args.manualRun?.id,
    });
    const mapped = mapScriptResultToRun(result);
    if (result.interrupted) return { interrupted: mapped.skipReason };
    return mapped.error === null
      ? parseEvents(result.stdout)
      : { error: mapped.error };
  } catch (error) {
    return { error: errorMessage(error) };
  }
}

function closeManualRun(
  db: Db,
  run: AutomationRunRow | null,
  result: { error: string } | { skipReason: string | null },
): void {
  if (run === null) return;
  closeAutomationRun(db, {
    runId: run.id,
    ...("error" in result
      ? { status: "failed", error: result.error }
      : { status: "skipped", skipReason: result.skipReason }),
    now: Date.now(),
  });
}

async function checkEvents(
  pult: AgentRunApi & ScriptRunApi,
  db: Db,
  args: EventCheckArgs,
): Promise<void> {
  const result = await readEvents(pult, args);
  if ("interrupted" in result) {
    closeManualRun(db, args.manualRun, { skipReason: result.interrupted });
    return;
  }
  const outcome: EventCheckOutcome = finishEventCheck(db, {
    automationId: args.automation.id,
    triggerConfig: args.automation.triggerConfig,
    manualRunId: args.manualRun?.id ?? null,
    result,
    now: Date.now(),
  });
  if (outcome.kind === "failed") {
    closeManualRun(db, args.manualRun, { error: outcome.error });
    pult.log.warn(
      `Event check of automation ${args.automation.id} failed: ${outcome.error}`,
    );
  } else if (outcome.kind !== "start") {
    closeManualRun(db, args.manualRun, {
      skipReason: EVENT_SKIP_REASONS[outcome.kind],
    });
  }
  publishAutomationChange(pult, args.automation.projectId, [
    "automations-changed",
    "automation-runs-changed",
  ]);
  if (outcome.kind !== "start") return;
  const { automation, run, event } = outcome;
  const onFailure = (error: unknown): void => {
    closeAutomationRun(db, {
      runId: run.id,
      status: "failed",
      error: errorMessage(error),
      now: Date.now(),
    });
  };
  const execution = parseAutomationExecution(automation.execution);
  if (execution.mode !== "agent") {
    onFailure(new Error("An event automation needs an agent execution"));
    return;
  }
  await executeAgentRun(pult, db, {
    automation,
    run,
    execution,
    event,
    onFailure,
  });
}
