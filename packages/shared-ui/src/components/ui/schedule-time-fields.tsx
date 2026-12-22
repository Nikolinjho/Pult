import { useId } from "react";

import {
  CUSTOM_SCHEDULE_OPTION_ID,
  MAX_SCHEDULE_AHEAD_MS,
  formatDateInputValue,
  formatScheduleTime,
  formatScheduleTimeZone,
  isScheduleOptionId,
  listSchedulePresets,
  resolveScheduleOption,
  type CustomScheduleFields,
  type ScheduleOptionId,
} from "../../lib/schedule-time";
import { Input } from "./input.js";
import { Label } from "./label.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select.js";

interface ScheduleTimeFieldsProps {
  optionId: ScheduleOptionId;
  custom: CustomScheduleFields;
  now: number;
  disabled: boolean;
  error: string | null;
  translate?: (text: string) => string;
  confirmation?: { at: number; label: string };
  onOptionChange: (optionId: ScheduleOptionId) => void;
  onCustomChange: (custom: CustomScheduleFields) => void;
}

function originalText(text: string) {
  return text;
}

export function ScheduleTimeFields({
  optionId,
  custom,
  now,
  disabled,
  error,
  translate: t = originalText,
  confirmation,
  onOptionChange,
  onCustomChange,
}: ScheduleTimeFieldsProps) {
  const whenId = useId();
  const customDateId = useId();
  const customTimeId = useId();
  const presets = listSchedulePresets(now);
  const preview = resolveScheduleOption(optionId, custom, now);
  const visibleError = error ?? (preview.ok ? null : t(preview.message));

  return (
    <>
      <div className="flex flex-col gap-2">
        <Label htmlFor={whenId}>{t("When")}</Label>
        <Select
          disabled={disabled}
          onValueChange={(value) => {
            if (isScheduleOptionId(value)) onOptionChange(value);
          }}
          value={optionId}
        >
          <SelectTrigger aria-label={t("When to send")} id={whenId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {presets.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {t(preset.label)}
              </SelectItem>
            ))}
            <SelectItem value={CUSTOM_SCHEDULE_OPTION_ID}>
              {t("Custom date and time")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {optionId === CUSTOM_SCHEDULE_OPTION_ID ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor={customDateId}>{t("Date")}</Label>
            <Input
              disabled={disabled}
              id={customDateId}
              max={formatDateInputValue(now + MAX_SCHEDULE_AHEAD_MS)}
              min={formatDateInputValue(now)}
              onChange={(event) =>
                onCustomChange({ ...custom, date: event.target.value })
              }
              type="date"
              value={custom.date}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={customTimeId}>{t("Time")}</Label>
            <Input
              disabled={disabled}
              id={customTimeId}
              onChange={(event) =>
                onCustomChange({ ...custom, time: event.target.value })
              }
              type="time"
              value={custom.time}
            />
          </div>
        </div>
      ) : null}

      {preview.ok ? (
        <div aria-live="polite" className="rounded-md bg-muted/50 px-3 py-2">
          <p className="font-medium">
            {confirmation?.label ??
              `Sends ${formatScheduleTime(preview.at, now)}`}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatScheduleTimeZone(
              confirmation?.at ?? preview.at,
              t("Local time"),
            )}
          </p>
        </div>
      ) : null}

      {visibleError === null ? null : (
        <p className="text-destructive-text" role="alert">
          {visibleError}
        </p>
      )}
    </>
  );
}
