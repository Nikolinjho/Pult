import type { PultPluginApi } from "@pult/plugin-sdk";
import { introduction } from "./introduction.js";

export default async function plugin(pult: PultPluginApi) {
  const settings = pult.settings.define({
    introduction: {
      type: "boolean",
      label: "Send Pult introduction",
      description:
        "Tell agents about the CLI, threads, and clickable links. Applies to new agent sessions.",
      default: true,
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
  pult.agents.contributeInstructions(() =>
    current.introduction ? introduction : null,
  );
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
