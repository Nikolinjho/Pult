import { useTranslate } from "@/lib/i18n";
import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { Switch } from "@pult/shared-ui/switch";
import { useAtom } from "jotai";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { dimInactiveSplitsAtom } from "@/lib/split-layout/atoms";

const SPLIT_DIMMING_SETTING_LABEL = "Fade inactive splits";

export function SplitDimmingSetting() {
  const t = useTranslate();
  const [dimsInactiveSplits, setDimsInactiveSplits] = useAtom(
    dimInactiveSplitsAtom,
  );

  return (
    <SettingsWithControl
      label={SPLIT_DIMMING_SETTING_LABEL}
      description={settingDescriptions["Fade inactive splits"]}
    >
      <Switch
        checked={dimsInactiveSplits}
        onCheckedChange={setDimsInactiveSplits}
        aria-label={t(SPLIT_DIMMING_SETTING_LABEL)}
      />
    </SettingsWithControl>
  );
}
