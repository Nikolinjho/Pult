import { Command } from "commander";
import { randomUUID } from "node:crypto";
import {
  THREAD_UNDO_DURATION_MS,
  threadVisibilitySchema,
  type PermissionMode,
  type ReasoningLevel,
  type ServiceTier,
  type ThreadParentNotifications,
  type ThreadVisibility,
} from "@pult/domain";
import { threadEnvironmentUnavailableApiErrorSchema } from "@pult/server-contract";
import { action, CliExitError } from "../../action.js";
import { createCliPultSdk } from "../../client.js";
import { outputJson, reportOperation } from "../../command-result.js";
import { requireTextInput, TEXT_FILE_HELP_SUFFIX } from "../../text-input.js";
import {
  PultHttpError,
  type PultSdk,
  type ThreadRestoreFilesResult,
  type ThreadRetryResult,
  type ThreadSendResult,
} from "@pult/sdk";
import type { QueuedMessageWaitingOn } from "@pult/domain";
import {
  collectOption,
  confirmDestructiveAction,
  parseReasoningLevel,
  prependErrorContext,
  requireThreadIdOrSelf,
} from "../helpers.js";
import {
  resolveContextThreadId,
  resolveExplicitIdFlag,
} from "../../context-env.js";
import {
  parseParentNotifications,
  parsePermissionMode,
  parseServiceTier,
  SERVICE_TIER_HELP,
  PARENT_NOTIFICATIONS_HELP,
  PERMISSION_MODE_HELP,
  PLAN_HELP,
  buildPromptInputs,
  uploadClientAttachmentInputs,
} from "./helpers.js";
import { SEND_AT_HELP, parseFutureTime, parseSendAt } from "./send-time.js";

interface ThreadUpdateCommandOptions {
  self?: boolean;
  json?: boolean;
  title?: string;
  parentThread?: string;
  clearParentThread?: boolean;
  section?: string;
  clearSection?: boolean;
  model?: string;
  reasoningLevel?: string;
  visibility?: string;
  parentNotifications?: string;
}

interface ThreadArchiveCommandOptions {
  self?: boolean;
  json?: boolean;
}

interface ThreadArchiveResult {
  threadId: string;
  alreadyArchived: boolean;
  archivedAt: number | null;
  archivedThreadIds: string[];
}

async function archiveOneThread(
  sdk: PultSdk,
  threadId: string,
): Promise<ThreadArchiveResult> {
  let archivedThreadIds: string[];
  try {
    archivedThreadIds = (await sdk.threads.archive({ threadId }))
      .archivedThreadIds;
  } catch (err: unknown) {
    throw prependErrorContext(`Failed to archive thread ${threadId}`, err);
  }
  const { archivedAt } = await sdk.threads.get({ threadId });
  return {
    threadId,
    alreadyArchived: !archivedThreadIds.includes(threadId),
    archivedAt,
    archivedThreadIds,
  };
}

function describeArchiveResult({
  threadId,
  alreadyArchived,
  archivedAt,
  archivedThreadIds,
}: ThreadArchiveResult): string {
  const headline = !alreadyArchived
    ? `Thread ${threadId} archived`
    : archivedAt === null
      ? `Thread ${threadId} was already archived`
      : `Thread ${threadId} was already archived at ${new Date(archivedAt).toLocaleString()}`;
  const cascadedCount = archivedThreadIds.filter(
    (archivedId) => archivedId !== threadId,
  ).length;
  if (cascadedCount === 0) return headline;
  return `${headline} (${cascadedCount} related thread${cascadedCount === 1 ? "" : "s"} ${alreadyArchived ? "" : "also "}archived)`;
}

interface ThreadUnarchiveCommandOptions {
  self?: boolean;
  json?: boolean;
}

interface ThreadRestoreEnvironmentCommandOptions {
  self?: boolean;
  json?: boolean;
}

interface ThreadPinCommandOptions {
  self?: boolean;
  json?: boolean;
}

interface ThreadSnoozeCommandOptions {
  self?: boolean;
  json?: boolean;
  until: string;
}

interface ThreadRegenerateTitleCommandOptions {
  self?: boolean;
  json?: boolean;
}

interface ThreadDeleteCommandOptions {
  withUndo?: boolean;
  confirmChildThreads?: boolean;
  yes?: boolean;
  json?: boolean;
}

interface ThreadTellCommandOptions {
  json?: boolean;
  messageFile?: string;
  model?: string;
  permissionMode?: string;
  reasoningLevel?: string;
  serviceTier?: string;
  mode?: string;
  plan?: boolean;
  file?: string[];
  image?: string[];
  sendAt?: string;
  compactFirst?: boolean;
}

interface ThreadActionOptions {
  self?: boolean;
  json?: boolean;
}

interface ThreadRetryCommandOptions {
  self?: boolean;
  json?: boolean;
  turn?: string;
  sendAt?: string;
  reason?: string;
}

interface ThreadRestoreFilesCommandOptions {
  json?: boolean;
  preview?: boolean;
  self?: boolean;
  to: string;
  undo?: boolean;
}

const SKIPPED_FILE_REASONS: Record<
  ThreadRestoreFilesResult["skipped"][number]["reason"],
  string
> = {
  contested: "also changed outside this thread",
  conversion: "Git converts its bytes",
  blocked: "another file or folder is in the way",
  too_large: "new file larger than 10 MB",
};

function formatRestoredFiles(
  mode: "preview" | "apply" | "undo",
  result: ThreadRestoreFilesResult,
): string[] {
  const heading = {
    preview: "Would restore",
    apply: "Restored",
    undo: "Undid the restore of",
  }[mode];
  return [
    `${heading} ${result.restored.length} file(s)`,
    ...result.restored.map((path) => `  ${path}`),
    ...(result.skipped.length === 0
      ? []
      : [
          `Skipped ${result.skipped.length} file(s)`,
          ...result.skipped.map(
            ({ path, reason }) => `  ${path}: ${SKIPPED_FILE_REASONS[reason]}`,
          ),
        ]),
  ];
}

interface ThreadEditMessageCommandOptions {
  expectedRequestSequence?: string;
  json?: boolean;
  message?: string;
  messageFile?: string;
  self?: boolean;
}

type ThreadTellDeliveryMode = "auto" | "queue" | "steer" | "interrupt";

interface PostThreadMessageArgs {
  getUrl: () => string;
  threadId: string;
  message: string;
  mode: ThreadTellDeliveryMode;
  model?: string;
  permissionMode?: PermissionMode;
  reasoningLevel?: ReasoningLevel;
  serviceTier?: ServiceTier;
  senderThreadId?: string;
  plan?: boolean;
  files?: readonly string[];
  images?: readonly string[];
  sendAt?: number;
  compactFirst: boolean;
}

// The server's own answer plus the mode we asked for. `sendAt` used to be
// echoed back here so the outcome line could name the time; the queued arm of
// the response now carries it, along with the reason, so the CLI no longer
// has to reconstruct what happened from the flags it sent.
type PostThreadMessageResult = ThreadSendResult & {
  mode: ThreadTellDeliveryMode;
};

interface ThreadUpdateBody {
  title?: string;
  sectionId?: string | null;
  parentThreadId?: string | null;
  model?: string;
  reasoningLevel?: ReasoningLevel;
  visibility?: ThreadVisibility;
  parentNotifications?: ThreadParentNotifications;
}

export function registerActionsCommands(
  parent: Command,
  getUrl: () => string,
): void {
  parent
    .command("update [id]")
    .description("Update a thread")
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .option("--title <title>", "Set the thread title")
    .option("--parent-thread <id>", "Set the parent thread id")
    .option("--clear-parent-thread", "Clear the parent thread id")
    .option("--section <id>", "Move the thread into a section")
    .option("--clear-section", "Remove the thread from its section")
    .option(
      "--model <model>",
      "Set the sticky model applied on the thread's next turn",
    )
    .option(
      "--reasoning-level <level>",
      "Set the sticky reasoning level applied on the thread's next turn: low, medium, high, xhigh, max (provider-dependent)",
    )
    .option("--visibility <visibility>", "Thread visibility: visible or hidden")
    .option("--parent-notifications <value>", PARENT_NOTIFICATIONS_HELP)
    .action(
      action(
        async (id: string | undefined, opts: ThreadUpdateCommandOptions) => {
          if (opts.parentThread && opts.clearParentThread) {
            throw new Error(
              "Cannot combine --parent-thread with --clear-parent-thread.",
            );
          }
          if (opts.section && opts.clearSection) {
            throw new Error("Cannot combine --section with --clear-section.");
          }
          const reasoningLevel = parseReasoningLevel(opts.reasoningLevel);
          const visibility =
            opts.visibility === undefined
              ? undefined
              : threadVisibilitySchema.parse(opts.visibility);
          const parentNotifications = parseParentNotifications(
            opts.parentNotifications,
          );
          if (
            !opts.parentThread &&
            !opts.clearParentThread &&
            !opts.section &&
            !opts.clearSection &&
            !opts.title &&
            !opts.model &&
            !reasoningLevel &&
            !visibility &&
            !parentNotifications
          ) {
            throw new Error(
              "No changes requested. Provide --title, --parent-thread, --clear-parent-thread, --section, --clear-section, --model, --reasoning-level, --visibility, or --parent-notifications.",
            );
          }

          const threadId = requireThreadIdOrSelf(id, opts);
          const parentThreadId = resolveExplicitIdFlag({
            flagName: "--parent-thread",
            value: opts.parentThread,
          });
          const body: ThreadUpdateBody = {};
          if (opts.title) {
            body.title = opts.title;
          }
          if (parentThreadId) {
            body.parentThreadId = parentThreadId;
          } else if (opts.clearParentThread) {
            body.parentThreadId = null;
          }
          if (opts.section) {
            body.sectionId = resolveExplicitIdFlag({
              flagName: "--section",
              value: opts.section,
            });
          } else if (opts.clearSection) {
            body.sectionId = null;
          }
          if (opts.model) {
            body.model = opts.model;
          }
          if (reasoningLevel) {
            body.reasoningLevel = reasoningLevel;
          }
          if (visibility) {
            body.visibility = visibility;
          }
          if (parentNotifications) {
            body.parentNotifications = parentNotifications;
          }

          const sdk = createCliPultSdk(getUrl());
          const thread = await sdk.threads.update({ threadId, ...body });
          if (outputJson(opts, thread)) return;
          console.log(`Thread ${thread.id} updated`);
          if (opts.title) {
            console.log(`Title: ${thread.title ?? "<untitled>"}`);
          }
          if (opts.parentThread || opts.clearParentThread) {
            console.log(
              thread.parentThreadId
                ? `Parent: ${thread.parentThreadId}`
                : "No parent thread",
            );
          }
          if (opts.section || opts.clearSection) {
            console.log(
              thread.sectionId ? `Section: ${thread.sectionId}` : "No section",
            );
          }
          if (opts.model) {
            console.log(`Model: ${opts.model}`);
          }
          if (reasoningLevel) {
            console.log(`Reasoning level: ${reasoningLevel}`);
          }
          if (visibility) {
            console.log(`Visibility: ${visibility}`);
          }
          if (parentNotifications) {
            console.log(`Parent notifications: ${parentNotifications}`);
          }
        },
      ),
    );

  parent
    .command("archive [ids...]")
    .description(
      "Archive one or more threads; with several ids each is archived in turn",
    )
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (ids: string[], opts: ThreadArchiveCommandOptions) => {
        const threadIds =
          ids.length === 0
            ? [requireThreadIdOrSelf(undefined, opts)]
            : ids.map((id) => requireThreadIdOrSelf(id, opts));
        const sdk = createCliPultSdk(getUrl());
        const results: ThreadArchiveResult[] = [];
        for (const threadId of threadIds) {
          results.push(await archiveOneThread(sdk, threadId));
        }
        const [single] = results;
        if (results.length === 1 && single !== undefined) {
          if (outputJson(opts, { ok: true, ...single })) return;
          console.log(describeArchiveResult(single));
          return;
        }
        if (outputJson(opts, { ok: true, threads: results })) return;
        for (const result of results) {
          console.log(describeArchiveResult(result));
        }
      }),
    );

  parent
    .command("unarchive [id]")
    .description("Unarchive a thread")
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (id: string | undefined, opts: ThreadUnarchiveCommandOptions) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const sdk = createCliPultSdk(getUrl());
          await sdk.threads.unarchive({ threadId });
          if (outputJson(opts, { ok: true, threadId })) return;
          console.log(`Thread ${threadId} unarchived`);
        },
      ),
    );

  parent
    .command("restore-environment [id]")
    .description(
      "Restore the workspace of a thread whose environment was destroyed, when its environment provider supports restoring",
    )
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          id: string | undefined,
          opts: ThreadRestoreEnvironmentCommandOptions,
        ) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const sdk = createCliPultSdk(getUrl());
          let thread;
          try {
            thread = await sdk.threads.restoreEnvironment({ threadId });
          } catch (err: unknown) {
            throw prependErrorContext(
              `Failed to restore the workspace for thread ${threadId}`,
              err,
            );
          }
          if (outputJson(opts, thread)) return;
          console.log(
            `Thread ${threadId} is restoring its workspace (status: ${thread.status})`,
          );
        },
      ),
    );

  for (const { name, description, done } of [
    { name: "pin", description: "Pin a thread", done: "pinned" },
    { name: "unpin", description: "Unpin a thread", done: "unpinned" },
  ] as const) {
    parent
      .command(`${name} [id]`)
      .description(description)
      .option("--self", "Target the current thread (from PULT_THREAD_ID)")
      .option("--json", "Print machine-readable JSON output")
      .action(
        action(
          async (id: string | undefined, opts: ThreadPinCommandOptions) => {
            const threadId = requireThreadIdOrSelf(id, opts);
            const sdk = createCliPultSdk(getUrl());
            const thread = await sdk.threads[name]({ threadId });
            if (outputJson(opts, thread)) return;
            console.log(`Thread ${thread.id} ${done}`);
          },
        ),
      );
  }

  parent
    .command("snooze [id]")
    .description(
      "Hide a thread from the sidebar until a time; it then returns to the top as unread",
    )
    .requiredOption(
      "--until <time>",
      "Wake at an ISO 8601 timestamp (2026-08-25T09:00) or after a duration from now (30m, 2h, 1d)",
    )
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (id: string | undefined, opts: ThreadSnoozeCommandOptions) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const until = parseFutureTime("--until", opts.until);
          const sdk = createCliPultSdk(getUrl());
          const thread = await sdk.threads.snooze({ threadId, until });
          if (outputJson(opts, thread)) return;
          console.log(
            `Thread ${thread.id} snoozed until ${new Date(until).toLocaleString()}`,
          );
        },
      ),
    );

  parent
    .command("unsnooze [id]")
    .description("Bring a snoozed thread back to the sidebar now")
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (id: string | undefined, opts: ThreadPinCommandOptions) => {
        const threadId = requireThreadIdOrSelf(id, opts);
        const sdk = createCliPultSdk(getUrl());
        const thread = await sdk.threads.unsnooze({ threadId });
        if (outputJson(opts, thread)) return;
        console.log(`Thread ${thread.id} unsnoozed`);
      }),
    );

  parent
    .command("regenerate-title [id]")
    .description(
      "Replace a thread's title with one generated from its task and latest messages",
    )
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          id: string | undefined,
          opts: ThreadRegenerateTitleCommandOptions,
        ) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const sdk = createCliPultSdk(getUrl());
          let thread;
          try {
            thread = await sdk.threads.experimental_regenerateTitle({
              threadId,
            });
          } catch (err: unknown) {
            throw prependErrorContext(
              `Failed to regenerate the title of thread ${threadId}`,
              err,
            );
          }
          if (outputJson(opts, thread)) return;
          console.log(`Thread ${thread.id} titled "${thread.title}"`);
        },
      ),
    );

  parent
    .command("delete <id>")
    .description("Delete a thread permanently")
    .option("--yes", "Skip the confirmation prompt")
    .option(
      "--confirm-child-threads",
      "Confirm deleting a thread with child threads",
    )
    .option(
      "--with-undo",
      `Allow ${THREAD_UNDO_DURATION_MS / 1000} seconds to undo deletion`,
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (id: string, opts: ThreadDeleteCommandOptions) => {
        const sdk = createCliPultSdk(getUrl());
        try {
          const thread = await sdk.threads.get({ threadId: id });

          if (!opts.yes) {
            const confirmed = await confirmDestructiveAction(
              `Delete thread "${thread.title ?? thread.titleFallback ?? thread.id}" ${opts.withUndo ? `with a ${THREAD_UNDO_DURATION_MS / 1000}-second undo window?` : "permanently? This cannot be undone."}`,
            );
            if (!confirmed) {
              console.log(`Thread ${id} deletion cancelled`);
              return;
            }
          }

          const input = {
            threadId: id,
            childThreadsConfirmed: opts.confirmChildThreads === true,
          };
          if (opts.withUndo) {
            const scheduled = await sdk.threads.scheduleDeletion(input);
            if (outputJson(opts, { threadId: id, ...scheduled })) return;
            console.log(
              `Deletion scheduled. To undo, run pult thread undo-delete ${id} ${scheduled.requestId}`,
            );
            return;
          }
          await sdk.threads.delete(input);
        } catch (err: unknown) {
          throw prependErrorContext(`Failed to delete thread ${id}`, err);
        }
        if (outputJson(opts, { ok: true, threadId: id })) return;
        console.log(`Thread ${id} deleted`);
      }),
    );

  parent
    .command("undo-delete <id> [request-id]")
    .description("Cancel a scheduled thread deletion")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          threadId: string,
          requestId: string | undefined,
          opts: { json?: boolean },
        ) => {
          const threads = createCliPultSdk(getUrl()).threads;
          const receipt =
            requestId ??
            (await threads.pendingDeletion({ threadId }))?.requestId;
          if (!receipt)
            throw new Error(`No pending deletion for thread ${threadId}`);
          const result = await threads.cancelDeletion({
            threadId,
            requestId: receipt,
          });
          if (outputJson(opts, result)) return;
          console.log(`Cancelled deletion of thread ${threadId}`);
        },
      ),
    );

  parent
    .command("edit-message [id]")
    .description("Replace an accepted user message and rerun from that point")
    .option("--message <text>", "Replacement message text")
    .option(
      "--message-file <path>",
      `Read the replacement message from a file; ${TEXT_FILE_HELP_SUFFIX}`,
    )
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option(
      "--expected-request-sequence <sequence>",
      "Edit the message at this event sequence (default: the latest editable message)",
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          id: string | undefined,
          opts: ThreadEditMessageCommandOptions,
        ) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const message = await requireTextInput({
            file: opts.messageFile,
            fileLabel: "--message-file",
            inline: opts.message,
            inlineLabel: "--message <text>",
          });
          const sdk = createCliPultSdk(getUrl());
          const expectedRequestSequence =
            opts.expectedRequestSequence === undefined
              ? undefined
              : Number(opts.expectedRequestSequence);
          if (
            expectedRequestSequence !== undefined &&
            (!Number.isInteger(expectedRequestSequence) ||
              expectedRequestSequence < 0)
          ) {
            throw new Error(
              "--expected-request-sequence must be a non-negative integer.",
            );
          }
          const senderThreadId = resolveSenderThreadId(threadId);
          const result = await sdk.threads.editMessage({
            threadId,
            operationId: randomUUID(),
            ...(expectedRequestSequence !== undefined
              ? { expectedRequestSequence }
              : {}),
            input: buildPromptInputs({ message }),
            ...(senderThreadId !== undefined ? { senderThreadId } : {}),
          });
          if (outputJson(opts, { threadId, ...result })) {
            return;
          }
          console.log(
            `Thread ${threadId} message replaced; workspace changes were kept`,
          );
        },
      ),
    );

  parent
    .command("restore-files [id]")
    .description(
      "Restore the files that a turn and every later turn of the thread changed",
    )
    .requiredOption(
      "--to <sequence>",
      "Restore the files to the state before the turn of this event sequence",
    )
    .option("--preview", "List the files without changing them")
    .option("--undo", "Undo the last restore to this turn")
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          id: string | undefined,
          opts: ThreadRestoreFilesCommandOptions,
        ) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const toSequence = Number(opts.to);
          if (!/^\d+$/u.test(opts.to) || !Number.isSafeInteger(toSequence)) {
            throw new Error("--to must be a non-negative integer.");
          }
          if (opts.preview && opts.undo) {
            throw new Error("Use either --preview or --undo.");
          }
          const mode = opts.preview ? "preview" : opts.undo ? "undo" : "apply";
          const result = await createCliPultSdk(
            getUrl(),
          ).threads.experimental_restoreFiles({ threadId, toSequence, mode });
          if (outputJson(opts, { threadId, ...result })) return;
          for (const line of formatRestoredFiles(mode, result)) {
            console.log(line);
          }
          if (result.canUndo && mode === "apply") {
            console.log(
              `Undo: pult thread restore-files ${threadId} --to ${toSequence} --undo`,
            );
          }
        },
      ),
    );

  parent
    .command("tell <id> [message]")
    .aliases(["message", "send"])
    .description("Send a follow-up message to a thread")
    .option(
      "--message-file <path>",
      `Read the message from a file instead of [message]; ${TEXT_FILE_HELP_SUFFIX}`,
    )
    .option("--json", "Print machine-readable JSON output")
    .option("--model <model>", "Model ID for this message")
    .option("--service-tier <tier>", SERVICE_TIER_HELP)
    .option(
      "--reasoning-level <level>",
      "Reasoning level id the model lists: low, medium, high, xhigh, max, or a provider-specific id",
    )
    .option("--permission-mode <mode>", PERMISSION_MODE_HELP)
    .option(
      "--mode <mode>",
      "Message mode: steer (default), queue, interrupt (stop the running turn and send this as the next one), or auto (steer a live turn, else start one)",
    )
    .option("--send-at <when>", SEND_AT_HELP)
    .option(
      "--compact-first",
      "Compact the idle thread's context first, then send this message when compaction finishes",
    )
    .option("--plan", PLAN_HELP)
    .option(
      "--file <path>",
      "Upload an absolute path or file: URL from this CLI machine or pass an uploaded attachment path (repeatable)",
      collectOption,
      [],
    )
    .option(
      "--image <path>",
      "Upload an absolute path or file: URL from this CLI machine or pass an uploaded attachment path (repeatable)",
      collectOption,
      [],
    )
    .action(
      action(
        async (
          id: string,
          inlineMessage: string | undefined,
          opts: ThreadTellCommandOptions,
        ) => {
          const message = await requireTextInput({
            file: opts.messageFile,
            fileLabel: "--message-file",
            inline: inlineMessage,
            inlineLabel: "<message>",
          });
          const response = await postThreadMessage({
            getUrl,
            threadId: id,
            message,
            mode: resolveThreadMessageMode(opts.mode),
            model: opts.model,
            permissionMode: parsePermissionMode(opts.permissionMode),
            reasoningLevel: parseReasoningLevel(opts.reasoningLevel),
            serviceTier: parseServiceTier(opts.serviceTier),
            senderThreadId: resolveSenderThreadId(id),
            plan: opts.plan,
            files: opts.file,
            images: opts.image,
            ...(opts.sendAt === undefined
              ? {}
              : { sendAt: parseSendAt(opts.sendAt) }),
            compactFirst: opts.compactFirst === true,
          });
          if (outputJson(opts, { threadId: id, ...response })) return;
          console.log(
            opts.compactFirst === true
              ? `Thread ${id} compacting; the message sends when compaction finishes`
              : describeThreadTellOutcome(id, response),
          );
        },
      ),
    );

  parent
    .command("retry [id]")
    .description("Retry the failed turn on a thread")
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option(
      "--turn <requestId>",
      "Retry this turn request id specifically; fails when it is not the thread's failed turn",
    )
    .option("--send-at <when>", SEND_AT_HELP)
    .option(
      "--reason <text>",
      "Why it is being retried, shown on the queued row",
    )
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (id: string | undefined, opts: ThreadRetryCommandOptions) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const sdk = createCliPultSdk(getUrl());
          const response = await sdk.threads.retry({
            threadId,
            ...(opts.turn === undefined ? {} : { turnRequestId: opts.turn }),
            ...(opts.sendAt === undefined
              ? {}
              : { sendAt: parseSendAt(opts.sendAt) }),
            ...(opts.reason === undefined ? {} : { reason: opts.reason }),
          });
          if (outputJson(opts, { threadId, ...response })) return;
          console.log(describeThreadRetryOutcome(threadId, response));
        },
      ),
    );

  parent
    .command("stop [id]")
    .description("Stop work and release the loaded agent runtime")
    .option("--self", "Target the current thread (from PULT_THREAD_ID)")
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(async (id: string | undefined, opts: ThreadActionOptions) => {
        const threadId = requireThreadIdOrSelf(id, opts);
        const result = await createCliPultSdk(getUrl()).threads.stop({
          threadId,
        });
        reportOperation(
          opts,
          { ...result, threadId },
          {
            complete: `Thread ${threadId} stopped`,
            inProgress: `Thread ${threadId} is still stopping; check it with pult thread show ${threadId}`,
          },
        );
      }),
    );

  for (const { name, description, method, done } of [
    {
      name: "compact",
      description: "Request compaction of an idle or errored thread's context",
      method: "compact",
      done: "compacted its context",
    },
    {
      name: "clear",
      description: "Clear model context for an idle or failed thread",
      method: "clearContext",
      done: "context cleared",
    },
    {
      name: "cancel-plan",
      description: "Ask the provider to exit the active Plan mode",
      method: "cancelPlan",
      done: "exited Plan mode",
    },
    {
      name: "clear-goal",
      description: "Ask the provider to clear the thread's Goal",
      method: "clearGoal",
      done: "cleared its Goal",
    },
  ] as const) {
    parent
      .command(`${name} [id]`)
      .description(description)
      .option("--self", "Target the current thread (from PULT_THREAD_ID)")
      .option("--json", "Print machine-readable JSON output")
      .action(
        action(async (id: string | undefined, opts: ThreadActionOptions) => {
          const threadId = requireThreadIdOrSelf(id, opts);
          const sdk = createCliPultSdk(getUrl());
          const result = await sdk.threads[method]({ threadId });
          reportOperation(
            opts,
            { ...result, threadId },
            {
              complete: `Thread ${threadId} ${done}`,
              inProgress:
                method === "compact"
                  ? `Thread ${threadId} context compaction requested`
                  : `Thread ${threadId} ${done}; the provider is still finishing`,
            },
          );
        }),
      );
  }
}

async function postThreadMessage(
  args: PostThreadMessageArgs,
): Promise<PostThreadMessageResult> {
  const sdk = createCliPultSdk(args.getUrl());
  const input = await uploadClientAttachmentInputs({
    input: buildPromptInputs({
      message: args.message,
      plan: args.plan,
      files: args.files,
      images: args.images,
    }),
    resolveProjectId: async () =>
      (await sdk.threads.get({ threadId: args.threadId })).projectId,
    sdk,
  });
  let response: ThreadSendResult;
  try {
    response = await sdk.threads.send({
      threadId: args.threadId,
      input,
      mode: sendModeForThreadTell(args.mode),
      ...(args.model ? { model: args.model } : {}),
      ...(args.permissionMode ? { permissionMode: args.permissionMode } : {}),
      ...(args.reasoningLevel ? { reasoningLevel: args.reasoningLevel } : {}),
      ...(args.serviceTier ? { serviceTier: args.serviceTier } : {}),
      ...(args.senderThreadId ? { senderThreadId: args.senderThreadId } : {}),
      ...(args.sendAt === undefined ? {} : { sendAt: args.sendAt }),
      ...(args.compactFirst ? { compactFirst: true } : {}),
    });
  } catch (error: unknown) {
    throw await withRestoreEnvironmentHint(sdk, args.threadId, error);
  }
  return { ...response, mode: args.mode };
}

async function withRestoreEnvironmentHint(
  sdk: ReturnType<typeof createCliPultSdk>,
  threadId: string,
  error: unknown,
): Promise<unknown> {
  if (!(error instanceof PultHttpError)) return error;
  const parsed = threadEnvironmentUnavailableApiErrorSchema.safeParse(
    error.body,
  );
  if (!parsed.success || parsed.data.details.reason !== "destroyed") {
    return error;
  }
  const thread = await sdk.threads.get({ threadId }).catch(() => null);
  if (thread === null) return error;
  return new CliExitError(error.message, 1, {
    code: parsed.data.code,
    hint: thread.canRestoreEnvironment
      ? `Its workspace was removed. Restore it with \`pult thread restore-environment ${threadId}\`, then send again.`
      : "Its workspace was removed and its environment provider cannot restore it. Start a new thread to continue.",
  });
}

function describeThreadTellOutcome(
  threadId: string,
  response: PostThreadMessageResult,
): string {
  if (response.delivery === "queued") {
    // The server says WHY it is waiting, so the CLI does not have to guess
    // from the flags it happened to send. `pult thread queue list` shows the
    // same reason for the row afterwards.
    return `Thread ${threadId} message queued (${describeQueueWait(response.queuedMessage)}); it dispatches when that clears`;
  }
  if (response.mode === "steer") return `Thread ${threadId} steered`;
  if (response.mode === "interrupt") {
    return `Thread ${threadId} interrupted; the message is the next turn`;
  }
  return `Thread ${threadId} updated`;
}

function sendModeForThreadTell(
  mode: ThreadTellDeliveryMode,
): "steer-if-active" | "auto" | "queue-if-active" | "interrupt" {
  switch (mode) {
    case "steer":
      return "steer-if-active";
    case "auto":
      return "auto";
    case "queue":
      return "queue-if-active";
    case "interrupt":
      return "interrupt";
  }
}

/**
 * What the retry did. A retry is a dispatch like any other, so it either went
 * or is waiting — and when it is waiting the server says why, exactly as `tell`
 * reports a queued send.
 */
function describeThreadRetryOutcome(
  threadId: string,
  response: ThreadRetryResult,
): string {
  const turn = `turn ${response.turnRequestId} (attempt ${response.attempt})`;
  return response.delivery === "queued"
    ? `Thread ${threadId} retry of ${turn} queued (${describeQueueWait(response)}); it dispatches when that clears`
    : `Thread ${threadId} retrying ${turn}`;
}

/** One short phrase for a queued row's wait, shared by `tell` and `queue`. */
export function describeQueueWait(row: {
  sendAt: number | null;
  waitingOn: QueuedMessageWaitingOn | null;
}): string {
  const waitingOn = row.waitingOn ?? { kind: "thread-busy" as const };
  switch (waitingOn.kind) {
    case "time":
      return row.sendAt === null
        ? "scheduled"
        : `scheduled for ${new Date(row.sendAt).toLocaleString()}`;
    case "thread-busy":
      return "waiting for the current turn to finish";
    case "stopping":
      return "sending once the thread finishes stopping";
    case "turn-starting":
      return "waiting for the current turn to start";
    case "provisioning":
      return "waiting for the workspace";
    case "host-offline":
      return `waiting for ${waitingOn.hostName} to reconnect`;
    case "interaction":
      return "waiting for a pending interaction";
    case "app-update":
      return "sending after Pult restarts to update";
    case "plugin":
      return `${waitingOn.pluginId}: ${waitingOn.reason}`;
    case "superseded":
      return "not sent: a newer message was sent after it";
  }
}

function resolveSenderThreadId(targetThreadId: string): string | undefined {
  const senderThreadId = resolveContextThreadId();
  if (!senderThreadId || senderThreadId === targetThreadId) {
    return undefined;
  }
  return senderThreadId;
}

function resolveThreadMessageMode(
  value: string | undefined,
): ThreadTellDeliveryMode {
  if (value === undefined) return "steer";
  const normalized = value.trim().toLowerCase();
  if (normalized === "steer") return "steer";
  if (normalized === "steer-if-active") return "steer";
  if (normalized === "queue") return "queue";
  if (normalized === "queue-if-active") return "queue";
  if (normalized === "auto") return "auto";
  if (normalized === "interrupt") return "interrupt";
  throw new Error(
    `Invalid message mode '${value}'. Expected 'queue', 'steer', 'interrupt', or 'auto'.`,
  );
}
