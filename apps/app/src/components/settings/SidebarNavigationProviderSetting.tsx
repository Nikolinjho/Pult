import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { sidebarNavigationProviderAtom } from "@/components/sidebar/sidebarNavigationProvider";
import { usePluginSlotKind } from "@/lib/plugin-slots";
import { ReplacementProviderSetting } from "./ReplacementProviderSetting";

export function SidebarNavigationProviderSetting() {
  const experimentalSidebarNavigations = usePluginSlotKind(
    "experimentalSidebarNavigations",
  );
  return (
    <ReplacementProviderSetting
      label="Navigation"
      triggerAriaLabel="Sidebar navigation"
      description={settingDescriptions["Navigation"]}
      preferenceAtom={sidebarNavigationProviderAtom}
      slots={experimentalSidebarNavigations}
    />
  );
}
