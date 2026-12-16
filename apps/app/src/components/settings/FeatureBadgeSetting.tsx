import { useTranslate } from "@/lib/i18n";
import { useAtom } from "jotai";
import { Switch } from "@pult/shared-ui/switch";
import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { createSyncedPreferenceAtom } from "@/lib/ui-preferences/synced-preference-atom";

const FEATURE_BADGE_LABEL = "Badge for new features";

export const featureBadgeAtom =
  createSyncedPreferenceAtom("features.showBadge");

export function FeatureBadgeSetting() {
  const t = useTranslate();
  const [enabled, setEnabled] = useAtom(featureBadgeAtom);
  return (
    <SettingsWithControl
      label={FEATURE_BADGE_LABEL}
      description={settingDescriptions[FEATURE_BADGE_LABEL]}
    >
      <Switch
        checked={enabled}
        onCheckedChange={setEnabled}
        aria-label={t(FEATURE_BADGE_LABEL)}
      />
    </SettingsWithControl>
  );
}
