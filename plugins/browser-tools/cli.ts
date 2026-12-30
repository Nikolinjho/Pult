import {
  PluginCliError,
  cliCommand,
  defineCli,
  type PluginCliContext,
  type PluginCliRegistration,
  type PluginCliResult,
} from "@pult/plugin-sdk";
import type { z } from "zod";
import type { rpcContract } from "./contracts.js";

type Method = keyof typeof rpcContract;
export type BrowserToolsRequest = {
  [K in Method]: {
    method: K;
    input: z.input<(typeof rpcContract)[K]["input"]>;
  };
}[Method];

export interface AutoCheckRequest {
  action: "on" | "off" | "status";
  projectId: string;
  url?: string;
}

const projectOption = {
  type: "string",
  placeholder: "id",
  required: true,
  description: "Project id from pult project list",
} as const;
const addressOption = {
  type: "string",
  placeholder: "address",
  description:
    "Page that the agent opens; an empty value removes the saved address",
} as const;
const threadOption = {
  type: "string",
  placeholder: "id",
  description:
    "Thread owning the browser tabs; defaults to the invoking thread",
} as const;
const commonOptions = {
  thread: threadOption,
  json: { type: "boolean", description: "Emit JSON" },
} as const;
const snapshotPositional = {
  name: "snapshot-id",
  description: "Current snapshot id",
  required: true,
} as const;
const refPositional = {
  name: "ref",
  description: "Element reference from the current snapshot",
  required: true,
} as const;

function threadId(
  option: string | undefined,
  context: PluginCliContext,
): string {
  const id = option ?? context.threadId;
  if (!id)
    throw new PluginCliError("Run from a Pult thread or pass --thread <id>", {
      code: "thread_required",
    });
  if (context.threadId !== undefined && context.threadId !== id)
    throw new PluginCliError(
      "A thread cannot access another thread's browser tabs",
      { code: "cross_thread" },
    );
  return id;
}

export function createBrowserToolsCli(deps: {
  execute(
    request: BrowserToolsRequest,
    context: PluginCliContext,
  ): Promise<PluginCliResult>;
  autoCheck(request: AutoCheckRequest): Promise<PluginCliResult>;
}): PluginCliRegistration {
  return defineCli({
    name: "browser-tools",
    summary: "Read and control this thread's built-in Pult browser tabs",
    description:
      "List tabs, then copy the exact target into snapshot. Actions require the latest snapshot id and element ref. Sessions expire after ten minutes; release preserves user tabs. Every command emits bounded JSON.",
    commands: {
      tabs: cliCommand({
        summary: "List this thread's tabs on a native Pult host",
        options: {
          ...commonOptions,
          host: {
            type: "string",
            description: "Host id; defaults to the thread environment host",
          },
        },
        run(input, ctx) {
          return deps.execute(
            {
              method: "tabs",
              input: {
                threadId: threadId(input.options.thread, ctx),
                ...(input.options.host === undefined
                  ? {}
                  : { hostId: input.options.host }),
              },
            },
            ctx,
          );
        },
      }),
      snapshot: cliCommand({
        summary:
          "Capture the semantic page tree and frames of an exact tab target",
        options: {
          ...commonOptions,
          host: {
            type: "string",
            required: true,
            description: "Host id returned by tabs",
          },
          instance: {
            type: "string",
            required: true,
            description: "Native instance id returned by tabs",
          },
          generation: {
            type: "string",
            required: true,
            description: "Instance generation returned by tabs",
          },
          tab: {
            type: "string",
            required: true,
            description: "Tab id returned by tabs",
          },
          depth: {
            type: "integer",
            min: 1,
            max: 40,
            default: 12,
            description: "Maximum tree depth",
          },
        },
        run(input, ctx) {
          return deps.execute(
            {
              method: "snapshot",
              input: {
                threadId: threadId(input.options.thread, ctx),
                target: {
                  hostId: input.options.host,
                  instanceId: input.options.instance,
                  generation: input.options.generation,
                  tabId: input.options.tab,
                },
                depth: input.options.depth,
              },
            },
            ctx,
          );
        },
      }),
      frames: cliCommand({
        summary: "Read frames from the current snapshot",
        positionals: [snapshotPositional],
        options: commonOptions,
        run: (input, ctx) =>
          deps.execute(
            {
              method: "frames",
              input: {
                threadId: threadId(input.options.thread, ctx),
                snapshotId: input.positionals["snapshot-id"],
              },
            },
            ctx,
          ),
      }),
      inspect: cliCommand({
        summary: "Inspect an element reference from the current snapshot",
        positionals: [snapshotPositional, refPositional],
        options: commonOptions,
        run: (input, ctx) =>
          deps.execute(
            {
              method: "inspect",
              input: {
                threadId: threadId(input.options.thread, ctx),
                snapshotId: input.positionals["snapshot-id"],
                ref: input.positionals.ref,
              },
            },
            ctx,
          ),
      }),
      click: cliCommand({
        summary: "Click an element and return a fresh snapshot",
        positionals: [snapshotPositional, refPositional],
        options: commonOptions,
        run: (input, ctx) =>
          deps.execute(
            {
              method: "click",
              input: {
                threadId: threadId(input.options.thread, ctx),
                snapshotId: input.positionals["snapshot-id"],
                ref: input.positionals.ref,
              },
            },
            ctx,
          ),
      }),
      fill: cliCommand({
        summary: "Fill an editable element and return a fresh snapshot",
        positionals: [snapshotPositional, refPositional],
        options: {
          ...commonOptions,
          value: {
            type: "string",
            required: true,
            stdin: true,
            description: "Input value, or --value-stdin for stdin",
          },
        },
        run: (input, ctx) =>
          deps.execute(
            {
              method: "fill",
              input: {
                threadId: threadId(input.options.thread, ctx),
                snapshotId: input.positionals["snapshot-id"],
                ref: input.positionals.ref,
                value: input.options.value,
              },
            },
            ctx,
          ),
      }),
      errors: cliCommand({
        summary:
          "Read console errors, uncaught exceptions and failed requests of the page",
        positionals: [snapshotPositional],
        options: {
          ...commonOptions,
          reload: {
            type: "boolean",
            description:
              "Reload the page first to include errors from page load; returns a new snapshot id",
          },
        },
        run: (input, ctx) =>
          deps.execute(
            {
              method: "errors",
              input: {
                threadId: threadId(input.options.thread, ctx),
                snapshotId: input.positionals["snapshot-id"],
                reload: input.options.reload ?? false,
              },
            },
            ctx,
          ),
      }),
      "auto-check on": cliCommand({
        summary:
          "Ask agents to open and check the page after they change the interface",
        description:
          "Applies to threads created from now on. Start the application yourself: the check does not start it.",
        options: {
          project: projectOption,
          url: addressOption,
          json: commonOptions.json,
        },
        run: (input) =>
          deps.autoCheck({
            action: "on",
            projectId: input.options.project,
            ...(input.options.url === undefined
              ? {}
              : { url: input.options.url }),
          }),
      }),
      "auto-check off": cliCommand({
        summary: "Turn off the interface check and keep the saved address",
        options: { project: projectOption, json: commonOptions.json },
        run: (input) =>
          deps.autoCheck({ action: "off", projectId: input.options.project }),
      }),
      "auto-check status": cliCommand({
        summary: "Show the interface check and page address of a project",
        options: { project: projectOption, json: commonOptions.json },
        run: (input) =>
          deps.autoCheck({
            action: "status",
            projectId: input.options.project,
          }),
      }),
      release: cliCommand({
        summary: "Release browser control while preserving the tab",
        positionals: [snapshotPositional],
        options: commonOptions,
        run: (input, ctx) =>
          deps.execute(
            {
              method: "release",
              input: {
                threadId: threadId(input.options.thread, ctx),
                snapshotId: input.positionals["snapshot-id"],
              },
            },
            ctx,
          ),
      }),
    },
  });
}
