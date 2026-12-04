import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { threadListProviderAtom } from "@/components/sidebar/threadListProvider";
import { usePluginSlotKind } from "@/lib/plugin-slots";
import { ReplacementProviderSetting } from "./ReplacementProviderSetting";

export function SidebarThreadListSetting() {
  const threadLists = usePluginSlotKind("threadLists");
  return (
    <ReplacementProviderSetting
      label="Sidebar thread list"
      triggerAriaLabel="Sidebar thread list"
      description={settingDescriptions["Sidebar thread list"]}
      preferenceAtom={threadListProviderAtom}
      slots={threadLists}
    />
  );
}
