import { useTranslate } from "@/lib/i18n";
import { useRef, useState, type ReactNode } from "react";
import { useAtom } from "jotai";
import {
  APPEARANCE_CONTRAST_LIMITS,
  APPEARANCE_FONT_SIZE_LIMITS,
  APPEARANCE_PANEL_ANIMATION_LIMITS,
  CHAT_WIDTHS,
  INTERFACE_LANGUAGES,
  type InterfaceLanguage,
  getUiPreferenceDefault,
  type ChatWidth,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pult/shared-ui/popover";
import {
  BRANCH_PICKER_CONTENT_CLASS_NAME,
  BranchPickerNavigation,
  BranchPickerRow,
  BranchPickerSearch,
} from "@pult/shared-ui/branch-picker-primitives";
import { Slider } from "@pult/shared-ui/slider";
import { Switch } from "@pult/shared-ui/switch";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { cn } from "@pult/shared-ui/lib/utils";
import { SettingsWithControl } from "@/components/ui/settings-section";
import { ChoiceDropdownSetting } from "./ChoiceDropdownSetting";
import { settingDescription } from "@/components/settings/setting-descriptions";
import {
  chatWidthAtom,
  languageAtom,
  codeFontSizeAtom,
  contrastAtom,
  fontSmoothingAtom,
  interfaceFontFamilyAtom,
  interfaceFontSizeAtom,
  monoFontFamilyAtom,
  panelAnimationMsAtom,
  promptFontFamilyAtom,
  promptFontSizeAtom,
  terminalFontSizeAtom,
  wrapCodeAtom,
} from "@/lib/appearance/appearance-preferences";
import {
  isFontFamilyAvailable,
  queryInstalledFontFamilies,
} from "@/lib/appearance/appearance-fonts";

const SIZE_TRIGGER_CLASS =
  "h-7 min-w-20 shrink-0 justify-between border-border/60 bg-card px-2 text-xs";
const CHOICE_TRIGGER_CLASS =
  "h-auto min-h-7 w-full justify-between border-border/60 bg-card px-2 py-1 text-xs @min-[36rem]/settings:w-44";

export function SettingResetButton({
  label,
  onReset,
}: {
  label: string;
  onReset: () => void;
}) {
  return (
    <Button
      aria-label={label}
      className="size-7 shrink-0"
      onClick={onReset}
      size="icon"
      type="button"
      variant="ghost"
    >
      <Icon name="RotateCcw" className="size-3.5" />
    </Button>
  );
}

function ControlGroup({
  reset,
  children,
}: {
  reset: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 @min-[36rem]/settings:w-auto @min-[36rem]/settings:flex-nowrap">
      {reset}
      {children}
    </div>
  );
}

interface SizeOption {
  value: number | null;
  label: string;
}

function sizeOptions(
  limits: { min: number; max: number },
  defaultLabel?: string,
): SizeOption[] {
  const sizes = Array.from(
    { length: limits.max - limits.min + 1 },
    (_, index) => limits.min + index,
  ).map((px) => ({ value: px, label: `${px} px` }));
  return defaultLabel === undefined
    ? sizes
    : [{ value: null, label: defaultLabel }, ...sizes];
}

function FontSizeDropdown({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly SizeOption[];
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const selected = options.find((option) => option.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={SIZE_TRIGGER_CLASS}
          aria-label={`${label}: ${selected?.label ?? `${value} px`}`}
        >
          <span className="whitespace-nowrap tabular-nums">
            {selected?.label ?? `${value} px`}
          </span>
          <Icon name="ChevronDown" className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 min-w-28">
        {options.map((option) => (
          <DropdownMenuItem
            key={option.value ?? "default"}
            role="menuitemradio"
            aria-checked={option.value === value}
            onSelect={() => onChange(option.value)}
          >
            <span className="tabular-nums">{option.label}</span>
            <Icon
              name="Check"
              className={cn(
                "ml-auto",
                option.value !== value && "opacity-0",
                COARSE_POINTER_ICON_SIZE_CLASS,
              )}
            />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FontFamilyInput({
  label,
  placeholder,
  value,
  onCommit,
}: {
  label: string;
  placeholder: string;
  value: string | null;
  onCommit: (value: string | null) => void;
}) {
  const t = useTranslate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [families, setFamilies] = useState<readonly string[]>([]);
  const trimmed = query.trim();
  const search = trimmed.toLowerCase();
  const options = families.filter((family) =>
    family.toLowerCase().includes(search),
  );
  if (trimmed && !options.some((family) => family.toLowerCase() === search)) {
    options.push(trimmed);
  }
  const updateOpen = (next: boolean) => {
    setOpen(next);
    setQuery("");
    if (next)
      void queryInstalledFontFamilies().then(({ families }) =>
        setFamilies(families),
      );
  };
  const select = (next: string | null) => {
    if (next !== value) onCommit(next);
    updateOpen(false);
  };
  const missing = value !== null && !isFontFamilyAvailable(value);
  return (
    <div className="flex min-w-36 flex-1 flex-col gap-0.5 @min-[36rem]/settings:w-44 @min-[36rem]/settings:flex-none">
      <Popover open={open} onOpenChange={updateOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={`${t(label)}: ${value ?? placeholder}`}
            aria-invalid={missing || undefined}
            className={CHOICE_TRIGGER_CLASS}
          >
            <span className="min-w-0 whitespace-normal wrap-anywhere text-left">
              {value ?? placeholder}
            </span>
            <Icon
              name="ChevronDown"
              className={COARSE_POINTER_ICON_SIZE_CLASS}
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          mobileTitle={t(label)}
          className={BRANCH_PICKER_CONTENT_CLASS_NAME}
          autoFocusRef={inputRef}
        >
          <BranchPickerNavigation
            query={query}
            highlight={trimmed ? options[0] : (value ?? "")}
          >
            <BranchPickerSearch
              inputRef={inputRef}
              query={query}
              onQueryChange={(next) => setQuery(next.slice(0, 200))}
              ariaLabel={t("Search fonts")}
              placeholder={t("Search or enter a font name")}
            />
            <div
              className="min-h-0 max-h-[50vh] overflow-y-auto overscroll-contain p-1"
              onWheel={(event) => event.stopPropagation()}
            >
              {!trimmed && (
                <BranchPickerRow
                  title={placeholder}
                  selected={value === null}
                  value=""
                  onSelect={() => select(null)}
                >
                  {t("Default")} · {placeholder}
                </BranchPickerRow>
              )}
              {options.map((family) => (
                <BranchPickerRow
                  key={family}
                  value={family}
                  selected={value === family}
                  title={family}
                  onSelect={() => select(family)}
                >
                  <span className="truncate" style={{ fontFamily: family }}>
                    {family}
                  </span>
                </BranchPickerRow>
              ))}
            </div>
          </BranchPickerNavigation>
        </PopoverContent>
      </Popover>
      {missing ? (
        <span className="text-2xs text-warning-text">
          {t("Not installed on this device")}
        </span>
      ) : null}
    </div>
  );
}

function FontRow({
  label,
  familyValue,
  familyPlaceholder,
  onFamilyChange,
  size,
}: {
  label: string;
  familyValue?: string | null;
  familyPlaceholder?: string;
  onFamilyChange?: (value: string | null) => void;
  size: {
    options: readonly SizeOption[];
    value: number | null;
    defaultValue: number | null;
    onChange: (value: number | null) => void;
  };
}) {
  const t = useTranslate();
  const familyChanged = familyValue !== undefined && familyValue !== null;
  const changed = familyChanged || size.value !== size.defaultValue;
  return (
    <SettingsWithControl label={label} description={settingDescription(label)}>
      <ControlGroup
        reset={
          changed ? (
            <SettingResetButton
              label={t(`Reset ${label.toLowerCase()} to default`)}
              onReset={() => {
                onFamilyChange?.(null);
                size.onChange(size.defaultValue);
              }}
            />
          ) : null
        }
      >
        {onFamilyChange !== undefined && familyValue !== undefined ? (
          <FontFamilyInput
            label={`${label} family`}
            placeholder={t(familyPlaceholder ?? "Default")}
            value={familyValue}
            onCommit={onFamilyChange}
          />
        ) : null}
        <FontSizeDropdown
          label={t(label.endsWith(" size") ? label : `${label} size`)}
          options={size.options}
          value={size.value}
          onChange={size.onChange}
        />
      </ControlGroup>
    </SettingsWithControl>
  );
}

function requireSize(value: number | null, fallback: number): number {
  return value ?? fallback;
}

export function InterfaceFontSetting() {
  const [family, setFamily] = useAtom(interfaceFontFamilyAtom);
  const [size, setSize] = useAtom(interfaceFontSizeAtom);
  const limits = APPEARANCE_FONT_SIZE_LIMITS.interface;
  return (
    <FontRow
      label="Interface font"
      familyValue={family}
      familyPlaceholder="Inter"
      onFamilyChange={setFamily}
      size={{
        options: sizeOptions(limits),
        value: size,
        defaultValue: limits.default,
        onChange: (next) => setSize(requireSize(next, limits.default)),
      }}
    />
  );
}

export function PromptFontSetting() {
  const t = useTranslate();
  const [family, setFamily] = useAtom(promptFontFamilyAtom);
  const [size, setSize] = useAtom(promptFontSizeAtom);
  return (
    <FontRow
      label="Prompt font"
      familyValue={family}
      familyPlaceholder="Interface font"
      onFamilyChange={setFamily}
      size={{
        options: sizeOptions(APPEARANCE_FONT_SIZE_LIMITS.prompt, t("Auto")),
        value: size,
        defaultValue: null,
        onChange: setSize,
      }}
    />
  );
}

export function MonospaceFontSetting() {
  const [family, setFamily] = useAtom(monoFontFamilyAtom);
  const [size, setSize] = useAtom(codeFontSizeAtom);
  const limits = APPEARANCE_FONT_SIZE_LIMITS.code;
  return (
    <FontRow
      label="Monospace font"
      familyValue={family}
      familyPlaceholder="SF Mono"
      onFamilyChange={setFamily}
      size={{
        options: sizeOptions(limits),
        value: size,
        defaultValue: limits.default,
        onChange: (next) => setSize(requireSize(next, limits.default)),
      }}
    />
  );
}

export function TerminalFontSizeSetting() {
  const [size, setSize] = useAtom(terminalFontSizeAtom);
  const limits = APPEARANCE_FONT_SIZE_LIMITS.terminal;
  return (
    <FontRow
      label="Terminal font size"
      size={{
        options: sizeOptions(limits),
        value: size,
        defaultValue: limits.default,
        onChange: (next) => setSize(requireSize(next, limits.default)),
      }}
    />
  );
}

function SwitchSetting({
  label,
  checked,
  defaultValue,
  onChange,
}: {
  label: string;
  checked: boolean;
  defaultValue: boolean;
  onChange: (checked: boolean) => void;
}) {
  const t = useTranslate();
  return (
    <SettingsWithControl label={label} description={settingDescription(label)}>
      <ControlGroup
        reset={
          checked !== defaultValue ? (
            <SettingResetButton
              label={`Reset ${label.toLowerCase()} to default`}
              onReset={() => onChange(defaultValue)}
            />
          ) : null
        }
      >
        <Switch
          checked={checked}
          onCheckedChange={onChange}
          aria-label={t(label)}
        />
      </ControlGroup>
    </SettingsWithControl>
  );
}

export function WrapCodeSetting() {
  const [wrapCode, setWrapCode] = useAtom(wrapCodeAtom);
  return (
    <SwitchSetting
      label="Wrap code by default"
      checked={wrapCode}
      defaultValue={getUiPreferenceDefault("appearance.wrapCode")}
      onChange={setWrapCode}
    />
  );
}

export function FontSmoothingSetting() {
  const [smoothing, setSmoothing] = useAtom(fontSmoothingAtom);
  return (
    <SwitchSetting
      label="Font smoothing"
      checked={smoothing}
      defaultValue={getUiPreferenceDefault("appearance.fontSmoothing")}
      onChange={setSmoothing}
    />
  );
}

const CHAT_WIDTH_LABELS: Record<ChatWidth, string> = {
  narrow: "Narrow",
  medium: "Medium",
  full: "Full",
};

const LANGUAGE_OPTIONS = {
  en: { key: "en", title: "English", description: "Английский" },
  ru: { key: "ru", title: "Русский", description: "Russian" },
} satisfies {
  [Key in InterfaceLanguage]: { key: Key; title: string; description: string };
};

export function InterfaceLanguageSetting() {
  const t = useTranslate();
  const [language, setLanguage] = useAtom(languageAtom);
  const defaultLanguage = getUiPreferenceDefault("appearance.language");
  return (
    <ChoiceDropdownSetting
      label="Interface language"
      description={settingDescription("Interface language")}
      triggerAriaLabel="Interface language"
      options={INTERFACE_LANGUAGES.map((key) => LANGUAGE_OPTIONS[key])}
      selected={LANGUAGE_OPTIONS[language]}
      onSelect={setLanguage}
    >
      {language !== defaultLanguage ? (
        <SettingResetButton
          label={t("Reset interface language to default")}
          onReset={() => setLanguage(defaultLanguage)}
        />
      ) : null}
    </ChoiceDropdownSetting>
  );
}

export function ChatWidthSetting() {
  const t = useTranslate();
  const [chatWidth, setChatWidth] = useAtom(chatWidthAtom);
  const defaultValue = getUiPreferenceDefault("appearance.chatWidth");
  return (
    <SettingsWithControl
      label="Chat width"
      description={settingDescription("Chat width")}
    >
      <ControlGroup
        reset={
          chatWidth !== defaultValue ? (
            <SettingResetButton
              label={t("Reset chat width to default")}
              onReset={() => setChatWidth(defaultValue)}
            />
          ) : null
        }
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className={CHOICE_TRIGGER_CLASS}
              aria-label={`${t("Chat width")}: ${t(CHAT_WIDTH_LABELS[chatWidth])}`}
            >
              {t(CHAT_WIDTH_LABELS[chatWidth])}
              <Icon
                name="ChevronDown"
                className="size-3.5 text-muted-foreground"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="min-w-[var(--radix-dropdown-menu-trigger-width)]"
          >
            {CHAT_WIDTHS.map((width) => (
              <DropdownMenuItem
                key={width}
                role="menuitemradio"
                aria-checked={chatWidth === width}
                onSelect={() => setChatWidth(width)}
              >
                {width === defaultValue
                  ? `${t(CHAT_WIDTH_LABELS[width])} (${t("default")})`
                  : t(CHAT_WIDTH_LABELS[width])}
                <Icon
                  name="Check"
                  className={cn(
                    "ml-auto",
                    chatWidth !== width && "opacity-0",
                    COARSE_POINTER_ICON_SIZE_CLASS,
                  )}
                />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </ControlGroup>
    </SettingsWithControl>
  );
}

function SliderSetting({
  label,
  value,
  defaultValue,
  limits,
  format,
  onChange,
  preview,
}: {
  label: string;
  value: number;
  defaultValue: number;
  limits: { min: number; max: number; step: number };
  format: (value: number) => string;
  onChange: (value: number) => void;
  preview?: ReactNode;
}) {
  const t = useTranslate();
  const [draft, setDraft] = useState(value);
  const [adoptedValue, setAdoptedValue] = useState(value);
  if (adoptedValue !== value) {
    setAdoptedValue(value);
    setDraft(value);
  }
  return (
    <SettingsWithControl label={label} description={settingDescription(label)}>
      <ControlGroup
        reset={
          value !== defaultValue ? (
            <SettingResetButton
              label={t(`Reset ${label.toLowerCase()} to default`)}
              onReset={() => onChange(defaultValue)}
            />
          ) : null
        }
      >
        {preview}
        <output className="min-w-14 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs tabular-nums text-foreground">
          {format(draft)}
        </output>
        <Slider
          aria-label={t(label)}
          aria-valuetext={format(draft)}
          className="w-36"
          min={limits.min}
          max={limits.max}
          step={limits.step}
          value={[draft]}
          onValueChange={([next]) => {
            if (next !== undefined) setDraft(next);
          }}
          onValueCommit={([next]) => {
            if (next !== undefined && next !== value) onChange(next);
          }}
        />
      </ControlGroup>
    </SettingsWithControl>
  );
}

export function ContrastSetting() {
  const [contrast, setContrast] = useAtom(contrastAtom);
  return (
    <SliderSetting
      label="Contrast"
      value={contrast}
      defaultValue={APPEARANCE_CONTRAST_LIMITS.default}
      limits={APPEARANCE_CONTRAST_LIMITS}
      format={(value) => `${value}%`}
      onChange={setContrast}
    />
  );
}

export function PanelAnimationSetting() {
  const t = useTranslate();
  const [duration, setDuration] = useAtom(panelAnimationMsAtom);
  return (
    <SliderSetting
      label="Panel animations"
      value={duration}
      defaultValue={APPEARANCE_PANEL_ANIMATION_LIMITS.default}
      limits={APPEARANCE_PANEL_ANIMATION_LIMITS}
      format={(value) => (value === 0 ? t("Off") : `${value} ${t("ms")}`)}
      onChange={setDuration}
      preview={<PanelAnimationPreview durationMs={duration} />}
    />
  );
}

export function PanelAnimationPreview({ durationMs }: { durationMs: number }) {
  const t = useTranslate();
  const [open, setOpen] = useState(true);
  const transition = {
    transitionDuration: `${durationMs}ms`,
  };
  return (
    <button
      type="button"
      aria-label={t("Replay panel animation preview")}
      className="flex h-8 w-20 shrink-0 cursor-pointer overflow-hidden rounded-md border border-border bg-background p-0.5 outline-none focus-visible:ring-1 focus-visible:ring-ring"
      onClick={() => setOpen((current) => !current)}
    >
      <span
        aria-hidden
        style={transition}
        className={cn(
          "h-full shrink-0 rounded-sm bg-sidebar transition-[width] ease-out motion-reduce:transition-none",
          open ? "w-4" : "w-0",
        )}
      />
      <span
        aria-hidden
        className="flex min-w-0 flex-1 flex-col gap-1 px-1 pt-1"
      >
        <span className="h-0.5 w-full rounded-full bg-muted-foreground/25" />
        <span className="h-0.5 w-4/5 rounded-full bg-muted-foreground/20" />
        <span className="h-0.5 w-3/5 rounded-full bg-muted-foreground/15" />
      </span>
      <span
        aria-hidden
        style={transition}
        className={cn(
          "h-full shrink-0 rounded-sm bg-muted transition-[width] ease-out motion-reduce:transition-none",
          open ? "w-5" : "w-0",
        )}
      />
    </button>
  );
}
