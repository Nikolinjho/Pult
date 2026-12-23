import { registerUsageSource } from "./src/usage-source.js";
import type { PultPluginApi } from "@pult/plugin-sdk";
import { CLAUDE_NATIVE_ROOTS_DECLARATION } from "./src/native-roots.js";

const SANDBOX_INSTRUCTIONS = [
  "These rules apply to Bash commands that run in the sandbox on macOS.",
  "PyTorch 2.16.0 cannot read the CPU data there. Python aborts on `import torch` with `bad err=11 in Xbyak::Error`. The user then sees a macOS crash dialog.",
  "When you install PyTorch, use the requirement `torch<2.16`.",
  "If the project requires a later version, request to run each command that imports `torch` outside the sandbox. Do this before the first import.",
];

const DISABLED_SUBAGENTS_INSTRUCTIONS = [
  "Claude Code native subagents and Workflow are disabled. Use Pult child threads for authorized delegation, including implementers, reviewers, and orchestration requested by a skill.",
  "The user's request to delegate, or selection of a Subagent-Driven execution option, authorizes Pult child threads for that work. Do not ask for that permission again merely because Agent is unavailable. This setting alone does not authorize unsolicited delegation.",
  "Read `pult guide threads`, then use `pult thread spawn` with an explicit project, `--parent-thread` set to the current thread ID from `pult status`, and the intended `--environment` for the task. Pass the same environment to implementation and review threads that must inspect the same changes. Use `pult thread tell` to steer a child and `pult thread wait` to await its result.",
  "When a skill calls for Agent, Task, or Workflow delegation, carry out that delegation through Pult child threads. Do not fall back to native Workflow, claim delegation is unavailable because Agent is hidden, or silently execute delegated work inline.",
];

export default async function plugin(pult: PultPluginApi) {
  registerUsageSource(pult);
  const settings = pult.settings.define({
    memoryEnabled: {
      type: "boolean",
      label: "Claude Code memory",
      description:
        "Allow Claude Code to read and write its native auto-memory for Pult threads.",
      default: true,
    },
    subagentsDisabled: {
      type: "boolean",
      label: "Disable provider subagents",
      description:
        "Disable Claude Code's native subagents and Workflow tool; route authorized delegation through Pult child threads. Changes restart Claude before the next turn, preserving the conversation.",
      default: false,
    },
    workflowsDisabled: {
      type: "boolean",
      label: "Disable Workflow tool",
      description:
        "Disable Claude Code's native Workflow tool. Disabling provider subagents also disables Workflow.",
      default: false,
    },
    disable1MContext: {
      type: "boolean",
      label: "Disable 1M context",
      description:
        "Disable the 1M-token context window for Claude Code threads. Applies on the next turn.",
      default: false,
    },
    chromeEnabled: {
      type: "boolean",
      label: "Claude in Chrome",
      description:
        "Start Claude Code with the Claude in Chrome browser tools. Needs the Chrome extension and a claude.ai login on the host.",
      default: false,
    },
    artifactsEnabled: {
      type: "boolean",
      label: "Claude Artifacts",
      description:
        "Give Claude Code its Artifact tools to read, publish, and edit claude.ai artifacts. Claude may publish private pages to claude.ai without asking. Needs a claude.ai login on the host. Applies on the next turn.",
      default: false,
    },
    sandboxEnabled: {
      type: "boolean",
      label: "Claude Code sandbox",
      description:
        "Run Bash commands in Claude Code's sandbox in Accept Edits and Approve for me modes. Turn off to use Claude Code's own command approvals and sandbox settings instead.",
      default: true,
    },
    fullAccessApprovalsEnabled: {
      type: "boolean",
      label: "Approvals in Full Access",
      description:
        "Show Claude Code's own approval prompts in Full Access: permissions.ask rules, PreToolUse hooks that answer ask, and Claude Code's built-in safety checks. Off approves every request, so unattended threads never wait. Applies on the next turn.",
      default: false,
    },
    commandDescriptionsEnabled: {
      type: "boolean",
      label: "Command descriptions",
      description:
        "Title Bash command rows with Claude's short description of the command instead of the command itself. Approval prompts still show the command. Takes effect from each thread's next message; existing rows keep their titles.",
      default: false,
    },
  });

  let current = await settings.get();
  settings.onChange((next) => {
    current = next;
  });
  pult.agents.configure((context) => {
    const instructions =
      context.provider.id === "claude-code"
        ? [
            ...(current.sandboxEnabled !== false ? SANDBOX_INSTRUCTIONS : []),
            ...(current.subagentsDisabled === true
              ? DISABLED_SUBAGENTS_INSTRUCTIONS
              : []),
          ]
        : [];
    return {
      tools: [],
      skills: ["claude-code-provider"],
      instructions:
        instructions.length > 0 ? instructions.join("\n") : undefined,
    };
  });

  pult.providers.register({
    id: "claude-code",
    displayName: "Claude Code",
    icon: "./icons/claude-code.svg",
    strings: {
      signInHint: "Run `claude` on the machine to sign in.",
      expiredHint: "Your Claude session expired. Run `claude`, then reload.",
      installUrl: "https://claude.com/claude-code",
      brandPrefix: "Claude ",
      planModeCopy:
        "Claude Code will plan without normal full-access execution.",
      iconTint: { light: "#D97757", dark: "#D97757" },
    },
    ...CLAUDE_NATIVE_ROOTS_DECLARATION,
    maintenance: { health: true, usage: true, installation: true },
    capabilities: {
      supportsServiceTier: true,
      supportsNativeUserQuestion: true,
      fork: "checkpoint",
      supportsManualCompaction: true,
      supportsThreadArchive: false,
      supportsThreadRename: false,
      permissionModes: ["accept-edits", "auto", "full"],
      reasoningLevels: ["low", "medium", "high", "xhigh", "ultracode", "max"],
    },
    reasoningLevels: [
      { id: "low", label: "Low" },
      { id: "medium", label: "Medium" },
      { id: "high", label: "High" },
      { id: "xhigh", label: "Extra High" },
      {
        id: "ultracode",
        label: "Ultracode",
        description: "Extra-high effort plus standing workflow orchestration.",
      },
      { id: "max", label: "Max" },
    ],
    serviceTiers: [
      { id: "default", label: "Default" },
      {
        id: "fast",
        label: "Fast",
        description:
          "Faster responses on supported Opus models at a higher cost per token.",
      },
    ],
    composerActions: ["plan"],
    completedTurnDisplay: "flat",
    internal_DO_NOT_USE_guidedSignIn: true,
    env: {
      passthrough: ["PULT_CLAUDE_CODE_EXECUTABLE", "CLAUDE_CODE_OAUTH_TOKEN"],
    },
    models: { scope: "host" },
    deriveProviderOptions(context) {
      return {
        memoryEnabled: context.settings.memoryEnabled !== false,
        providerSubagentsEnabled: context.settings.subagentsDisabled !== true,
        workflowsEnabled:
          context.settings.subagentsDisabled !== true &&
          context.settings.workflowsDisabled !== true,
        chromeEnabled: context.settings.chromeEnabled === true,
        disable1MContext: context.settings.disable1MContext === true,
        artifactsEnabled: context.settings.artifactsEnabled === true,
        sandboxEnabled: context.settings.sandboxEnabled !== false,
        fullAccessApprovalsEnabled:
          context.settings.fullAccessApprovalsEnabled === true,
        commandDescriptionsEnabled:
          context.settings.commandDescriptionsEnabled === true,
        ...(context.promptMode === "plan"
          ? { claudeCodePermissionMode: "plan" }
          : {}),
      };
    },
  });
}
