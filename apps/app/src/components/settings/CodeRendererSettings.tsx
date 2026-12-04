import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { composerRendererProviderAtom } from "@/components/promptbox/composer-provider";
import {
  diffRendererProviderAtom,
  sourceCodeRendererProviderAtom,
} from "@/components/code/codeRendererProvider";
import { usePluginSlotKind } from "@/lib/plugin-slots";
import { ReplacementProviderSetting } from "./ReplacementProviderSetting";

export function CodeRendererSettings() {
  const sourceCodeRenderers = usePluginSlotKind("sourceCodeRenderers");
  const diffRenderers = usePluginSlotKind("diffRenderers");
  const composers = usePluginSlotKind("composers");
  return (
    <>
      <ReplacementProviderSetting
        label="Source code"
        triggerAriaLabel="Source code"
        description={settingDescriptions["Source code"]}
        builtInDescription="Syntax highlighting and gutters from the Pult code theme."
        preferenceAtom={sourceCodeRendererProviderAtom}
        slots={sourceCodeRenderers}
      />
      <ReplacementProviderSetting
        label="Diffs"
        triggerAriaLabel="Diffs"
        description={settingDescriptions["Diffs"]}
        builtInDescription="Unified and split diffs from the Pult code theme."
        preferenceAtom={diffRendererProviderAtom}
        slots={diffRenderers}
      />
      <ReplacementProviderSetting
        label="Composer"
        triggerAriaLabel="Composer"
        description={settingDescriptions["Composer"]}
        preferenceAtom={composerRendererProviderAtom}
        slots={composers}
      />
    </>
  );
}
