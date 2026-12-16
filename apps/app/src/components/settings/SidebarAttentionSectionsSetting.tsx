import { useTranslate } from "@/lib/i18n";
import { useAtom } from "jotai";
import { Switch } from "@pult/shared-ui/switch";
import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { createSyncedPreferenceAtom } from "@/lib/ui-preferences/synced-preference-atom";

const SIDEBAR_ATTENTION_SECTIONS_LABEL = "Show Needs you and Working sections";

export const sidebarAttentionSectionsAtom = createSyncedPreferenceAtom(
  "sidebar.attentionSections",
);

export function SidebarAttentionSectionsSetting() {
  const t = useTranslate();
  const [enabled, setEnabled] = useAtom(sidebarAttentionSectionsAtom);
  return (
    <SettingsWithControl
      label={SIDEBAR_ATTENTION_SECTIONS_LABEL}
      description={settingDescriptions[SIDEBAR_ATTENTION_SECTIONS_LABEL]}
    >
      <Switch
        checked={enabled}
        onCheckedChange={setEnabled}
        aria-label={t(SIDEBAR_ATTENTION_SECTIONS_LABEL)}
      />
    </SettingsWithControl>
  );
}
