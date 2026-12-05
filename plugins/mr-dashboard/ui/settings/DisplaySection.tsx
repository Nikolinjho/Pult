import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import type {
  DisplaySettings,
  OpenComments,
  RefreshIntervalMinutes,
} from "../../contract";
import { errorText, useMrDashboardMutation, useSettingsView } from "../queries";
import {
  ChoiceDropdown,
  InlineError,
  SettingRow,
  SettingsCard,
} from "./settings-rows";
import { DISPLAY_SETTING_COPY } from "./copy";

const OPEN_COMMENT_OPTIONS: readonly { value: OpenComments; label: string }[] =
  [
    { value: "pult-diff", label: "In Pult diff" },
    { value: "source-site", label: "On the source site" },
  ];

const REFRESH_OPTIONS: readonly {
  value: `${RefreshIntervalMinutes}`;
  label: string;
}[] = [
  { value: "2", label: "2 minutes" },
  { value: "5", label: "5 minutes" },
  { value: "15", label: "15 minutes" },
];

function toRefresh(value: string): RefreshIntervalMinutes {
  return value === "5" ? 5 : value === "15" ? 15 : 2;
}

export function DisplaySection() {
  const view = useSettingsView();
  const setDisplay = useMrDashboardMutation("setDisplay");
  const [error, setError] = useState<string | null>(null);
  const display = view.data?.display;
  if (display === undefined)
    return view.error !== null ? (
      <InlineError message={errorText(view.error)} />
    ) : (
      <SettingsCard>
        <Skeleton className="h-10 w-full" />
      </SettingsCard>
    );

  function save(next: DisplaySettings) {
    setError(null);
    setDisplay
      .mutate(next)
      .catch((cause: unknown) => setError(errorText(cause)));
  }

  return (
    <div className="space-y-2">
      <SettingsCard>
        <SettingRow
          anchor={DISPLAY_SETTING_COPY.showOnThreadRows.label}
          label={DISPLAY_SETTING_COPY.showOnThreadRows.label}
          description={DISPLAY_SETTING_COPY.showOnThreadRows.description}
        >
          <Switch
            checked={display.showOnThreadRows}
            aria-label={DISPLAY_SETTING_COPY.showOnThreadRows.label}
            onCheckedChange={(checked) =>
              save({ ...display, showOnThreadRows: checked })
            }
          />
        </SettingRow>
        <SettingRow
          anchor={DISPLAY_SETTING_COPY.openComments.label}
          label={DISPLAY_SETTING_COPY.openComments.label}
          description={DISPLAY_SETTING_COPY.openComments.description}
        >
          <ChoiceDropdown
            label={DISPLAY_SETTING_COPY.openComments.label}
            value={display.openComments}
            options={OPEN_COMMENT_OPTIONS}
            onSelect={(openComments) => save({ ...display, openComments })}
          />
        </SettingRow>
        <SettingRow
          anchor={DISPLAY_SETTING_COPY.refreshInterval.label}
          label={DISPLAY_SETTING_COPY.refreshInterval.label}
          description={DISPLAY_SETTING_COPY.refreshInterval.description}
        >
          <ChoiceDropdown
            label={DISPLAY_SETTING_COPY.refreshInterval.label}
            value={`${display.refreshIntervalMinutes}`}
            options={REFRESH_OPTIONS}
            onSelect={(value) =>
              save({ ...display, refreshIntervalMinutes: toRefresh(value) })
            }
          />
        </SettingRow>
      </SettingsCard>
      <InlineError message={error} />
    </div>
  );
}
