import { Command } from "commander";
import type { PromptInput, Thread } from "@pult/domain";
import type { ThreadHandoffEnvironment } from "@pult/server-contract";
import { action } from "../../action.js";
import { createCliPultSdk } from "../../client.js";
import { outputJson } from "../../command-result.js";
import { resolveExplicitIdFlag } from "../../context-env.js";
import { resolveTextInput, TEXT_FILE_HELP_SUFFIX } from "../../text-input.js";
import {
  collectOption,
  parseReasoningLevel,
  prependErrorContext,
} from "../helpers.js";
import {
  buildPromptInputs,
  parsePermissionMode,
  parseServiceTier,
  PERMISSION_MODE_HELP,
  SERVICE_TIER_HELP,
  uploadClientAttachmentInputs,
} from "./helpers.js";

interface ThreadHandoffCommandOptions {
  baseBranch?: string;
  expectRevision?: string;
  file?: string[];
  image?: string[];
  json?: boolean;
  model?: string;
  newEnvironment?: string;
  permissionMode?: string;
  preview?: boolean;
  prompt?: string;
  promptFile?: string;
  provider?: string;
  reasoningLevel?: string;
  serviceTier?: string;
  title?: string;
}

export function parseHandoffEnvironment(
  opts: Pick<ThreadHandoffCommandOptions, "baseBranch" | "newEnvironment">,
): ThreadHandoffEnvironment {
  const kind = opts.newEnvironment?.trim();
  const baseBranch = opts.baseBranch?.trim();
  if (kind === undefined || kind.length === 0) {
    if (baseBranch !== undefined && baseBranch.length > 0) {
      throw new Error("--base-branch requires --new-environment worktree.");
    }
    return { type: "source" };
  }
  if (kind !== "worktree") {
    throw new Error(
      `Unknown environment kind '${kind}'. Supported for handoff: worktree.`,
    );
  }
  return baseBranch === undefined || baseBranch.length === 0
    ? { type: "new-worktree" }
    : { type: "new-worktree", baseBranch };
}

async function buildHandoffInput(
  opts: ThreadHandoffCommandOptions,
): Promise<PromptInput[]> {
  const files = opts.file ?? [];
  const images = opts.image ?? [];
  const prompt = await resolveTextInput({
    file: opts.promptFile,
    fileLabel: "--prompt-file",
    inline: opts.prompt,
    inlineLabel: "--prompt <prompt>",
  });
  if (prompt !== undefined) {
    return buildPromptInputs({ message: prompt, files, images });
  }
  return [
    ...files.map((path): PromptInput => ({ type: "localFile", path })),
    ...images.map((path): PromptInput => ({ type: "localImage", path })),
  ];
}

export function registerHandoffCommand(
  parent: Command,
  getUrl: () => string,
): void {
  parent
    .command("handoff <source-thread-id>")
    .description(
      "Continue a thread in another agent, starting from a handoff brief",
    )
    .option(
      "--provider <id>",
      "Provider ID (required unless you use --preview)",
    )
    .option("--preview", "Show the brief without a new thread or uploads")
    .option(
      "--expect-revision <revision>",
      "Stop if the brief differs from this preview revision",
    )
    .option(
      "--model <model>",
      "Model ID for the new thread. Omit to use the provider's default",
    )
    .option(
      "--reasoning-level <level>",
      "Reasoning level id the model lists: low, medium, high, xhigh, max, or a provider-specific id",
    )
    .option("--service-tier <tier>", SERVICE_TIER_HELP)
    .option("--permission-mode <mode>", PERMISSION_MODE_HELP)
    .option(
      "--new-environment <kind>",
      "Run in a fresh environment instead of the source's (worktree)",
    )
    .option(
      "--base-branch <branch>",
      "Base branch or ref for --new-environment worktree; omit for the project default",
    )
    .option("--title <title>", "Thread title")
    .option(
      "--prompt <prompt>",
      "Extra instructions sent after the handoff brief",
    )
    .option(
      "--prompt-file <path>",
      `Read the extra instructions from a file instead of --prompt; ${TEXT_FILE_HELP_SUFFIX}`,
    )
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
    .option("--json", "Print machine-readable JSON output")
    .action(
      action(
        async (
          sourceThreadIdValue: string,
          opts: ThreadHandoffCommandOptions,
        ) => {
          const sourceThreadId = resolveExplicitIdFlag({
            flagName: "source thread ID",
            value: sourceThreadIdValue,
          });
          if (!sourceThreadId) {
            throw new Error("Source thread ID is required.");
          }
          const environment = parseHandoffEnvironment(opts);
          if (opts.preview) {
            if (
              opts.expectRevision !== undefined ||
              opts.prompt !== undefined ||
              opts.promptFile !== undefined ||
              opts.file?.length ||
              opts.image?.length
            ) {
              throw new Error(
                "Use --expect-revision, prompts and attachments only when you create the thread.",
              );
            }
            const preview = await createCliPultSdk(
              getUrl(),
            ).threads.experimental_previewHandoff({
              sourceThreadId,
              environment,
            });
            if (outputJson(opts, preview)) return;
            const total = preview.includedMessages + preview.omittedMessages;
            console.log(
              `Messages: ${preview.includedMessages} of ${total} (${preview.omittedMessages} omitted)`,
            );
            console.log(`Revision: ${preview.revision}\n`);
            console.log(preview.text);
            return;
          }
          const providerId = opts.provider?.trim();
          if (!providerId) {
            throw new Error("--provider is required.");
          }
          const permissionMode = parsePermissionMode(opts.permissionMode);
          const reasoningLevel = parseReasoningLevel(opts.reasoningLevel);
          const serviceTier = parseServiceTier(opts.serviceTier);
          const requestedInput = await buildHandoffInput(opts);

          let thread: Thread;
          try {
            const sdk = createCliPultSdk(getUrl());
            const input =
              requestedInput.length === 0
                ? []
                : await uploadClientAttachmentInputs({
                    input: requestedInput,
                    resolveProjectId: async () =>
                      (await sdk.threads.get({ threadId: sourceThreadId }))
                        .projectId,
                    sdk,
                  });
            thread = await sdk.threads.experimental_handoff({
              sourceThreadId,
              providerId,
              origin: "cli",
              environment,
              input,
              ...(opts.expectRevision === undefined
                ? {}
                : { expectedPreviewRevision: opts.expectRevision }),
              ...(opts.model === undefined ? {} : { model: opts.model }),
              ...(reasoningLevel === undefined ? {} : { reasoningLevel }),
              ...(serviceTier === undefined ? {} : { serviceTier }),
              ...(permissionMode === undefined ? {} : { permissionMode }),
              ...(opts.title === undefined ? {} : { title: opts.title }),
            });
          } catch (error: unknown) {
            throw prependErrorContext(
              `Failed to hand off thread ${sourceThreadId}`,
              error,
            );
          }

          if (outputJson(opts, thread)) return;
          console.log(`Thread handed off: ${thread.id}`);
          console.log(`Source: ${sourceThreadId}`);
          console.log(`Provider: ${thread.providerId}`);
          console.log(`Status: ${thread.status}`);
          console.log(
            `Environment: ${environment.type === "source" ? "source environment" : "new worktree"}`,
          );
        },
      ),
    );
}
