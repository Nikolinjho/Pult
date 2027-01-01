import type { PultPluginApi } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  automationRetryDelayMs,
  claimAutomationScheduledRun,
  closeAutomationRun,
  listAutomationRuns,
  listDueAutomations,
  parseAutomationExecution,
  parseAutomationTrigger,
  type AutomationRow,
  type AutomationRunRow,
  type Db,
} from "./data.js";
import { runEventCheck } from "./event-check.js";
import { claimAutomationEventCheck } from "./event-data.js";
import {
  readRetryHandoff,
  RETRY_DECISION_WAIT_MS,
  type RetryHandoff,
  type RetryHandoffApi,
} from "./retry-handoff.js";
import { publishAutomationChange } from "./realtime.js";
import type { ScriptRunScope } from "./script-runner.js";
import { computeNextScheduledTime } from "./schedule-helpers.js";
import {
  errorMessage,
  executeAgentRun,
  executeScriptRun,
  type AgentRunApi,
  type ScriptRunApi,
} from "./run.js";
import {
  createScriptWorkingDirectoryResolver,
  type ScriptWorkingDirectoryResolver,
} from "./working-directory.js";

const DUE_AUTOMATION_BATCH_SIZE = 100;
export const SWEEP_INTERVAL_MS = 10_000;

const hostListSchema = z.array(
  z.object({ status: z.enum(["connected", "disconnected"]) }).passthrough(),
);
type SweepApi = AgentRunApi &
  ScriptRunApi &
  RetryHandoffApi & {
    sdk: { hosts: { list(): Promise<unknown> } };
  };

function buildScheduleFailureHandler(
  db: Db,
  args: {
    run: AutomationRunRow;
  },
): (error: unknown) => void {
  return (error) => {
    closeAutomationRun(db, {
      runId: args.run.id,
      status: "failed",
      error: errorMessage(error),
      now: Date.now(),
    });
  };
}

function isQuickRetry(
  automation: AutomationRow,
  failedRun: AutomationRunRow & { finishedAt: number },
): boolean {
  return (
    automation.targetThreadId === null &&
    automation.updatedAt <= failedRun.finishedAt &&
    automation.nextRunAt ===
      failedRun.finishedAt +
        automationRetryDelayMs(automation.consecutiveFailures)
  );
}

async function readFailedRunHandoff(
  pult: RetryHandoffApi,
  db: Db,
  args: { automation: AutomationRow; now: number },
): Promise<RetryHandoff> {
  const [latestRun] = listAutomationRuns(db, {
    automationId: args.automation.id,
    limit: 1,
  });
  if (
    latestRun === undefined ||
    latestRun.status !== "failed" ||
    latestRun.trigger !== "schedule" ||
    latestRun.threadId === null ||
    latestRun.finishedAt === null
  ) {
    return { kind: "re-run", failedTurn: null };
  }
  const { finishedAt } = latestRun;
  let handoff: RetryHandoff;
  try {
    handoff = await readRetryHandoff(pult, {
      threadId: latestRun.threadId,
      failedAt: latestRun.finishedAt,
      now: args.now,
    });
  } catch (error) {
    pult.log.warn(
      `Could not read the retry state of failed automation run ${latestRun.id} in thread ${latestRun.threadId}: ${errorMessage(error)}`,
    );
    handoff =
      args.now - latestRun.finishedAt < RETRY_DECISION_WAIT_MS
        ? { kind: "wait" }
        : { kind: "re-run", failedTurn: null };
  }
  switch (handoff.kind) {
    case "stand-down":
      return {
        kind: "stand-down",
        reason: `failed run ${latestRun.id} is not re-run: ${handoff.reason}`,
      };
    case "wait":
      return handoff;
    case "re-run":
      return isQuickRetry(args.automation, { ...latestRun, finishedAt })
        ? handoff
        : { kind: "re-run", failedTurn: null };
  }
}

async function processDueAutomation(
  pult: SweepApi,
  db: Db,
  args: {
    pluginDataDir: string;
    automation: AutomationRow;
    now: number;
    agentHostsAvailable: boolean;
    resolveWorkingDirectory: ScriptWorkingDirectoryResolver;
    scriptRuns: ScriptRunScope;
  },
): Promise<void> {
  if (args.automation.nextRunAt === null) return;
  const expectedNextRunAt = args.automation.nextRunAt;
  let newNextRunAt: number | null;
  let trigger;
  let execution;
  try {
    trigger = parseAutomationTrigger(args.automation.triggerConfig);
    execution = parseAutomationExecution(args.automation.execution);
    newNextRunAt =
      trigger.triggerType === "once"
        ? null
        : computeNextScheduledTime({
            cron: trigger.cron,
            now: args.now,
            timezone: trigger.timezone,
          });
  } catch (error) {
    pult.log.error(
      `Skipping due automation ${args.automation.id} with invalid stored configuration: ${errorMessage(error)}`,
    );
    return;
  }

  if (execution.mode === "agent" && !args.agentHostsAvailable) {
    return;
  }

  if (trigger.triggerType === "event") {
    const { id } = args.automation;
    const { checking } = args.scriptRuns;
    if (
      newNextRunAt === null ||
      checking.has(id) ||
      !claimAutomationEventCheck(db, {
        automationId: id,
        expectedNextRunAt,
        newNextRunAt,
      })
    ) {
      return;
    }
    checking.add(id);
    void runEventCheck(pult, db, {
      pluginDataDir: args.pluginDataDir,
      automation: args.automation,
      trigger,
      manualRun: null,
      resolveWorkingDirectory: args.resolveWorkingDirectory,
      scriptRuns: args.scriptRuns,
    })
      .catch((error: unknown) => {
        pult.log.error(
          `Event check of automation ${id} failed unexpectedly: ${errorMessage(error)}`,
        );
      })
      .finally(() => checking.delete(id));
    return;
  }

  const handoff: RetryHandoff =
    execution.mode === "agent"
      ? await readFailedRunHandoff(pult, db, {
          automation: args.automation,
          now: args.now,
        })
      : { kind: "re-run", failedTurn: null };
  if (handoff.kind === "wait") return;
  const claim = claimAutomationScheduledRun(db, {
    automationId: args.automation.id,
    expectedNextRunAt,
    newNextRunAt,
    now: args.now,
    skipReason: handoff.kind === "stand-down" ? handoff.reason : null,
  });
  if (!claim.advanced) return;
  publishAutomationChange(pult, args.automation.projectId, [
    "automations-changed",
    "automation-runs-changed",
  ]);
  if (claim.run.status === "skipped") return;
  const onFailure = buildScheduleFailureHandler(db, {
    run: claim.run,
  });
  if (execution.mode === "agent") {
    await executeAgentRun(pult, db, {
      automation: args.automation,
      run: claim.run,
      execution,
      ...(handoff.kind === "re-run" && handoff.failedTurn !== null
        ? { failedTurn: handoff.failedTurn }
        : {}),
      onFailure,
    });
  } else {
    void executeScriptRun(pult, db, {
      pluginDataDir: args.pluginDataDir,
      automation: args.automation,
      run: claim.run,
      execution,
      onFailure,
      resolveWorkingDirectory: args.resolveWorkingDirectory,
      scriptRuns: args.scriptRuns,
    }).catch((error: unknown) => {
      pult.log.error(
        `Detached script automation ${args.automation.id} failed unexpectedly: ${errorMessage(error)}`,
      );
    });
  }
}

async function hasConnectedHost(
  pult: Pick<PultPluginApi, "log"> & {
    sdk: { hosts: { list(): Promise<unknown> } };
  },
): Promise<boolean> {
  try {
    return hostListSchema
      .parse(await pult.sdk.hosts.list())
      .some((host) => host.status === "connected");
  } catch (error) {
    pult.log.warn(
      `Failed to list hosts for automation sweep: ${errorMessage(error)}`,
    );
    return false;
  }
}

export async function sweepDueAutomations(
  pult: SweepApi,
  db: Db,
  args: {
    pluginDataDir: string;
    serverHostId: string | null;
    scriptRuns: ScriptRunScope;
    isHostAwake: (now: number) => Promise<boolean>;
    now?: number;
  },
): Promise<void> {
  const now = args.now ?? Date.now();
  const due = listDueAutomations(db, { now, limit: DUE_AUTOMATION_BATCH_SIZE });
  if (due.length === 0 || !(await args.isHostAwake(now))) return;
  const agentHostsAvailable = await hasConnectedHost(pult);
  const resolveWorkingDirectory = createScriptWorkingDirectoryResolver({
    sdk: pult.sdk,
    pluginDataDir: args.pluginDataDir,
    serverHostId: args.serverHostId,
  });
  for (const automation of due) {
    try {
      await processDueAutomation(pult, db, {
        pluginDataDir: args.pluginDataDir,
        automation,
        now,
        agentHostsAvailable,
        resolveWorkingDirectory,
        scriptRuns: args.scriptRuns,
      });
    } catch (error) {
      pult.log.error(
        `Failed to process due automation ${automation.id}: ${errorMessage(error)}`,
      );
    }
  }
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const settle = () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", settle);
      resolve();
    };
    const timeout = setTimeout(settle, ms);
    signal.addEventListener("abort", settle, { once: true });
  });
}
