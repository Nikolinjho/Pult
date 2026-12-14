import { composerCustomization as automations } from "../../../../../plugins/automations/composer";
import { composerCustomization as pluginAuthoring } from "../../../../../plugins/pult-guide/composer";
import { setPluginSlotRegistrations } from "@/lib/plugin-slots";
import { makePluginRegistrationSet } from "./plugins";

export function registerComposerMenuPlugins() {
  setPluginSlotRegistrations(
    "pult-guide",
    makePluginRegistrationSet({
      composerCustomizations: [pluginAuthoring],
    }),
  );
  setPluginSlotRegistrations(
    "automations",
    makePluginRegistrationSet({
      composerCustomizations: [automations],
    }),
  );
}
