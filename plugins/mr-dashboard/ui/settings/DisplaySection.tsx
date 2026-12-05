import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { isNonImeKey } from "@/lib/ime-keyboard";
import { cn } from "@/lib/utils";
import {
  COLLAPSE_OLDER_THAN_DAYS_MAX,
  type DisplaySettings,
  type OpenComments,
  type RefreshIntervalMinutes,
} from "../../contract";
import { formatStageList, parseStageList } from "../../merge-request-view";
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

function CommitInput({
  label,
  initial,
  placeholder,
  inputMode,
  className,
  onCommit,
}: {
  label: string;
  initial: string;
  placeholder?: string;
  inputMode?: "numeric";
  className: string;
  onCommit: (text: string) => string;
}) {
  const [text, setText] = useState(initial);
  return (
    <Input
      aria-label={label}
      value={text}
      placeholder={placeholder}
      inputMode={inputMode}
      className={cn("h-7 text-xs", className)}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => setText(onCommit(text))}
      onKeyDown={(event) => {
        if (isNonImeKey(event, "Enter")) {
          event.preventDefault();
          setText(onCommit(text));
        }
      }}
    />
  );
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
        <SettingRow
          anchor={DISPLAY_SETTING_COPY.hiddenStages.label}
          label={DISPLAY_SETTING_COPY.hiddenStages.label}
          description={DISPLAY_SETTING_COPY.hiddenStages.description}
        >
          <CommitInput
            key={formatStageList(display.hiddenStages)}
            label={DISPLAY_SETTING_COPY.hiddenStages.label}
            initial={formatStageList(display.hiddenStages)}
            placeholder="deploy, verify"
            className="w-44"
            onCommit={(text) => {
              const stages = parseStageList(text);
              if (
                formatStageList(stages) !==
                formatStageList(display.hiddenStages)
              )
                save({ ...display, hiddenStages: stages });
              return formatStageList(stages);
            }}
          />
        </SettingRow>
        <SettingRow
          anchor={DISPLAY_SETTING_COPY.collapseOlderThan.label}
          label={DISPLAY_SETTING_COPY.collapseOlderThan.label}
          description={DISPLAY_SETTING_COPY.collapseOlderThan.description}
        >
          <CommitInput
            key={display.collapseOlderThanDays}
            label={DISPLAY_SETTING_COPY.collapseOlderThan.label}
            initial={String(display.collapseOlderThanDays)}
            inputMode="numeric"
            className="w-16 text-right tabular-nums"
            onCommit={(text) => {
              const days = Number(text.trim());
              if (
                !Number.isInteger(days) ||
                days < 0 ||
                days > COLLAPSE_OLDER_THAN_DAYS_MAX
              ) {
                setError(
                  `Enter a whole number of days from 0 to ${COLLAPSE_OLDER_THAN_DAYS_MAX}.`,
                );
                return String(display.collapseOlderThanDays);
              }
              if (days !== display.collapseOlderThanDays)
                save({ ...display, collapseOlderThanDays: days });
              return String(days);
            }}
          />
          <span className="text-xs text-muted-foreground">days</span>
        </SettingRow>
        <SettingRow
          anchor={DISPLAY_SETTING_COPY.confirmStages.label}
          label={DISPLAY_SETTING_COPY.confirmStages.label}
          description={DISPLAY_SETTING_COPY.confirmStages.description}
        >
          <CommitInput
            key={formatStageList(display.confirmStages)}
            label={DISPLAY_SETTING_COPY.confirmStages.label}
            initial={formatStageList(display.confirmStages)}
            placeholder="deploy, production, release"
            className="w-56"
            onCommit={(text) => {
              const stages = parseStageList(text);
              if (
                formatStageList(stages) !==
                formatStageList(display.confirmStages)
              )
                save({ ...display, confirmStages: stages });
              return formatStageList(stages);
            }}
          />
        </SettingRow>
      </SettingsCard>
      <InlineError message={error} />
    </div>
  );
}
