import { registerCodexAiService } from "./src/ai-service.js";
import { registerDelegation } from "./src/delegation.js";
import { registerAsyncQuestions } from "./src/async-questions.js";
import { registerUsageSource } from "./src/usage-source.js";
import type { PultPluginApi } from "@pult/plugin-sdk";
import { codexExtensionKinds } from "./src/extension-kinds.js";
import { CODEX_NATIVE_ROOTS_DECLARATION } from "./src/native-roots.js";

export default async function plugin(pult: PultPluginApi) {
  registerUsageSource(pult);
  registerCodexAiService(pult);
  registerAsyncQuestions(pult);

  const settings = pult.settings.define({
    memoryEnabled: {
      type: "boolean",
      label: "Codex memory",
      description:
        "Allow Codex to recall existing memories and generate new memories from Pult threads.",
      default: true,
    },
    subagentsDisabled: {
      type: "boolean",
      label: "Disable provider subagents",
      description:
        "Use child threads in Pult for delegated tasks. Turn off to use native Codex subagents.",
      default: true,
    },
  });

  let current = await settings.get();
  settings.onChange((next) => {
    current = next;
  });
  registerDelegation(pult, () => current.subagentsDisabled);

  pult.providers.register({
    id: "codex",
    displayName: "Codex",
    icon: "./icons/codex.svg",
    strings: {
      signInHint: "Run `codex` on the machine to sign in.",
      expiredHint: "Your Codex session expired. Run `codex`, then reload.",
      installUrl: "https://developers.openai.com/codex/cli",
      brandPrefix: "GPT-",
    },
    models: { scope: "host" },
    ...CODEX_NATIVE_ROOTS_DECLARATION,
    maintenance: { health: true, usage: true, installation: true },
    capabilities: {
      supportsServiceTier: true,
      supportsNativeUserQuestion: false,
      fork: "checkpoint",
      supportsManualCompaction: true,
      supportsThreadArchive: true,
      supportsThreadRename: true,
      permissionModes: ["accept-edits", "auto", "full"],
      reasoningLevels: [
        "none",
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
        "ultra",
      ],
    },
    reasoningLevels: [
      { id: "none", label: "None" },
      { id: "low", label: "Low" },
      { id: "medium", label: "Medium" },
      { id: "high", label: "High" },
      { id: "xhigh", label: "Extra High" },
      { id: "max", label: "Max" },
      {
        id: "ultra",
        label: "Ultra",
        description: "Max effort plus automatic task delegation.",
      },
    ],
    serviceTiers: [
      { id: "default", label: "Default" },
      { id: "fast", label: "Fast" },
      {
        id: "ultrafast",
        label: "Ultrafast",
        experimental_icon: "provider-codex/ultrafast",
      },
    ],
    composerActions: ["plan", "goal"],
    internal_DO_NOT_USE_guidedSignIn: true,
    deriveProviderOptions(context) {
      return {
        memoryEnabled: context.settings.memoryEnabled !== false,
        providerSubagentsEnabled: context.settings.subagentsDisabled === false,
      };
    },
    extensionKinds: codexExtensionKinds,
  });
}
