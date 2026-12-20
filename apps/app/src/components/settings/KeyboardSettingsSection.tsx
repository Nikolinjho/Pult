import { settingDescriptions } from "./setting-descriptions";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  defaultAppSettings,
  findAppKeybindingOverride,
  isMacKeyboardPlatform,
  keyboardPlatform,
  type KeyboardCommandId,
  type AppDefaultKeybindings,
  type AppKeybindingOverrides,
  type AppShortcut,
} from "@pult/domain";
import { COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { Input } from "@pult/shared-ui/input";
import { Switch } from "@pult/shared-ui/switch";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  APP_COMMAND_GROUPS,
  localizeAppCommand,
} from "@/lib/app-command-metadata";
import {
  areAppShortcutsEqual,
  appShortcutFromInput,
  canAssignAppShortcut,
  getCommandShortcut,
  getShortcutConflicts,
  isAppCommandAvailableForClient,
  resetCommandShortcutOverride,
  setCommandShortcutOverride,
  shortcutModifierFlag,
} from "@/lib/keyboard-shortcut-settings";
import {
  browserPlatform,
  formatShortcutModifiers,
  SHORTCUT_MODIFIERS,
  type ShortcutModifiers,
  presentAppShortcut,
  appShortcutMatchesQuery,
} from "@/lib/app-keybindings";
import {
  useUpdateGeneralSettings,
  useUpdateKeyboardSettings,
} from "@/hooks/mutations/settings-mutations";
import { pluginCommandId } from "@pult/domain";
import { usePluginCommandBindings } from "@/hooks/usePluginCommandBindings";
import { useSystemConfig } from "@/hooks/queries/system-queries";
import {
  SettingsBadge,
  SettingsSection,
  SettingsWithControl,
} from "@/components/ui/settings-section";
import { ShortcutPill } from "@pult/shared-ui/shortcut-pill";
import { getPultDesktopInfo } from "@/lib/pult-desktop";
import { useTranslate } from "@/lib/i18n";
import { isImeComposing, isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

const EMPTY_OVERRIDES: AppKeybindingOverrides = [];
const SETTINGS_SHORTCUT_PILL_CLASS =
  "rounded-none bg-transparent px-0 py-0 text-foreground opacity-100";
const SETTINGS_DEFAULT_SHORTCUT_CLASS =
  "bg-muted/40 px-1.5 py-0.5 text-foreground opacity-100";
const SETTINGS_SEGMENTED_DEFAULT_SHORTCUT_CLASS =
  "rounded-none border-l border-border bg-transparent px-1.5 py-0.5 text-foreground opacity-100";

function areNullableAppShortcutsEqual(
  left: AppShortcut | null,
  right: AppShortcut | null,
): boolean {
  return (
    left === right ||
    (left !== null && right !== null && areAppShortcutsEqual(left, right))
  );
}

const NO_MODIFIERS: ShortcutModifiers = {
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
};
const KEY_CHOICES = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"];

function combineModifiers(
  held: ShortcutModifiers,
  selected: ShortcutModifiers,
): ShortcutModifiers {
  return {
    ctrlKey: held.ctrlKey || selected.ctrlKey,
    altKey: held.altKey || selected.altKey,
    shiftKey: held.shiftKey || selected.shiftKey,
    metaKey: held.metaKey || selected.metaKey,
  };
}

interface ShortcutRecorderProps {
  label: string;
  command: KeyboardCommandId;
  disabled: boolean;
  onChange(command: KeyboardCommandId, shortcut: AppShortcut): void;
  onRecordingChange(command: KeyboardCommandId | null): void;
  recording: boolean;
  shortcut: AppShortcut | null;
}

const ShortcutRecorder = memo(
  function ShortcutRecorder({
    label,
    command,
    disabled,
    onChange,
    onRecordingChange,
    recording,
    shortcut,
  }: ShortcutRecorderProps) {
    const t = useTranslate();
    const platform = browserPlatform();
    const mac = isMacKeyboardPlatform(platform);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const [error, setError] = useState<string | null>(null);
    const [held, setHeld] = useState(NO_MODIFIERS);
    const [selected, setSelected] = useState(NO_MODIFIERS);
    const [showKeys, setShowKeys] = useState(false);
    const shortcutPresentation =
      shortcut === null ? null : presentAppShortcut(shortcut, platform);
    const formattedShortcut = shortcutPresentation?.label ?? t("unassigned");
    const modifiers = combineModifiers(held, selected);
    const preview = formatShortcutModifiers(modifiers, platform);
    const displayedShortcut = recording ? preview : shortcutPresentation?.label;

    useEffect(() => {
      if (!recording) return;
      const cancel = () => onRecordingChange(null);
      window.addEventListener("blur", cancel);
      return () => window.removeEventListener("blur", cancel);
    }, [recording, onRecordingChange]);

    function clearDraft() {
      setError(null);
      setSelected(NO_MODIFIERS);
      setHeld(NO_MODIFIERS);
      setShowKeys(false);
    }

    function record(key: string, code: string, input: ShortcutModifiers) {
      const next = appShortcutFromInput({ key, code, ...input }, platform);
      if (next === null) {
        setError("Press a non-modifier key.");
        return;
      }
      if (!canAssignAppShortcut(command, next)) {
        setError("Use Command, Control, or Alt with a key.");
        return;
      }
      buttonRef.current?.focus();
      onChange(command, next);
      onRecordingChange(null);
    }

    function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      if (!recording) return;
      if (isNonImeKey(event, "Escape")) {
        event.preventDefault();
        event.stopPropagation();
        buttonRef.current?.focus();
        onRecordingChange(null);
        return;
      }
      if (event.target !== buttonRef.current || isImeComposing(event)) return;
      event.stopPropagation();
      if (
        event.key === "Tab" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        setHeld(NO_MODIFIERS);
        return;
      }
      event.preventDefault();
      if (event.repeat) return;
      const flag = shortcutModifierFlag(event.key);
      if (flag) {
        setError(null);
        setHeld({ ...combineModifiers(event, NO_MODIFIERS), [flag]: true });
        return;
      }
      record(event.key, event.code, combineModifiers(event, selected));
    }

    return (
      <div
        className={cn(
          "flex min-w-0 flex-col items-end gap-1",
          recording && "w-64",
        )}
        onBlur={(event) => {
          if (recording && !event.currentTarget.contains(event.relatedTarget)) {
            onRecordingChange(null);
          }
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={(event) => {
          if (recording && shortcutModifierFlag(event.key)) {
            setHeld(combineModifiers(event, NO_MODIFIERS));
          }
        }}
      >
        <Button
          ref={buttonRef}
          aria-label={
            recording
              ? t(
                  "Recording shortcut for {label}. Press keys or Escape to cancel.",
                ).replace("{label}", () => label)
              : t("Record shortcut for {label}, current shortcut {shortcut}")
                  .replace("{shortcut}", formattedShortcut)
                  .replace("{label}", () => label)
          }
          aria-pressed={recording}
          className={cn(
            "h-7 min-w-24 px-2 text-xs",
            recording && "border-ring text-foreground",
          )}
          disabled={disabled}
          onClick={(event) => {
            event.currentTarget.focus();
            if (recording) return;
            clearDraft();
            onRecordingChange(command);
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          {displayedShortcut ? (
            <ShortcutPill
              key={displayedShortcut}
              className={cn(
                SETTINGS_SHORTCUT_PILL_CLASS,
                recording &&
                  "motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:fade-in motion-safe:duration-200",
              )}
              shortcut={{ label: displayedShortcut }}
            />
          ) : (
            t(recording ? "Press keys" : "Unassigned")
          )}
        </Button>
        {recording ? (
          <>
            <span className="text-xs text-muted-foreground" role="status">
              {preview && !error ? (
                <>
                  <span className="sr-only">{preview} </span>
                  {t("Waiting for a key")}
                </>
              ) : null}
            </span>
            <div
              className="flex flex-wrap justify-end gap-1 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-200"
              onMouseDown={(event) => event.preventDefault()}
            >
              {SHORTCUT_MODIFIERS.map(({ flag, key, mac: glyph, other }) => (
                <Button
                  key={flag}
                  type="button"
                  size="sm"
                  className={cn(
                    COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS,
                    "border border-transparent text-muted-foreground aria-pressed:border-timeline-accent/40 aria-pressed:bg-timeline-accent/15 aria-pressed:text-foreground motion-safe:transition-[background-color,scale,translate,border-color] motion-safe:duration-150 motion-safe:aria-pressed:translate-y-0.5 motion-safe:aria-pressed:scale-90",
                  )}
                  variant="ghost"
                  aria-label={mac && key === "Meta" ? "Command" : key}
                  aria-pressed={modifiers[flag]}
                  onClick={() => {
                    setError(null);
                    setSelected({ ...selected, [flag]: !selected[flag] });
                  }}
                >
                  {mac ? glyph : other}
                </Button>
              ))}
              <Button
                type="button"
                size="sm"
                className={COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS}
                variant="outline"
                aria-expanded={showKeys}
                onClick={() => setShowKeys(!showKeys)}
              >
                {t("Choose a key")}
              </Button>
              <Button
                type="button"
                size="sm"
                className={COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS}
                variant="ghost"
                onClick={clearDraft}
              >
                {t("Clear keys")}
              </Button>
              {showKeys
                ? KEY_CHOICES.map((key) => (
                    <Button
                      key={key}
                      type="button"
                      size="sm"
                      className={COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS}
                      variant="outline"
                      onClick={() => record(key, "", modifiers)}
                    >
                      {key}
                    </Button>
                  ))
                : null}
            </div>
            {error ? (
              <p className="text-xs text-destructive" role="alert">
                {t(error)}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    );
  },
  function areShortcutRecorderPropsEqual(left, right) {
    return (
      left.label === right.label &&
      left.command === right.command &&
      left.disabled === right.disabled &&
      left.onChange === right.onChange &&
      left.onRecordingChange === right.onRecordingChange &&
      left.recording === right.recording &&
      areNullableAppShortcutsEqual(left.shortcut, right.shortcut)
    );
  },
);

interface KeyboardCommandRowProps {
  model: KeyboardCommandRowModel;
  onChange(command: KeyboardCommandId, shortcut: AppShortcut | null): void;
  onReset(command: KeyboardCommandId): void;
  onRecordingChange(command: KeyboardCommandId | null): void;
  pending: boolean;
  platform: string;
  recording: boolean;
}

interface KeyboardCommandRowModel {
  availableOnClient: boolean;
  command: KeyboardCommandId;
  conflicts: readonly string[];
  label: string;
  description: string;
  defaultConflicts: readonly string[];
  customized: boolean;
  desktopDefaultShortcut: AppShortcut | null;
  desktopOnly: boolean;
  shortcut: AppShortcut | null;
  webDefaultShortcut: AppShortcut | null;
}

interface BuildKeyboardCommandRowModelArgs {
  label: string;
  description: string;
  labels: ReadonlyMap<KeyboardCommandId, string>;
  defaultConflicts: readonly KeyboardCommandId[];
  command: KeyboardCommandId;
  defaults: AppDefaultKeybindings;
  isDesktop: boolean;
  overrides: AppKeybindingOverrides;
  platform: string;
}

function buildKeyboardCommandRowModel({
  label,
  description,
  labels,
  defaultConflicts,
  command,
  defaults,
  isDesktop,
  overrides,
  platform,
}: BuildKeyboardCommandRowModelArgs): KeyboardCommandRowModel {
  const shortcut = getCommandShortcut(
    defaults,
    overrides,
    command,
    isDesktop,
    platform,
  );
  const customized =
    findAppKeybindingOverride(
      overrides,
      command,
      keyboardPlatform(platform),
    ) !== undefined;
  const commandBindings = defaults.filter(
    (binding) => binding.command === command,
  );
  const webDefaultShortcut = getCommandShortcut(
    defaults,
    [],
    command,
    false,
    platform,
  );
  const desktopDefaultShortcut = getCommandShortcut(
    defaults,
    [],
    command,
    true,
    platform,
  );
  const availableOnClient = isAppCommandAvailableForClient(
    defaults,
    command,
    isDesktop,
    platform,
  );
  const desktopOnly =
    commandBindings.length > 0 &&
    commandBindings.every((binding) => binding.desktopOnly);
  const conflicts = customized
    ? getShortcutConflicts(defaults, overrides, command, isDesktop, platform)
    : [];

  return {
    availableOnClient,
    command,
    conflicts: conflicts.map((id) => labels.get(id) ?? id),
    label,
    description,
    defaultConflicts: defaultConflicts.map((id) => labels.get(id) ?? id),
    customized,
    desktopDefaultShortcut,
    desktopOnly,
    shortcut,
    webDefaultShortcut,
  };
}

function areCommandListsEqual(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((command, index) => command === right[index])
  );
}

function areKeyboardCommandRowModelsEqual(
  left: KeyboardCommandRowModel,
  right: KeyboardCommandRowModel,
): boolean {
  return (
    left.command === right.command &&
    left.label === right.label &&
    left.description === right.description &&
    areCommandListsEqual(left.defaultConflicts, right.defaultConflicts) &&
    left.availableOnClient === right.availableOnClient &&
    left.customized === right.customized &&
    left.desktopOnly === right.desktopOnly &&
    areNullableAppShortcutsEqual(left.shortcut, right.shortcut) &&
    areNullableAppShortcutsEqual(
      left.webDefaultShortcut,
      right.webDefaultShortcut,
    ) &&
    areNullableAppShortcutsEqual(
      left.desktopDefaultShortcut,
      right.desktopDefaultShortcut,
    ) &&
    areCommandListsEqual(left.conflicts, right.conflicts)
  );
}

const KeyboardCommandRow = memo(
  function KeyboardCommandRow({
    model,
    onChange,
    onReset,
    onRecordingChange,
    pending,
    platform,
    recording,
  }: KeyboardCommandRowProps) {
    const {
      availableOnClient,
      command,
      conflicts,
      customized,
      desktopDefaultShortcut,
      desktopOnly,
      shortcut,
      webDefaultShortcut,
    } = model;
    const t = useTranslate();
    const metadata = model;
    const splitDefaults =
      webDefaultShortcut !== null &&
      desktopDefaultShortcut !== null &&
      !areAppShortcutsEqual(webDefaultShortcut, desktopDefaultShortcut)
        ? [
            { label: "Web", shortcut: webDefaultShortcut },
            { label: "Desktop", shortcut: desktopDefaultShortcut },
          ]
        : null;
    const sharedDefaultShortcut =
      splitDefaults === null
        ? (webDefaultShortcut ?? desktopDefaultShortcut)
        : null;

    return (
      <div
        data-settings-anchor={command}
        aria-busy={pending || undefined}
        className={cn(
          "flex flex-col gap-2 py-3 first:pt-0 last:pb-0 @min-[36rem]/settings:flex-row @min-[36rem]/settings:items-center @min-[36rem]/settings:gap-5",
          pending && "opacity-50",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm text-foreground">{metadata.label}</p>
            {desktopOnly ? <SettingsBadge>{t("Desktop")}</SettingsBadge> : null}
            {customized ? <SettingsBadge>{t("Custom")}</SettingsBadge> : null}
          </div>
          <p className="mt-0.5 text-xs leading-snug text-subtle-foreground/75">
            {metadata.description}
          </p>
          {splitDefaults !== null || sharedDefaultShortcut !== null ? (
            <div
              aria-label={t(
                splitDefaults === null
                  ? "Default shortcut for {label}"
                  : "Default shortcuts for {label}",
              ).replace("{label}", () => metadata.label)}
              className="mt-1.5 flex flex-wrap items-center gap-1.5"
            >
              <span className="text-xs text-subtle-foreground/75">
                {t(splitDefaults === null ? "Default:" : "Defaults:")}
              </span>
              {sharedDefaultShortcut !== null ? (
                <ShortcutPill
                  ariaHidden={false}
                  className={SETTINGS_DEFAULT_SHORTCUT_CLASS}
                  shortcut={presentAppShortcut(sharedDefaultShortcut, platform)}
                />
              ) : (
                splitDefaults?.map((entry) => (
                  <span
                    className="inline-flex items-stretch overflow-hidden rounded border border-border text-foreground"
                    key={entry.label}
                  >
                    <span className="inline-flex items-center bg-muted/40 px-1.5 text-2xs leading-none text-subtle-foreground">
                      {t(entry.label)}
                    </span>
                    <ShortcutPill
                      ariaHidden={false}
                      className={SETTINGS_SEGMENTED_DEFAULT_SHORTCUT_CLASS}
                      shortcut={presentAppShortcut(entry.shortcut, platform)}
                    />
                  </span>
                ))
              )}
            </div>
          ) : null}
          {model.defaultConflicts.length > 0 ? (
            <p className="mt-1 text-xs text-warning-text">
              {t(
                "Default shortcut left unbound: also used by {commands}.",
              ).replace("{commands}", () => model.defaultConflicts.join(", "))}
            </p>
          ) : null}
          {conflicts.length > 0 ? (
            <p className="mt-1 text-xs text-warning-text">
              {t(
                "Also used by {commands}. Context determines which command runs.",
              ).replace("{commands}", () => conflicts.join(", "))}
            </p>
          ) : null}
        </div>
        <div className="flex min-w-0 items-start justify-end gap-1">
          <ShortcutRecorder
            label={metadata.label}
            command={command}
            disabled={!availableOnClient}
            onChange={onChange}
            onRecordingChange={onRecordingChange}
            recording={recording}
            shortcut={shortcut}
          />
          <Button
            aria-label={t("Clear shortcut for {label}").replace(
              "{label}",
              () => metadata.label,
            )}
            className="size-7"
            disabled={!availableOnClient || shortcut === null}
            onClick={() => onChange(command, null)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Icon name="X" className="size-3.5" />
          </Button>
          <Button
            aria-label={t("Reset shortcut for {label}").replace(
              "{label}",
              () => metadata.label,
            )}
            className="size-7"
            disabled={!availableOnClient || !customized}
            onClick={() => onReset(command)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Icon name="RotateCcw" className="size-3.5" />
          </Button>
        </div>
      </div>
    );
  },
  function areKeyboardCommandRowPropsEqual(left, right) {
    return (
      left.onChange === right.onChange &&
      left.onReset === right.onReset &&
      left.onRecordingChange === right.onRecordingChange &&
      left.pending === right.pending &&
      left.platform === right.platform &&
      left.recording === right.recording &&
      areKeyboardCommandRowModelsEqual(left.model, right.model)
    );
  },
);

export function KeyboardSettingsSection() {
  const t = useTranslate();
  const systemConfig = useSystemConfig();
  const updateGeneralSettings = useUpdateGeneralSettings();
  const {
    isPending: isKeyboardSettingsPending,
    mutate: mutateKeyboardSettings,
  } = useUpdateKeyboardSettings();
  const isDesktop = getPultDesktopInfo() !== null;
  const platform = browserPlatform();
  const generalSettings =
    systemConfig.data?.generalSettings ?? defaultAppSettings;
  const {
    defaults,
    commands,
    conflicts: defaultConflicts,
  } = usePluginCommandBindings();
  const commandGroups = useMemo(
    () => [
      ...APP_COMMAND_GROUPS.map((group) => ({
        label: group.label,
        commands: group.commands.map((command) =>
          localizeAppCommand(command, t),
        ),
      })),
      {
        label: "Plugin commands",
        commands: commands.map((command) => ({
          command: pluginCommandId(command.pluginId, command.id),
          label: command.title,
          description: t("Plugin: {id}").replace("{id}", command.pluginId),
          keywords: [],
        })),
      },
    ],
    [commands, t],
  );
  const labels = useMemo(
    () =>
      new Map<KeyboardCommandId, string>(
        commandGroups.flatMap((group) =>
          group.commands.map(
            (command) => [command.command, command.label] as const,
          ),
        ),
      ),
    [commandGroups],
  );
  const [pendingAssignment, setPendingAssignment] = useState<{
    command: KeyboardCommandId;
    shortcut: AppShortcut;
    conflicts: KeyboardCommandId[];
  } | null>(null);
  const serverOverrides =
    systemConfig.data?.keybindingOverrides ?? EMPTY_OVERRIDES;
  const serverOverridesKey = JSON.stringify(serverOverrides);
  const [draft, setDraft] = useState<{
    sourceKey: string;
    value: AppKeybindingOverrides;
  }>(() => ({ sourceKey: serverOverridesKey, value: serverOverrides }));
  const overrides =
    draft.sourceKey === serverOverridesKey ? draft.value : serverOverrides;
  const [recordingCommand, setRecordingCommand] =
    useState<KeyboardCommandId | null>(null);
  const handleRecordingChange = useCallback(
    (command: KeyboardCommandId | null) => {
      if (command !== null) setPendingAssignment(null);
      setRecordingCommand(command);
    },
    [],
  );
  const [search, setSearch] = useState("");
  const [lastAppliedCommand, setLastAppliedCommand] =
    useState<KeyboardCommandId | null>(null);

  const commandRowModels = useMemo(
    () =>
      new Map(
        commandGroups.flatMap((group) =>
          group.commands.map(
            ({ command, label, description }) =>
              [
                command,
                buildKeyboardCommandRowModel({
                  command,
                  label,
                  description,
                  labels,
                  defaultConflicts: defaultConflicts.get(command) ?? [],
                  defaults,
                  isDesktop,
                  overrides,
                  platform,
                }),
              ] as const,
          ),
        ),
      ),
    [
      commandGroups,
      defaultConflicts,
      defaults,
      isDesktop,
      labels,
      overrides,
      platform,
    ],
  );

  const shortcutMatches = useCallback(
    (command: KeyboardCommandId, query: string): boolean => {
      const model = commandRowModels.get(command);
      if (model === undefined) return false;
      return [
        model.shortcut,
        model.webDefaultShortcut,
        model.desktopDefaultShortcut,
      ]
        .filter((shortcut): shortcut is AppShortcut => shortcut !== null)
        .some((shortcut) => appShortcutMatchesQuery(shortcut, platform, query));
    },
    [commandRowModels, platform],
  );

  const visibleGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (query.length === 0) return commandGroups;
    const commands = commandGroups
      .flatMap((group) =>
        group.commands.map((metadata) => {
          const label = metadata.label.toLowerCase();
          const rank = [
            label === query,
            label.startsWith(query),
            label.includes(query),
            shortcutMatches(metadata.command, query),
            metadata.command.toLowerCase().includes(query),
            metadata.description.toLowerCase().includes(query),
            metadata.keywords.some((word) =>
              word.toLowerCase().includes(query),
            ),
          ].findIndex(Boolean);
          return { metadata, rank };
        }),
      )
      .filter(({ rank }) => rank !== -1)
      .sort((left, right) => left.rank - right.rank)
      .map(({ metadata }) => metadata);
    return commands.length === 0 ? [] : [{ label: "Search results", commands }];
  }, [commandGroups, search, shortcutMatches]);

  const latestSettingsRef = useRef({
    defaults,
    isDesktop,
    overrides,
    platform,
    serverOverridesKey,
  });
  useLayoutEffect(() => {
    latestSettingsRef.current = {
      defaults,
      isDesktop,
      overrides,
      platform,
      serverOverridesKey,
    };
  }, [defaults, isDesktop, overrides, platform, serverOverridesKey]);

  const applyOverrides = useCallback(
    (
      next: AppKeybindingOverrides,
      pending: KeyboardCommandId | null,
      previous: AppKeybindingOverrides,
      sourceKey: string,
    ) => {
      setLastAppliedCommand(pending);
      setDraft({ sourceKey, value: next });
      mutateKeyboardSettings(next, {
        onError: () => setDraft({ sourceKey, value: previous }),
      });
    },
    [mutateKeyboardSettings],
  );

  const assignCommand = useCallback(
    (
      command: KeyboardCommandId,
      shortcut: AppShortcut | null,
      replace: boolean,
    ) => {
      const current = latestSettingsRef.current;
      let next = setCommandShortcutOverride(
        current.overrides,
        command,
        shortcut,
        current.platform,
      );
      const conflicts = getShortcutConflicts(
        current.defaults,
        next,
        command,
        current.isDesktop,
        current.platform,
      );
      if (shortcut !== null && conflicts.length > 0 && !replace) {
        setPendingAssignment({ command, shortcut, conflicts });
        return;
      }
      if (replace) {
        for (const conflict of conflicts) {
          next = setCommandShortcutOverride(
            next,
            conflict,
            null,
            current.platform,
          );
        }
      }
      setPendingAssignment(null);
      applyOverrides(
        next,
        command,
        current.overrides,
        current.serverOverridesKey,
      );
    },
    [applyOverrides],
  );
  const updateCommand = useCallback(
    (command: KeyboardCommandId, shortcut: AppShortcut | null) =>
      assignCommand(command, shortcut, false),
    [assignCommand],
  );

  const resetCommand = useCallback(
    (command: KeyboardCommandId) => {
      const current = latestSettingsRef.current;
      const next = resetCommandShortcutOverride(
        current.overrides,
        command,
        current.platform,
      );
      applyOverrides(
        next,
        command,
        current.overrides,
        current.serverOverridesKey,
      );
    },
    [applyOverrides],
  );

  const pendingCommand = isKeyboardSettingsPending ? lastAppliedCommand : null;
  const disabled = systemConfig.data === undefined || isKeyboardSettingsPending;
  const customizedCommands = [...commandRowModels.values()].filter(
    (row) => row.availableOnClient && row.customized,
  );
  const hasOverrides = customizedCommands.length > 0;

  return (
    <SettingsSection
      actionPlacement="inline"
      action={
        <Button
          disabled={disabled || !hasOverrides}
          onClick={() =>
            applyOverrides(
              customizedCommands.reduce(
                (next, row) =>
                  resetCommandShortcutOverride(next, row.command, platform),
                overrides,
              ),
              null,
              overrides,
              serverOverridesKey,
            )
          }
          size="sm"
          type="button"
          variant="outline"
        >
          {t("Reset all")}
        </Button>
      }
      description="Click a shortcut, then press or choose the new keys. Changes sync to every Pult window."
      title="Keyboard shortcuts"
    >
      <div className="space-y-5">
        <SettingsWithControl
          description={
            settingDescriptions[
              "Show keyboard hints when holding CMD / Control"
            ]
          }
          label="Show keyboard hints when holding CMD / Control"
        >
          <Switch
            aria-label={t("Show keyboard hints when holding CMD / Control")}
            checked={generalSettings.showKeyboardHints}
            disabled={systemConfig.data === undefined}
            onCheckedChange={(showKeyboardHints) =>
              updateGeneralSettings.mutate({ showKeyboardHints })
            }
          />
        </SettingsWithControl>
        <Input
          aria-label={t("Search keyboard shortcuts")}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("Search shortcuts")}
          value={search}
        />
        {pendingAssignment !== null ? (
          <div
            role="alert"
            className="space-y-2 rounded border border-border p-3"
          >
            <p className="text-sm">
              {t(
                "{shortcut} is already used by {commands}. Assign it to {label} instead?",
              )
                .replace(
                  "{shortcut}",
                  presentAppShortcut(pendingAssignment.shortcut, platform)
                    .label,
                )
                .replace("{commands}", () =>
                  pendingAssignment.conflicts
                    .map((id) => labels.get(id) ?? id)
                    .join(", "),
                )
                .replace(
                  "{label}",
                  () =>
                    labels.get(pendingAssignment.command) ??
                    pendingAssignment.command,
                )}
            </p>
            <div className="flex gap-2">
              <Button
                disabled={disabled}
                onClick={() =>
                  assignCommand(
                    pendingAssignment.command,
                    pendingAssignment.shortcut,
                    true,
                  )
                }
                size="sm"
              >
                {t("Replace binding")}
              </Button>
              <Button
                autoFocus
                onClick={() => setPendingAssignment(null)}
                size="sm"
                variant="outline"
              >
                {t("Cancel")}
              </Button>
            </div>
          </div>
        ) : null}
        <fieldset
          className={cn(
            "m-0 min-w-0 space-y-5 border-0 p-0",
            isKeyboardSettingsPending &&
              "[&:disabled_button:not([disabled])]:opacity-100",
          )}
          disabled={disabled}
        >
          {visibleGroups.map((group) => (
            <section key={group.label}>
              <h3 className="mb-2 text-xs font-medium text-subtle-foreground">
                {t(group.label)}
              </h3>
              <div className="divide-y divide-border">
                {group.commands.map((metadata) => {
                  const model = commandRowModels.get(metadata.command);
                  if (model === undefined) return null;
                  return (
                    <KeyboardCommandRow
                      key={metadata.command}
                      model={model}
                      onChange={updateCommand}
                      onReset={resetCommand}
                      onRecordingChange={handleRecordingChange}
                      pending={pendingCommand === metadata.command}
                      platform={platform}
                      recording={recordingCommand === metadata.command}
                    />
                  );
                })}
              </div>
            </section>
          ))}
          {visibleGroups.length === 0 ? (
            <p className="py-6 text-center text-sm text-subtle-foreground">
              {t("No shortcuts match “{query}”.").replace(
                "{query}",
                () => search,
              )}
            </p>
          ) : null}
        </fieldset>
      </div>
    </SettingsSection>
  );
}
