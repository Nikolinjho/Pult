import { useLanguage, useTranslate } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useAtom } from "jotai";
import {
  DEFAULT_SNOOZE_PRESETS,
  MAX_SNOOZE_PRESETS,
  MAX_SNOOZE_PRESET_MINUTES,
  SNOOZE_PRESET_DAYS,
  type SnoozePreset,
  type SnoozePresetDay,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { Input } from "@pult/shared-ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@pult/shared-ui/select";
import {
  resolveSnoozePreset,
  snoozePresetLabel,
} from "@pult/shared-ui/lib/snooze-time";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { snoozePresetsAtom } from "@/lib/thread-snooze/snooze-presets";

const SETTING_LABEL = "Snooze presets";
const AFTER = "after";

const DAY_LABELS = {
  today: "Today",
  tomorrow: "Tomorrow",
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
} satisfies Record<SnoozePresetDay, string>;

const UNITS = [
  { id: "minutes", label: "minutes", minutes: 1 },
  { id: "hours", label: "hours", minutes: 60 },
  { id: "days", label: "days", minutes: 60 * 24 },
] as const;
type UnitId = (typeof UNITS)[number]["id"];

const ADD_CANDIDATES: readonly SnoozePreset[] = [
  ...DEFAULT_SNOOZE_PRESETS,
  { kind: "after", minutes: 30 },
  { kind: "at", day: "saturday", time: "09:00" },
  { kind: "after", minutes: 60 * 24 },
];

const TRIGGER_CLASS = "h-7 border-border/60 bg-card px-2 text-xs";

function samePreset(left: SnoozePreset, right: SnoozePreset): boolean {
  if (left.kind === "after" && right.kind === "after") {
    return left.minutes === right.minutes;
  }
  if (left.kind === "at" && right.kind === "at") {
    return left.day === right.day && left.time === right.time;
  }
  return false;
}

function samePresetList(
  left: readonly SnoozePreset[],
  right: readonly SnoozePreset[],
): boolean {
  return (
    left.length === right.length &&
    left.every((preset, index) => {
      const other = right[index];
      return other !== undefined && samePreset(preset, other);
    })
  );
}

export function nextSnoozePresetToAdd(
  presets: readonly SnoozePreset[],
): SnoozePreset {
  return (
    ADD_CANDIDATES.find(
      (candidate) => !presets.some((preset) => samePreset(preset, candidate)),
    ) ?? { kind: "after", minutes: 60 }
  );
}

function unitFor(minutes: number): UnitId {
  if (minutes % (60 * 24) === 0) return "days";
  if (minutes % 60 === 0) return "hours";
  return "minutes";
}

function isSnoozePresetDay(value: string): value is SnoozePresetDay {
  return (SNOOZE_PRESET_DAYS as readonly string[]).includes(value);
}

function isUnitId(value: string): value is UnitId {
  return UNITS.some((unit) => unit.id === value);
}

function unitMinutes(unit: UnitId): number {
  return UNITS.find((candidate) => candidate.id === unit)?.minutes ?? 1;
}

function clampMinutes(minutes: number): number {
  return Math.min(Math.max(Math.round(minutes), 1), MAX_SNOOZE_PRESET_MINUTES);
}

function DurationFields({
  minutes,
  index,
  onChange,
}: {
  minutes: number;
  index: number;
  onChange: (minutes: number) => void;
}) {
  const t = useTranslate();
  const unit = unitFor(minutes);
  const amount = minutes / unitMinutes(unit);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = Number.parseInt(draft, 10);
    setDraft(null);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    onChange(clampMinutes(parsed * unitMinutes(unit)));
  };
  return (
    <>
      <Input
        aria-label={t("Option {index} amount").replace(
          "{index}",
          String(index + 1),
        )}
        className="h-7 w-16 px-2 text-xs tabular-nums"
        inputMode="numeric"
        min={1}
        type="number"
        value={draft ?? String(amount)}
        onBlur={commit}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (isNonImeKey(event, "Enter")) commit();
        }}
      />
      <Select
        value={unit}
        onValueChange={(value) => {
          if (isUnitId(value)) {
            onChange(clampMinutes(amount * unitMinutes(value)));
          }
        }}
      >
        <SelectTrigger
          aria-label={t("Option {index} unit").replace(
            "{index}",
            String(index + 1),
          )}
          className={`${TRIGGER_CLASS} w-24`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {UNITS.map((candidate) => (
            <SelectItem key={candidate.id} value={candidate.id}>
              {t(candidate.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}

function SnoozePresetRow({
  preset,
  index,
  now,
  onChange,
  onRemove,
}: {
  preset: SnoozePreset;
  index: number;
  now: number;
  onChange: (preset: SnoozePreset) => void;
  onRemove: () => void;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const [lastAt, setLastAt] = useState<SnoozePreset & { kind: "at" }>(
    preset.kind === "at"
      ? preset
      : { kind: "at", day: "tomorrow", time: "09:00" },
  );
  const [lastAfter, setLastAfter] = useState<SnoozePreset & { kind: "after" }>(
    preset.kind === "after" ? preset : { kind: "after", minutes: 60 },
  );
  const change = (next: SnoozePreset) => {
    if (next.kind === "at") setLastAt(next);
    else setLastAfter(next);
    onChange(next);
  };
  const when = preset.kind === "after" ? AFTER : preset.day;
  return (
    <li
      data-snooze-preset-row=""
      className="flex flex-wrap items-center gap-1.5 py-1.5"
    >
      <Select
        value={when}
        onValueChange={(value) => {
          if (value === AFTER) {
            change(lastAfter);
          } else if (isSnoozePresetDay(value)) {
            change({
              kind: "at",
              day: value,
              time: preset.kind === "at" ? preset.time : lastAt.time,
            });
          }
        }}
      >
        <SelectTrigger
          aria-label={t("Option {index} when").replace(
            "{index}",
            String(index + 1),
          )}
          className={`${TRIGGER_CLASS} ${when === AFTER ? "w-28" : "w-36"}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AFTER}>{t("In")}</SelectItem>
          {SNOOZE_PRESET_DAYS.map((day) => (
            <SelectItem key={day} value={day}>
              {t(DAY_LABELS[day])}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {preset.kind === "after" ? (
        <DurationFields
          index={index}
          minutes={preset.minutes}
          onChange={(minutes) => change({ kind: "after", minutes })}
        />
      ) : (
        <Input
          aria-label={t("Option {index} time").replace(
            "{index}",
            String(index + 1),
          )}
          className="h-7 w-32 px-2 text-xs tabular-nums"
          type="time"
          value={preset.time}
          onChange={(event) => {
            if (/^\d{2}:\d{2}$/.test(event.target.value)) {
              change({ ...preset, time: event.target.value });
            }
          }}
        />
      )}
      <span className="min-w-0 grow basis-36 wrap-anywhere text-xs tabular-nums text-subtle-foreground">
        {language === "ru"
          ? new Intl.DateTimeFormat("ru", {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }).format(resolveSnoozePreset(preset, now))
          : snoozePresetLabel(preset, now)}
      </span>
      <Button
        size="icon"
        variant="ghost"
        className="size-7 shrink-0 text-subtle-foreground"
        aria-label={t("Remove option {index}").replace(
          "{index}",
          String(index + 1),
        )}
        onClick={onRemove}
      >
        <Icon name="Trash2" className="size-3.5" />
      </Button>
    </li>
  );
}

export function SnoozePresetsSetting({ disabled }: { disabled: boolean }) {
  const t = useTranslate();
  const [presets, setPresets] = useAtom(snoozePresetsAtom);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);
  const atLimit = presets.length >= MAX_SNOOZE_PRESETS;
  const isDefault = samePresetList(presets, DEFAULT_SNOOZE_PRESETS);
  return (
    <SettingsWithControl
      label={SETTING_LABEL}
      description={settingDescriptions[SETTING_LABEL]}
      controlPlacement="below"
    >
      <fieldset disabled={disabled} className="min-w-0">
        {presets.length === 0 ? (
          <p className="py-1.5 text-xs text-subtle-foreground">
            {t("Only Pick a time… is offered.")}
          </p>
        ) : (
          <ul aria-label={t(SETTING_LABEL)} className="divide-y divide-border">
            {presets.map((preset, index) => (
              <SnoozePresetRow
                key={index}
                index={index}
                now={now}
                preset={preset}
                onChange={(next) =>
                  setPresets((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? next : item,
                    ),
                  )
                }
                onRemove={() =>
                  setPresets((current) =>
                    current.filter((_, itemIndex) => itemIndex !== index),
                  )
                }
              />
            ))}
          </ul>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={atLimit}
            className={atLimit ? "opacity-50" : undefined}
            onClick={() => {
              if (atLimit) return;
              setPresets((current) => [
                ...current,
                nextSnoozePresetToAdd(current),
              ]);
            }}
          >
            <Icon name="Plus" className="size-3.5" />
            {t("Add option")}
          </Button>
          {isDefault ? null : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPresets([...DEFAULT_SNOOZE_PRESETS])}
            >
              {t("Reset")}
            </Button>
          )}
          {atLimit ? (
            <span className="text-xs text-subtle-foreground">
              {t("Up to {count} options").replace(
                "{count}",
                String(MAX_SNOOZE_PRESETS),
              )}
            </span>
          ) : null}
        </div>
      </fieldset>
    </SettingsWithControl>
  );
}
