import { useAtomValue } from "jotai";
import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { PluginPageSettingsSections } from "@/components/plugin/PluginSettingsSections";
import { threadListProviderAtom } from "@/components/sidebar/threadListProvider";
import { usePreferredReplacement } from "@/lib/plugin-replacement-preference";
import { usePluginSlotKind } from "@/lib/plugin-slots";
import { ReplacementProviderSetting } from "./ReplacementProviderSetting";

export function SidebarThreadListSetting() {
  const threadLists = usePluginSlotKind("threadLists");
  const preference = useAtomValue(threadListProviderAtom);
  const resolved = usePreferredReplacement(threadLists, preference);
  return (
    <>
      <ReplacementProviderSetting
        label="Sidebar thread list"
        triggerAriaLabel="Sidebar thread list"
        description={settingDescriptions["Sidebar thread list"]}
        preferenceAtom={threadListProviderAtom}
        slots={threadLists}
      />
      <PluginPageSettingsSections
        page="appearance"
        pluginId={
          resolved.kind === "plugin" ? resolved.registration.pluginId : null
        }
      />
    </>
  );
}
