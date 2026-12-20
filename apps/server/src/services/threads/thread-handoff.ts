import { createHash } from "node:crypto";
import {
  getEnvironment,
  getLatestCompletedRootCommandExecutionEventRow,
  getThread,
  type EnvironmentRow,
} from "@pult/db";
import type { PromptInput, Thread } from "@pult/domain";
import type {
  CreateThreadEnvironmentArgs,
  HandoffThreadRequest,
  PreviewThreadHandoffRequest,
  ThreadHandoffPreview,
} from "@pult/server-contract";
import { ApiError } from "../../errors.js";
import type { LoggedPendingInteractionWorkSessionDeps } from "../../types.js";
import {
  readCommitInputs,
  type GitPluginRpc,
} from "../environments/git-plugin-reads.js";
import { createThreadFromRequest } from "./thread-create.js";
import { getLastExecutionOptions } from "./thread-events.js";
import { resolveExistingThreadPermissionMode } from "./thread-execution-plan.js";
import {
  buildThreadHandoffBrief,
  type ThreadHandoffBriefChanges,
  type ThreadHandoffBriefCommand,
  type ThreadHandoffBriefMessage,
} from "./thread-handoff-brief.js";
import {
  resolveThreadConversationRowsOptions,
  resolveThreadProviderDisplayName,
} from "./thread-timeline-windows.js";
import { listThreadConversationRows, toThreadEventWithMeta } from "./timeline.js";

type ThreadHandoffDeps = LoggedPendingInteractionWorkSessionDeps;

const HANDOFF_CHANGES_TIMEOUT_MS = 5_000;
const HANDOFF_MAX_DIFF_BYTES = 1;
const HANDOFF_MAX_FILE_LIST_BYTES = 8 * 1024;

function requireHandoffSourceThread(
  deps: Pick<ThreadHandoffDeps, "db">,
  sourceThreadId: string,
): Thread {
  const sourceThread = getThread(deps.db, sourceThreadId);
  if (
    sourceThread === null ||
    sourceThread.deletedAt !== null ||
    sourceThread.visibility === "hidden"
  ) {
    throw new ApiError(404, "thread_not_found", "Source thread not found");
  }
  if (sourceThread.archivedAt !== null) {
    throw new ApiError(
      400,
      "invalid_request",
      "Unarchive the source thread before continuing it in another agent",
    );
  }
  return sourceThread;
}

function liveSourceEnvironment(
  deps: Pick<ThreadHandoffDeps, "db">,
  sourceThread: Thread,
): EnvironmentRow | null {
  if (sourceThread.environmentId === null) return null;
  const environment = getEnvironment(deps.db, sourceThread.environmentId);
  if (environment === null || environment.status === "destroyed") return null;
  return environment;
}

export function resolveHandoffEnvironment(
  request: Pick<HandoffThreadRequest, "environment">,
  sourceEnvironment: Pick<EnvironmentRow, "hostId" | "id"> | null,
): CreateThreadEnvironmentArgs {
  if (request.environment.type === "source") {
    return sourceEnvironment === null
      ? { type: "project-default" }
      : { type: "reuse", environmentId: sourceEnvironment.id };
  }
  if (sourceEnvironment === null) {
    throw new ApiError(
      400,
      "invalid_request",
      "A new worktree needs the source thread's machine, and the source thread has no environment",
    );
  }
  return {
    type: "host",
    hostId: sourceEnvironment.hostId,
    workspace: {
      type: "managed-worktree",
      baseBranch:
        request.environment.baseBranch === undefined
          ? { kind: "default" }
          : { kind: "named", name: request.environment.baseBranch },
    },
  };
}

function listBriefMessages(
  deps: Pick<ThreadHandoffDeps, "db" | "providerRegistry">,
  sourceThread: Thread,
): ThreadHandoffBriefMessage[] {
  return listThreadConversationRows(
    deps.db,
    sourceThread,
    resolveThreadConversationRowsOptions(deps, sourceThread),
  ).flatMap((row): ThreadHandoffBriefMessage[] => {
    if (row.role === "assistant") return [{ role: "assistant", text: row.text }];
    if (row.initiator !== "user" || row.turnRequest.status === "rejected") {
      return [];
    }
    return [{ role: "user", text: row.text }];
  });
}

function readLastCommand(
  deps: Pick<ThreadHandoffDeps, "db">,
  sourceThread: Thread,
): ThreadHandoffBriefCommand | null {
  const row = getLatestCompletedRootCommandExecutionEventRow(deps.db, {
    threadId: sourceThread.id,
  });
  if (row === null) return null;
  const { event } = toThreadEventWithMeta(row);
  if (
    event.type !== "item/completed" ||
    event.item.type !== "commandExecution"
  ) {
    return null;
  }
  return {
    command: event.item.command,
    exitCode: event.item.exitCode ?? null,
    output: event.item.aggregatedOutput ?? "",
  };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
    timer.unref();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function readChanges(
  deps: Pick<ThreadHandoffDeps, "logger">,
  plugins: GitPluginRpc,
  environment: EnvironmentRow | null,
): Promise<ThreadHandoffBriefChanges | null> {
  if (
    environment === null ||
    environment.status !== "ready" ||
    environment.path === null ||
    !environment.isGitRepo
  ) {
    return null;
  }
  try {
    const inputs = await withTimeout(
      readCommitInputs(plugins, {
        environmentId: environment.id,
        workspacePath: environment.path,
        maxDiffBytes: HANDOFF_MAX_DIFF_BYTES,
        maxFileListBytes: HANDOFF_MAX_FILE_LIST_BYTES,
      }),
      HANDOFF_CHANGES_TIMEOUT_MS,
    );
    if (inputs === null) return null;
    if (!inputs.status.workingTree.hasUncommittedChanges) {
      return { kind: "clean" };
    }
    const files = inputs.diff.files
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0);
    return {
      kind: "changed",
      shortstat: inputs.diff.shortstat,
      files,
      truncated: inputs.diff.truncated,
    };
  } catch (error) {
    deps.logger.warn(
      `Handoff brief skipped changed files for environment ${environment.id}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

function stalePreviewError() {
  return new ApiError(
    409,
    "handoff_preview_stale",
    "The handoff brief changed. Refresh the preview before continuing.",
  );
}

async function prepareHandoff(
  deps: ThreadHandoffDeps,
  plugins: GitPluginRpc,
  request: PreviewThreadHandoffRequest | HandoffThreadRequest,
) {
  const source = requireHandoffSourceThread(deps, request.sourceThreadId);
  if (
    "providerId" in request &&
    deps.providerRegistry.get(request.providerId) === undefined
  ) {
    throw new ApiError(
      400,
      "invalid_request",
      `Unknown provider ${request.providerId}`,
    );
  }
  const sourceEnvironment = liveSourceEnvironment(deps, source);
  const environment = resolveHandoffEnvironment(request, sourceEnvironment);
  const changes = await readChanges(deps, plugins, sourceEnvironment);
  const sourceThread = requireHandoffSourceThread(deps, request.sourceThreadId);
  const currentEnvironment = liveSourceEnvironment(deps, sourceThread);
  if (
    currentEnvironment?.id !== sourceEnvironment?.id ||
    currentEnvironment?.path !== sourceEnvironment?.path
  ) {
    throw stalePreviewError();
  }
  const sourceExecution = getLastExecutionOptions(deps, sourceThread.id);
  const brief = buildThreadHandoffBrief({
    sourceThread: {
      id: sourceThread.id,
      projectId: sourceThread.projectId,
      title: sourceThread.title ?? sourceThread.titleFallback ?? sourceThread.id,
    },
    sourceProviderName:
      resolveThreadProviderDisplayName(deps, sourceThread.providerId) ??
      sourceThread.providerId,
    sourceModel: sourceExecution?.model ?? null,
    messages: listBriefMessages(deps, sourceThread),
    changes,
    lastCommand: readLastCommand(deps, sourceThread),
    sourceWorkspacePath:
      request.environment.type === "new-worktree"
        ? (sourceEnvironment?.path ?? null)
        : null,
  });
  const revision = createHash("sha256")
    .update(JSON.stringify({ brief, environment }))
    .digest("base64url");
  return { sourceThread, environment, brief, revision };
}

export async function previewThreadHandoff(
  deps: ThreadHandoffDeps,
  plugins: GitPluginRpc,
  request: PreviewThreadHandoffRequest,
): Promise<ThreadHandoffPreview> {
  const { brief, revision } = await prepareHandoff(deps, plugins, request);
  const { mentions: _mentions, ...preview } = brief;
  return { ...preview, revision };
}

export async function createThreadHandoffFromRequest(
  deps: ThreadHandoffDeps,
  plugins: GitPluginRpc,
  request: HandoffThreadRequest,
) {
  const { sourceThread, environment, brief, revision } = await prepareHandoff(
    deps,
    plugins,
    request,
  );
  if (
    request.expectedPreviewRevision !== undefined &&
    request.expectedPreviewRevision !== revision
  ) {
    throw stalePreviewError();
  }
  const input: PromptInput[] = [
    { type: "text", text: brief.text, mentions: brief.mentions },
    ...(request.input.length === 0
      ? []
      : [
          { type: "text" as const, text: "\n\n", mentions: [] },
          ...request.input,
        ]),
  ];
  return createThreadFromRequest(deps, {
    projectId: sourceThread.projectId,
    providerId: request.providerId,
    origin: request.origin,
    input,
    environment,
    originKind: "handoff",
    sourceThreadId: sourceThread.id,
    startedOnBehalfOf: null,
    executionInputSources: {
      providerId: "explicit",
      ...(request.model === undefined ? {} : { model: "explicit" }),
      ...(request.reasoningLevel === undefined
        ? {}
        : { reasoningLevel: "explicit" }),
      ...(request.serviceTier === undefined ? {} : { serviceTier: "explicit" }),
      permissionMode: "explicit",
    },
    ...(request.model === undefined ? {} : { model: request.model }),
    ...(request.reasoningLevel === undefined
      ? {}
      : { reasoningLevel: request.reasoningLevel }),
    ...(request.serviceTier === undefined
      ? {}
      : { serviceTier: request.serviceTier }),
    permissionMode:
      request.permissionMode ??
      resolveExistingThreadPermissionMode(deps, sourceThread.id),
    sectionId: sourceThread.sectionId,
    pinned: sourceThread.pinnedAt !== null,
    ...(request.title === undefined ? {} : { title: request.title }),
    ...(request.sendAt === undefined ? {} : { sendAt: request.sendAt }),
    ...(request.pluginSubmission === undefined
      ? {}
      : { pluginSubmission: request.pluginSubmission }),
  });
}
