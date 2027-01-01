import { isAbsolute, join } from "node:path";
import type { PultPluginApi } from "@pult/plugin-sdk";
import { z } from "zod";
import {
  createAutomation,
  createManualRun,
  decodeAutomationRow,
  deleteAutomation,
  getAutomationForProject,
  listAllAutomations,
  listAutomationRuns,
  listAutomationsForProject,
  listAutomationsTargetingThread,
  listRunningAutomationRunsByThread,
  parseAutomationTrigger,
  setAutomationEnabled,
  toAutomationResponse,
  toAutomationRunResponse,
  updateAutomation,
  closeAutomationRun,
  INITIAL_EVENT_CHECK,
  type AutomationRow,
  type Db,
} from "./data.js";
import { runEventCheck } from "./event-check.js";
import { createAutomationId } from "./ids.js";
import {
  providerRoutingForEnvironment,
  resolvePermissionMode,
} from "./provider-permissions.js";
import { publishAutomationChange } from "./realtime.js";
import { isPrintableWorkingDirectoryPath } from "./limits.js";
import {
  AUTOMATION_RUNS_LIMIT_MAX,
  WORKING_DIRECTORY_CONTROL_CHARACTER_MESSAGE,
  automationRunListResponseSchema,
  automationsOverviewResponseSchema,
  type AgentExecutionUpdate,
  type AutomationExecution,
  type AutomationExecutionRequest,
  type AutomationDetailReadResult,
  type AutomationDetailResponse,
  type AutomationReadProblem,
  type AutomationReadResult,
  type AutomationRunListResponse,
  type AutomationRunRpcResponse,
  type AutomationResponse,
  type AutomationScriptExecution,
  type AutomationScriptWorkingDirectory,
  type AutomationTrigger,
  type AutomationTriggerRequest,
  type AutomationsOverviewResponse,
  type EventTriggerUpdate,
  type ListAutomationsInput,
  type ResolvedCreateAutomationInput,
  type ResolvedAutomationRunsInput,
  type RunAutomationInput,
  type ScriptExecutionUpdate,
  type UpdateAutomationInput,
} from "./rpc-types.js";
import {
  computeInitialNextRunAt,
  computeNextScheduledTime,
  validateOnceDefinition,
  validateScheduleDefinition,
} from "./schedule-helpers.js";
import {
  automationScriptDir,
  deleteAutomationScriptDir,
  deleteAutomationScriptFile,
  readAutomationScript,
  writeInlineAutomationScript,
} from "./script-files.js";
import { errorMessage, executeAgentRun, executeScriptRun } from "./run.js";
import type { ScriptRunScope } from "./script-runner.js";
import {
  createScriptWorkingDirectoryResolver,
  projectPathForHost,
} from "./working-directory.js";

type ServiceApi = Pick<PultPluginApi, "realtime" | "log"> & {
  server: Pick<PultPluginApi["server"], "loopbackBaseUrl">;
  sdk: {
    system: { config(): Promise<{ primaryHostId: string | null }> };
    projects: Pick<PultPluginApi["sdk"]["projects"], "get" | "list">;
    providers: Pick<PultPluginApi["sdk"]["providers"], "list">;
    threads: Pick<
      PultPluginApi["sdk"]["threads"],
      "get" | "retry" | "send" | "spawn"
    >;
  };
};

export interface AutomationService {
  overview(): Promise<AutomationsOverviewResponse>;
  list(input: ListAutomationsInput): AutomationReadResult[];
  get(input: {
    projectId: string;
    automationId: string;
  }): Promise<AutomationDetailReadResult>;
  create(
    input: ResolvedCreateAutomationInput,
  ): Promise<AutomationDetailResponse>;
  update(input: UpdateAutomationInput): Promise<AutomationDetailResponse>;
  delete(input: {
    projectId: string;
    automationId: string;
  }): Promise<{ ok: true }>;
  pause(input: { projectId: string; automationId: string }): AutomationResponse;
  resume(input: {
    projectId: string;
    automationId: string;
  }): AutomationResponse;
  run(input: RunAutomationInput): Promise<AutomationRunRpcResponse>;
  runs(input: ResolvedAutomationRunsInput): AutomationRunListResponse;
}

function requireProjectAutomation(
  db: Db,
  args: { projectId: string; automationId: string },
): AutomationRow {
  const automation = getAutomationForProject(db, args);
  if (!automation) throw new Error("Automation not found");
  return automation;
}

type TriggerSchedule =
  | { triggerType: "once"; runAt: number }
  | { triggerType: "schedule" | "event"; cron: string; timezone: string };

function validateTrigger(trigger: TriggerSchedule, now = Date.now()): void {
  if (trigger.triggerType !== "once") {
    validateScheduleDefinition({
      cron: trigger.cron,
      timezone: trigger.timezone,
    });
  } else {
    validateOnceDefinition({ runAt: trigger.runAt, now });
  }
}

function computeNextRunAt(trigger: TriggerSchedule, now: number): number {
  if (trigger.triggerType === "once") {
    return trigger.runAt;
  }
  return computeNextScheduledTime({
    cron: trigger.cron,
    timezone: trigger.timezone,
    now,
  });
}

async function assertNotRecursiveCreation(
  pult: ServiceApi,
  db: Db,
  createdByThreadId: string | undefined,
): Promise<void> {
  if (createdByThreadId === undefined) return;
  if (listRunningAutomationRunsByThread(db, createdByThreadId).length > 0) {
    throw new Error(
      "Threads executing an automation run cannot create automations",
    );
  }
  const thread = await pult.sdk.threads.get({ threadId: createdByThreadId });
  if (thread.originPluginId === "automations") {
    throw new Error("Automation-spawned threads cannot create automations");
  }
}

type ResolvedStoredExecution<T = AutomationExecution> = {
  execution: T;
  writtenScriptFile?: string;
};

type ResolvedStoredTrigger = {
  trigger: AutomationTrigger;
  writtenScriptFile?: string;
};

function assertTriggerFitsExecution(
  trigger: Pick<AutomationTrigger, "triggerType">,
  execution: Pick<AutomationExecution, "mode"> & { targetThreadId?: string },
): void {
  if (trigger.triggerType !== "event") return;
  if (execution.mode !== "agent") {
    throw new Error("An event automation needs an agent execution");
  }
  if (execution.targetThreadId !== undefined) {
    throw new Error(
      "An event automation starts a new thread for each event and cannot target an existing thread",
    );
  }
}

const PROJECT_WORKING_DIRECTORY = { type: "project" } as const;
const AUTOMATION_STORAGE_WORKING_DIRECTORY = {
  type: "automation-storage",
} as const;

function validateScriptWorkingDirectory(
  workingDirectory: AutomationScriptWorkingDirectory,
): void {
  if (workingDirectory.type !== "path") return;
  if (!isAbsolute(workingDirectory.path)) {
    throw new Error(
      "A script working directory must be automation-storage, project, or an absolute path on the Pult server host",
    );
  }
  if (!isPrintableWorkingDirectoryPath(workingDirectory.path)) {
    throw new Error(WORKING_DIRECTORY_CONTROL_CHARACTER_MESSAGE);
  }
}

async function resolveStoredExecution(args: {
  pluginDataDir: string;
  automationId: string;
  execution: AutomationExecutionRequest;
  defaultWorkingDirectory: AutomationScriptWorkingDirectory;
}): Promise<ResolvedStoredExecution> {
  if (args.execution.mode !== "script") {
    return { execution: args.execution };
  }
  return resolveStoredScript({ ...args, execution: args.execution });
}

async function resolveStoredTrigger(args: {
  pluginDataDir: string;
  automationId: string;
  trigger: AutomationTriggerRequest;
  readDefaultWorkingDirectory: () => Promise<AutomationScriptWorkingDirectory>;
}): Promise<ResolvedStoredTrigger> {
  const { trigger } = args;
  if (trigger.triggerType !== "event") return { trigger };
  const stored = await resolveStoredScript({
    pluginDataDir: args.pluginDataDir,
    automationId: args.automationId,
    execution: trigger.check,
    defaultWorkingDirectory:
      trigger.check.workingDirectory ??
      (await args.readDefaultWorkingDirectory()),
  });
  return {
    trigger: { ...trigger, check: stored.execution },
    writtenScriptFile: stored.writtenScriptFile,
  };
}

async function applyEventTriggerUpdate(args: {
  pluginDataDir: string;
  automationId: string;
  current: AutomationTrigger;
  update: EventTriggerUpdate;
}): Promise<ResolvedStoredTrigger & { sourceChanged: boolean }> {
  const { current, update } = args;
  if (current.triggerType !== "event") {
    throw new Error("Event options can only update event automations");
  }
  const { check, ...schedule } = update;
  const trigger = { ...current, ...schedule };
  validateTrigger(trigger);
  if (check === undefined) return { trigger, sourceChanged: false };
  const stored = await applyScriptExecutionUpdate({
    pluginDataDir: args.pluginDataDir,
    automationId: args.automationId,
    current: current.check,
    update: check,
  });
  const { timeoutMs: _timeoutMs, ...source } = check;
  return {
    trigger: { ...trigger, check: stored.execution },
    writtenScriptFile: stored.writtenScriptFile,
    sourceChanged: Object.keys(source).length > 0,
  };
}

async function resolveStoredScript(args: {
  pluginDataDir: string;
  automationId: string;
  execution: Extract<AutomationExecutionRequest, { mode: "script" }>;
  defaultWorkingDirectory: AutomationScriptWorkingDirectory;
}): Promise<ResolvedStoredExecution<AutomationScriptExecution>> {
  const execution = {
    ...args.execution,
    workingDirectory:
      args.execution.workingDirectory ?? args.defaultWorkingDirectory,
  };
  validateScriptWorkingDirectory(execution.workingDirectory);
  if (execution.script !== undefined) {
    const scriptFile = await writeInlineAutomationScript({
      dataDir: args.pluginDataDir,
      automationId: args.automationId,
      content: execution.script,
      scriptFile: execution.scriptFile,
    });
    const { script: _script, ...rest } = execution;
    return {
      execution: { ...rest, scriptFile },
      writtenScriptFile: scriptFile,
    };
  }
  return { execution };
}

async function applyScriptExecutionUpdate(args: {
  pluginDataDir: string;
  automationId: string;
  current: AutomationExecution;
  update: ScriptExecutionUpdate;
}): Promise<ResolvedStoredExecution<AutomationScriptExecution>> {
  const { current, update } = args;
  if (current.mode !== "script") {
    throw new Error(
      "Script execution options can only update script automations",
    );
  }
  if (update.workingDirectory !== undefined) {
    validateScriptWorkingDirectory(update.workingDirectory);
  }
  const { env: currentEnv, ...settings } = current;
  const env = update.env ?? currentEnv;
  const next = {
    ...settings,
    ...(update.interpreter !== undefined
      ? { interpreter: update.interpreter }
      : {}),
    ...(update.timeoutMs !== undefined ? { timeoutMs: update.timeoutMs } : {}),
    ...(update.workingDirectory !== undefined
      ? { workingDirectory: update.workingDirectory }
      : {}),
    ...(env !== undefined && Object.keys(env).length > 0 ? { env } : {}),
  };
  if (update.script === undefined) return { execution: next };
  const scriptFile = await writeInlineAutomationScript({
    dataDir: args.pluginDataDir,
    automationId: args.automationId,
    content: update.script,
    scriptFile: update.scriptFile ?? current.scriptFile,
  });
  const { script: _script, ...rest } = next;
  return {
    execution: { ...rest, scriptFile },
    writtenScriptFile: scriptFile,
  };
}

async function discardUncommittedScript(args: {
  pult: Pick<ServiceApi, "log">;
  pluginDataDir: string;
  automationId: string;
  scriptFile: string | undefined;
}): Promise<void> {
  if (args.scriptFile === undefined) return;
  try {
    await deleteAutomationScriptFile({
      dataDir: args.pluginDataDir,
      automationId: args.automationId,
      scriptFile: args.scriptFile,
    });
  } catch (error) {
    args.pult.log.warn(
      `Failed to discard uncommitted script for automation ${args.automationId}: ${errorMessage(error)}`,
    );
  }
}

function withStoredScriptPath(
  pluginDataDir: string,
  automation: AutomationResponse,
): AutomationResponse {
  const { trigger, execution } = automation;
  const withPath = <T extends { scriptFile?: string }>(script: T) =>
    script.scriptFile === undefined
      ? script
      : {
          ...script,
          storedScriptPath: join(
            automationScriptDir(pluginDataDir, automation.id),
            script.scriptFile,
          ),
        };
  return {
    ...automation,
    trigger:
      trigger.triggerType === "event"
        ? { ...trigger, check: withPath(trigger.check) }
        : trigger,
    execution: execution.mode === "script" ? withPath(execution) : execution,
  };
}

function toStoredAutomationResponse(
  pluginDataDir: string,
  row: AutomationRow,
): AutomationResponse {
  return withStoredScriptPath(pluginDataDir, toAutomationResponse(row));
}

type AutomationWriteOperation = "run" | "pause" | "resume" | "update";

const MISSING_PROMPT_OPERATION: Record<AutomationWriteOperation, string> = {
  run: "it can run",
  pause: "it can be paused",
  resume: "it can be resumed",
  update: "other fields can be updated",
};

const INVALID_DATA_OPERATION: Record<AutomationWriteOperation, string> = {
  run: "run",
  pause: "paused",
  resume: "resumed",
  update: "updated",
};

function automationWriteError(
  row: AutomationRow,
  operation: AutomationWriteOperation,
  problem: AutomationReadProblem["problem"],
): Error {
  return problem === "missing-agent-prompt"
    ? new Error(
        `Automation "${row.name}" requires a prompt before ${MISSING_PROMPT_OPERATION[operation]}. Edit it and add a prompt first.`,
      )
    : new Error(
        `Automation "${row.name}" has invalid stored data and cannot be ${INVALID_DATA_OPERATION[operation]}. Delete it and recreate it.`,
      );
}

function requireCanonicalAutomationForWrite(
  pluginDataDir: string,
  row: AutomationRow,
  operation: AutomationWriteOperation,
): AutomationResponse {
  const decoded = decodeAutomationRow(row);
  if ("error" in decoded) {
    throw automationWriteError(row, operation, decoded.automation.problem);
  }
  return withStoredScriptPath(pluginDataDir, decoded.automation);
}

function toStoredAutomationReadResult(
  pult: Pick<ServiceApi, "log">,
  pluginDataDir: string,
  row: AutomationRow,
): AutomationReadResult {
  const decoded = decodeAutomationRow(row);
  if (!("error" in decoded)) {
    return withStoredScriptPath(pluginDataDir, decoded.automation);
  }
  if (decoded.automation.problem === "invalid-stored-data") {
    pult.log.warn(
      `Malformed stored automation ${row.id}: ${decoded.error.message}`,
    );
  }
  return decoded.automation;
}

async function resolveWorkingDirectoryForDisplay(args: {
  pult: Pick<ServiceApi, "log" | "sdk">;
  pluginDataDir: string;
  automation: AutomationResponse;
  workingDirectory: AutomationScriptWorkingDirectory;
}): Promise<string | null> {
  try {
    const resolve = createScriptWorkingDirectoryResolver({
      sdk: args.pult.sdk,
      pluginDataDir: args.pluginDataDir,
      serverHostId: (await args.pult.sdk.system.config()).primaryHostId,
    });
    return await resolve(args.automation.projectId, args.workingDirectory);
  } catch (error) {
    args.pult.log.warn(
      `Failed to resolve working directory for automation ${args.automation.id}: ${errorMessage(error)}`,
    );
    return null;
  }
}

async function withResolvedWorkingDirectory(args: {
  pult: Pick<ServiceApi, "log" | "sdk">;
  pluginDataDir: string;
  automation: AutomationResponse;
}): Promise<AutomationDetailResponse> {
  const { automation } = args;
  const { trigger, execution } = automation;
  const withDirectory = async <
    T extends { workingDirectory: AutomationScriptWorkingDirectory },
  >(
    script: T,
  ) => ({
    ...script,
    resolvedWorkingDirectory: await resolveWorkingDirectoryForDisplay({
      ...args,
      workingDirectory: script.workingDirectory,
    }),
  });
  return {
    ...automation,
    trigger:
      trigger.triggerType === "event"
        ? { ...trigger, check: await withDirectory(trigger.check) }
        : trigger,
    execution:
      execution.mode === "script" ? await withDirectory(execution) : execution,
  };
}

async function toEditableAutomationResponse(args: {
  pult: Pick<ServiceApi, "log" | "sdk">;
  pluginDataDir: string;
  automation: AutomationResponse;
}): Promise<AutomationDetailResponse> {
  const detail = await withResolvedWorkingDirectory(args);
  const { trigger, execution } = detail;
  const withContent = async <T extends { scriptFile?: string }>(script: T) => {
    if (script.scriptFile === undefined) return script;
    const { scriptFile, ...rest } = script;
    return {
      ...rest,
      script: await readAutomationScript({
        dataDir: args.pluginDataDir,
        automationId: detail.id,
        scriptFile,
      }),
    };
  };
  return {
    ...detail,
    trigger:
      trigger.triggerType === "event"
        ? { ...trigger, check: await withContent(trigger.check) }
        : trigger,
    execution:
      execution.mode === "script" ? await withContent(execution) : execution,
  };
}

async function toEditableAutomationReadResult(args: {
  pult: Pick<ServiceApi, "log" | "sdk">;
  pluginDataDir: string;
  row: AutomationRow;
}): Promise<AutomationDetailReadResult> {
  const automation = toStoredAutomationReadResult(
    args.pult,
    args.pluginDataDir,
    args.row,
  );
  if ("problem" in automation) return automation;
  return toEditableAutomationResponse({
    pult: args.pult,
    pluginDataDir: args.pluginDataDir,
    automation,
  });
}

interface ScriptReferences {
  trigger: AutomationTrigger;
  execution: AutomationExecution;
}

function referencedScriptFiles({
  trigger,
  execution,
}: ScriptReferences): Set<string> {
  return new Set(
    [
      trigger.triggerType === "event" ? trigger.check.scriptFile : undefined,
      execution.mode === "script" ? execution.scriptFile : undefined,
    ].filter((file) => file !== undefined),
  );
}

async function cleanupSupersededScripts(args: {
  pult: Pick<ServiceApi, "log">;
  pluginDataDir: string;
  automationId: string;
  previous: ScriptReferences;
  next: ScriptReferences;
}): Promise<void> {
  const previous = referencedScriptFiles(args.previous);
  const next = referencedScriptFiles(args.next);
  if (previous.size === 0) return;
  try {
    if (next.size === 0) {
      await deleteAutomationScriptDir({
        dataDir: args.pluginDataDir,
        automationId: args.automationId,
      });
      return;
    }
    for (const scriptFile of previous) {
      if (next.has(scriptFile)) continue;
      await deleteAutomationScriptFile({
        dataDir: args.pluginDataDir,
        automationId: args.automationId,
        scriptFile,
      });
    }
  } catch (error) {
    args.pult.log.warn(
      `Failed to remove superseded script for automation ${args.automationId}: ${errorMessage(error)}`,
    );
  }
}

function encodeRunCursor(startedAt: number, id: string): string {
  return Buffer.from(`${startedAt}:${id}`, "utf8").toString("base64url");
}

function applyAgentExecutionUpdate(
  execution: AutomationExecution,
  update: AgentExecutionUpdate,
): Extract<AutomationExecution, { mode: "agent" }> {
  if (execution.mode !== "agent") {
    throw new Error(
      "Agent execution options can only update agent automations",
    );
  }

  const next = {
    ...execution,
    ...(update.prompt !== undefined ? { prompt: update.prompt } : {}),
    ...(update.providerId !== undefined
      ? { providerId: update.providerId }
      : {}),
    ...(update.model !== undefined ? { model: update.model } : {}),
    ...(update.reasoningLevel !== undefined
      ? { reasoningLevel: update.reasoningLevel }
      : {}),
    ...(update.permissionMode !== undefined
      ? { permissionMode: update.permissionMode }
      : {}),
  };
  if (update.serviceTier === null) {
    delete next.serviceTier;
  } else if (update.serviceTier !== undefined) {
    next.serviceTier = update.serviceTier;
  }
  if (update.target === undefined) return next;
  if (update.target.type === "target-thread") {
    return { ...next, targetThreadId: update.target.threadId };
  }
  const { targetThreadId: _targetThreadId, ...withoutTargetThread } = next;
  return {
    ...withoutTargetThread,
    environment: update.target.environment,
  };
}

function parseRunCursor(
  cursor: string | undefined,
): { startedAt: number; id: string } | null {
  if (cursor === undefined) return null;
  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator <= 0) throw new Error("Invalid runs cursor");
  const startedAt = Number(decoded.slice(0, separator));
  const id = decoded.slice(separator + 1);
  if (!Number.isFinite(startedAt) || id.length === 0) {
    throw new Error("Invalid runs cursor");
  }
  return { startedAt, id };
}

async function projectNameById(
  pult: Pick<ServiceApi, "sdk" | "log">,
): Promise<Map<string, string>> {
  try {
    const projects = projectSummaryListSchema.parse(
      await pult.sdk.projects.list({ includePersonal: true }),
    );
    return new Map(
      projects
        .filter(
          (project) =>
            project.deletedAt === undefined || project.deletedAt === null,
        )
        .map((project) => [project.id, project.name ?? project.id]),
    );
  } catch (error) {
    pult.log.warn(
      `Failed to list projects for automations overview: ${errorMessage(error)}`,
    );
    return new Map();
  }
}

const projectAvailableSchema = z
  .object({
    id: z.string(),
    kind: z.enum(["standard", "personal"]),
    sources: z.array(z.unknown()),
  })
  .passthrough();
const projectSummarySchema = z
  .object({
    id: z.string(),
    name: z.string().optional(),
    deletedAt: z.number().nullable().optional(),
  })
  .passthrough();
const projectSummaryListSchema = z.array(projectSummarySchema);

async function requireProjectAvailable(
  pult: Pick<ServiceApi, "sdk">,
  projectId: string,
): Promise<z.infer<typeof projectAvailableSchema>> {
  try {
    return projectAvailableSchema.parse(
      await pult.sdk.projects.get({ projectId }),
    );
  } catch (error) {
    throw new Error(
      `Project ${projectId} is not available: ${errorMessage(error)}`,
    );
  }
}

function defaultScriptWorkingDirectory(
  project: z.infer<typeof projectAvailableSchema>,
  serverHostId: string | null,
): AutomationScriptWorkingDirectory {
  if (
    project.kind === "personal" ||
    serverHostId === null ||
    projectPathForHost(project, serverHostId) === null
  ) {
    return AUTOMATION_STORAGE_WORKING_DIRECTORY;
  }
  return PROJECT_WORKING_DIRECTORY;
}

export function createAutomationService(args: {
  pult: ServiceApi;
  db: Db;
  pluginDataDir: string;
  scriptRuns: ScriptRunScope;
}): AutomationService {
  const { pult, db, pluginDataDir, scriptRuns } = args;

  return {
    async overview() {
      const projects = await projectNameById(pult);
      const automations: AutomationsOverviewResponse["automations"] = [];
      for (const row of listAllAutomations(db)) {
        const projectName = projects.get(row.projectId);
        if (projects.size > 0 && projectName === undefined) continue;
        automations.push({
          automation: toStoredAutomationReadResult(pult, pluginDataDir, row),
          project: {
            id: row.projectId,
            name: projectName ?? row.projectId,
          },
        });
      }
      return automationsOverviewResponseSchema.parse({ automations });
    },

    list(input) {
      const rows =
        "projectId" in input
          ? listAutomationsForProject(db, input.projectId)
          : listAutomationsTargetingThread(db, input.targetThreadId);
      return rows.map((row) =>
        toStoredAutomationReadResult(pult, pluginDataDir, row),
      );
    },

    get(input) {
      return toEditableAutomationReadResult({
        pult,
        pluginDataDir,
        row: requireProjectAutomation(db, input),
      });
    },

    async create(payload) {
      const project = await requireProjectAvailable(pult, payload.projectId);
      const now = Date.now();
      validateTrigger(payload.trigger, now);
      assertTriggerFitsExecution(payload.trigger, payload.execution);
      await assertNotRecursiveCreation(pult, db, payload.createdByThreadId);
      if (payload.execution.mode === "agent") {
        await resolvePermissionMode(
          pult,
          payload.execution.providerId,
          payload.execution.permissionMode,
          providerRoutingForEnvironment(payload.execution.environment),
        );
      }
      const automationId = createAutomationId();
      const storedTrigger = await resolveStoredTrigger({
        pluginDataDir,
        automationId,
        trigger: payload.trigger,
        readDefaultWorkingDirectory: async () =>
          defaultScriptWorkingDirectory(
            project,
            (await pult.sdk.system.config()).primaryHostId,
          ),
      });
      const stored = await resolveStoredExecution({
        pluginDataDir,
        automationId,
        execution: payload.execution,
        defaultWorkingDirectory:
          payload.execution.mode === "script" &&
          payload.execution.workingDirectory === undefined
            ? defaultScriptWorkingDirectory(
                project,
                (await pult.sdk.system.config()).primaryHostId,
              )
            : AUTOMATION_STORAGE_WORKING_DIRECTORY,
      });
      let created: AutomationRow;
      try {
        created = createAutomation(db, {
          id: automationId,
          projectId: payload.projectId,
          name: payload.name,
          enabled: payload.enabled,
          trigger: storedTrigger.trigger,
          runMode: stored.execution.mode,
          execution: stored.execution,
          origin: payload.origin,
          createdByThreadId: payload.createdByThreadId ?? null,
          nextRunAt: computeInitialNextRunAt({
            trigger: payload.trigger,
            enabled: payload.enabled,
            now,
          }),
        });
      } catch (error) {
        await discardUncommittedScript({
          pult,
          pluginDataDir,
          automationId,
          scriptFile: stored.writtenScriptFile,
        });
        await discardUncommittedScript({
          pult,
          pluginDataDir,
          automationId,
          scriptFile: storedTrigger.writtenScriptFile,
        });
        throw error;
      }
      publishAutomationChange(pult, payload.projectId, "automations-changed");
      return withResolvedWorkingDirectory({
        pult,
        pluginDataDir,
        automation: toStoredAutomationResponse(pluginDataDir, created),
      });
    },

    async update(input) {
      const project = await requireProjectAvailable(pult, input.projectId);
      const current = requireProjectAutomation(db, input);
      const currentAutomation = decodeAutomationRow(current).automation;
      if (
        "problem" in currentAutomation &&
        currentAutomation.problem === "invalid-stored-data"
      ) {
        throw automationWriteError(
          current,
          "update",
          currentAutomation.problem,
        );
      }
      if (
        [input.execution, input.agent, input.script].filter(
          (entry) => entry !== undefined,
        ).length > 1
      ) {
        throw new Error(
          "execution, agent, and script updates cannot be combined",
        );
      }
      const now = Date.now();
      const currentExecution = currentAutomation.execution;
      const currentTrigger = parseAutomationTrigger(current.triggerConfig);
      const stagedScriptFiles: (string | undefined)[] = [];
      const patch: Parameters<typeof updateAutomation>[1]["patch"] = {};
      if (input.name !== undefined) patch.name = input.name;
      if (input.trigger !== undefined) {
        validateTrigger(input.trigger, now);
        assertTriggerFitsExecution(
          input.trigger,
          input.execution ?? currentExecution,
        );
        const stored = await resolveStoredTrigger({
          pluginDataDir,
          automationId: current.id,
          trigger: input.trigger,
          readDefaultWorkingDirectory: async () =>
            currentTrigger.triggerType === "event"
              ? currentTrigger.check.workingDirectory
              : defaultScriptWorkingDirectory(
                  project,
                  (await pult.sdk.system.config()).primaryHostId,
                ),
        });
        stagedScriptFiles.push(stored.writtenScriptFile);
        patch.trigger = stored.trigger;
        patch.nextRunAt = current.enabled
          ? computeNextRunAt(stored.trigger, now)
          : null;
        if (stored.trigger.triggerType === "event") {
          patch.eventCheck = INITIAL_EVENT_CHECK;
        } else if (currentTrigger.triggerType === "event") {
          patch.eventCheck = null;
        }
      }
      if (input.event !== undefined) {
        const stored = await applyEventTriggerUpdate({
          pluginDataDir,
          automationId: current.id,
          current: currentTrigger,
          update: input.event,
        });
        stagedScriptFiles.push(stored.writtenScriptFile);
        patch.trigger = stored.trigger;
        if (stored.sourceChanged) patch.eventCheck = INITIAL_EVENT_CHECK;
        if (
          current.enabled &&
          (input.event.cron !== undefined || input.event.timezone !== undefined)
        ) {
          patch.nextRunAt = computeNextRunAt(stored.trigger, now);
        }
      }
      if (input.execution !== undefined) {
        if (input.execution.mode === "agent") {
          await resolvePermissionMode(
            pult,
            input.execution.providerId,
            input.execution.permissionMode,
            providerRoutingForEnvironment(input.execution.environment),
          );
        }
        const stored = await resolveStoredExecution({
          pluginDataDir,
          automationId: current.id,
          execution: input.execution,
          defaultWorkingDirectory:
            currentExecution.mode === "script"
              ? currentExecution.workingDirectory
              : input.execution.mode === "script" &&
                  input.execution.workingDirectory === undefined
                ? defaultScriptWorkingDirectory(
                    project,
                    (await pult.sdk.system.config()).primaryHostId,
                  )
                : AUTOMATION_STORAGE_WORKING_DIRECTORY,
        });
        patch.execution = stored.execution;
        stagedScriptFiles.push(stored.writtenScriptFile);
      }
      if (input.agent !== undefined) {
        const updatedExecution = applyAgentExecutionUpdate(
          currentExecution,
          input.agent,
        );
        if (
          input.agent.providerId !== undefined ||
          input.agent.permissionMode !== undefined ||
          input.agent.target?.type === "environment"
        ) {
          await resolvePermissionMode(
            pult,
            updatedExecution.providerId,
            updatedExecution.permissionMode,
            providerRoutingForEnvironment(updatedExecution.environment),
          );
        }
        patch.execution = updatedExecution;
      }
      if (input.script !== undefined) {
        const stored = await applyScriptExecutionUpdate({
          pluginDataDir,
          automationId: current.id,
          current: currentExecution,
          update: input.script,
        });
        patch.execution = stored.execution;
        stagedScriptFiles.push(stored.writtenScriptFile);
      }
      if (
        "problem" in currentAutomation &&
        currentAutomation.problem === "missing-agent-prompt" &&
        (patch.execution === undefined ||
          (patch.execution.mode === "agent" && patch.execution.prompt === ""))
      ) {
        throw automationWriteError(
          current,
          "update",
          currentAutomation.problem,
        );
      }
      const discardStagedScripts = async () => {
        for (const scriptFile of stagedScriptFiles) {
          await discardUncommittedScript({
            pult,
            pluginDataDir,
            automationId: current.id,
            scriptFile,
          });
        }
      };
      const next = {
        trigger: patch.trigger ?? currentTrigger,
        execution: patch.execution ?? currentExecution,
      };
      let updated: AutomationRow | null;
      try {
        assertTriggerFitsExecution(next.trigger, next.execution);
        updated = updateAutomation(db, {
          projectId: input.projectId,
          automationId: input.automationId,
          patch,
        });
      } catch (error) {
        await discardStagedScripts();
        throw error;
      }
      if (!updated) {
        await discardStagedScripts();
        throw new Error("Automation not found");
      }
      await cleanupSupersededScripts({
        pult,
        pluginDataDir,
        automationId: current.id,
        previous: { trigger: currentTrigger, execution: currentExecution },
        next,
      });
      publishAutomationChange(pult, input.projectId, "automations-changed");
      return withResolvedWorkingDirectory({
        pult,
        pluginDataDir,
        automation: toStoredAutomationResponse(pluginDataDir, updated),
      });
    },

    async delete(input) {
      const automation = requireProjectAutomation(db, input);
      deleteAutomation(db, input);
      await deleteAutomationScriptDir({
        dataDir: pluginDataDir,
        automationId: automation.id,
      });
      publishAutomationChange(pult, input.projectId, [
        "automations-changed",
        "automation-runs-changed",
      ]);
      return { ok: true };
    },

    pause(input) {
      const current = requireProjectAutomation(db, input);
      requireCanonicalAutomationForWrite(pluginDataDir, current, "pause");
      const updated = setAutomationEnabled(db, {
        projectId: input.projectId,
        automationId: current.id,
        enabled: false,
        nextRunAt: null,
      });
      if (!updated) throw new Error("Automation not found");
      publishAutomationChange(pult, input.projectId, "automations-changed");
      return toStoredAutomationResponse(pluginDataDir, updated);
    },

    resume(input) {
      const current = requireProjectAutomation(db, input);
      const canonical = requireCanonicalAutomationForWrite(
        pluginDataDir,
        current,
        "resume",
      );
      const { trigger } = canonical;
      const now = Date.now();
      validateTrigger(trigger, now);
      const updated = setAutomationEnabled(db, {
        projectId: input.projectId,
        automationId: current.id,
        enabled: true,
        nextRunAt: computeNextRunAt(trigger, now),
        lastError: null,
        resetConsecutiveFailures: true,
      });
      if (!updated) throw new Error("Automation not found");
      publishAutomationChange(pult, input.projectId, "automations-changed");
      return toStoredAutomationResponse(pluginDataDir, updated);
    },

    async run(input) {
      const automation = requireProjectAutomation(db, input);
      const { execution } = requireCanonicalAutomationForWrite(
        pluginDataDir,
        automation,
        "run",
      );
      const now = Date.now();
      const { run, deduped } = createManualRun(db, {
        automationId: automation.id,
        runMode: automation.runMode,
        idempotencyKey: input.idempotencyKey ?? null,
        now,
      });
      if (!deduped) {
        publishAutomationChange(
          pult,
          input.projectId,
          "automation-runs-changed",
        );
        const closeFailedRun = (error: unknown): void => {
          closeAutomationRun(db, {
            runId: run.id,
            status: "failed",
            error: errorMessage(error),
            now: Date.now(),
          });
        };
        void (async () => {
          try {
            const trigger = parseAutomationTrigger(automation.triggerConfig);
            const readWorkingDirectoryResolver = async () =>
              createScriptWorkingDirectoryResolver({
                sdk: pult.sdk,
                pluginDataDir,
                serverHostId: (await pult.sdk.system.config()).primaryHostId,
              });
            if (trigger.triggerType === "event") {
              await runEventCheck(pult, db, {
                pluginDataDir,
                automation,
                trigger,
                manualRun: run,
                scriptRuns,
                resolveWorkingDirectory: await readWorkingDirectoryResolver(),
              });
            } else if (execution.mode === "agent") {
              await executeAgentRun(pult, db, {
                automation,
                run,
                execution,
                onFailure: closeFailedRun,
              });
            } else {
              await executeScriptRun(pult, db, {
                pluginDataDir,
                automation,
                run,
                execution,
                onFailure: closeFailedRun,
                scriptRuns,
                resolveWorkingDirectory: await readWorkingDirectoryResolver(),
              });
            }
          } catch (error) {
            closeFailedRun(error);
            pult.log.error(
              `Manual automation run ${run.id} failed unexpectedly: ${errorMessage(error)}`,
            );
            publishAutomationChange(pult, input.projectId, [
              "automations-changed",
              "automation-runs-changed",
            ]);
          }
        })();
      }
      return { run: toAutomationRunResponse(run) };
    },

    runs(input) {
      requireProjectAutomation(db, input);
      const limit = Math.min(input.limit, AUTOMATION_RUNS_LIMIT_MAX);
      const runs = listAutomationRuns(db, {
        automationId: input.automationId,
        limit: limit + 1,
        cursor: parseRunCursor(input.cursor),
      });
      const hasMore = runs.length > limit;
      const page = hasMore ? runs.slice(0, limit) : runs;
      const last = page[page.length - 1];
      return automationRunListResponseSchema.parse({
        runs: page.map(toAutomationRunResponse),
        nextCursor:
          hasMore && last ? encodeRunCursor(last.startedAt, last.id) : null,
      });
    },
  };
}
