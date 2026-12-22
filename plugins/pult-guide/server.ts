import type { PultPluginApi } from "@pult/plugin-sdk";
import { introduction, sharedChildEnvironment } from "./introduction.js";

export default async function plugin(pult: PultPluginApi) {
  const settings = pult.settings.define({
    introduction: {
      type: "boolean",
      label: "Send Pult introduction",
      description:
        "Tell agents about the CLI, threads, and clickable links. Applies to new agent sessions.",
      default: true,
    },
    sharedChildEnvironment: {
      type: "boolean",
      label: "Keep child thread changes in the parent's diff",
      description:
        "Tell agents to run delegated code work in the parent thread's environment, so its Diff tab shows every change. Applies to new agent sessions.",
      default: false,
    },
    skills: {
      type: "boolean",
      label: "Enable bundled skills",
      description: "Make the selected Pult guide skills available to agents.",
      default: true,
    },
    pultCli: {
      type: "boolean",
      label: "CLI skill",
      description: "Inspect and manage Pult through the CLI.",
      default: true,
    },
    pluginAuthoring: {
      type: "boolean",
      label: "Plugin authoring skill",
      description: "Create and change Pult plugins and SDK extensions.",
      default: true,
    },
    skillCreator: {
      type: "boolean",
      label: "Skill creator skill",
      description: "Create and improve agent skills.",
      default: true,
    },
  });
  let current = await settings.get();
  settings.onChange((next) => {
    current = next;
  });
  pult.agents.contributeInstructions(() => {
    const sections = [
      ...(current.introduction ? [introduction] : []),
      ...(current.sharedChildEnvironment ? [sharedChildEnvironment] : []),
    ];
    return sections.length > 0 ? sections.join("\n\n") : null;
  });
  pult.agents.configure(() => ({
    tools: [],
    skills: current.skills
      ? [
          ...(current.pultCli ? ["pult-cli"] : []),
          ...(current.pluginAuthoring ? ["pult-plugin-authoring"] : []),
          ...(current.skillCreator ? ["skill-creator"] : []),
        ]
      : [],
  }));
}
