import { InterfaceTourButton } from "@/components/onboarding/InterfaceTourButton";
import { SnoozePresetsSetting } from "@/components/settings/SnoozePresetsSetting";
import {
  settingDescriptions,
  FOLLOW_UP_BEHAVIOR_OPTIONS,
  followUpBehaviorLabel,
  TERMINAL_RENDERERS,
} from "@/components/settings/setting-descriptions";
import { ToolTimelineSetting } from "@/components/settings/ToolTimelineSetting";
import {
  EXPERIMENT_DEFINITIONS,
  visibleExperimentKeys,
} from "@/components/settings/experiment-definitions";
import { ApplicationLinkApprovalsSettings } from "@/components/settings/ApplicationLinkApprovalsSettings";
import { MobileAppSection } from "@/components/settings/MobileAppSection";
import { useLanguage } from "@/lib/i18n";
import {
  SETTINGS_DROPDOWN_CONTENT_CLASS,
  SETTINGS_DROPDOWN_TRIGGER_CLASS,
} from "@/components/settings/settings-dropdown";
import { useSettingsTranslate } from "@/components/settings/settings-i18n";
import {
  useTextSettingDraft,
  type TextSettingProps,
} from "@/components/settings/useTextSettingDraft";
import { RemoteAccessSettingsSection } from "@/components/settings/RemoteAccessSettingsSection";
import { MachineEnvironmentSettings } from "@/components/settings/MachineEnvironmentSettings";
import { MachineAccessSettings } from "@/components/settings/MachineAccessSettings";
import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  Navigate,
  useNavigate,
  useLocation,
  matchPath,
} from "react-router-dom";
import "@pult/shared-ui/icon-extended";
import {
  builtInThemes,
  defaultAppSettings,
  defaultAppTheme,
  defaultExperiments,
  managedBranchPrefixSchema,
  type AppTheme,
  type ExperimentKey,
  type Experiments,
  type FaviconColorPreference,
  type FollowUpBehavior,
  type PluginThemeMeta,
  type TerminalRenderer,
  type ToolTimelineDetail,
} from "@pult/domain";
import type {
  WorkspaceOpenTarget,
  WorkspaceOpenTargetId,
} from "@pult/host-daemon-contract";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { Input } from "@pult/shared-ui/input";
import { Switch } from "@pult/shared-ui/switch";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { PageShell } from "@/components/ui/page-shell.js";
import {
  SettingsSection,
  SettingsWithControl,
} from "@/components/ui/settings-section.js";
import { WorkspaceOpenTargetIcon } from "@/components/workspace-open-target/WorkspaceOpenTargetIcon";
import {
  setPreferredTheme,
  useThemePreference,
  type ThemePreference,
} from "@/hooks/useTheme";
import { useHostDaemon, useLocalHostDaemonAccess } from "@/hooks/useHostDaemon";
import { useAppThemePreview } from "@/hooks/useAppThemePreview";
import { ProvidersSettingsSection } from "@/components/settings/ProvidersSettingsSection";
import { CodeRendererSettings } from "@/components/settings/CodeRendererSettings";
import { ChoiceDropdownSetting } from "@/components/settings/ChoiceDropdownSetting";
import { SidebarAttentionSectionsSetting } from "@/components/settings/SidebarAttentionSectionsSetting";
import { FeatureBadgeSetting } from "@/components/settings/FeatureBadgeSetting";
import { SidebarThreadListSetting } from "@/components/settings/SidebarThreadListSetting";
import { SidebarNavigationProviderSetting } from "@/components/settings/SidebarNavigationProviderSetting";
import { SidebarFooterSettings } from "@/components/settings/SidebarFooterSettings";
import { SplitDimmingSetting } from "@/components/settings/SplitDimmingSetting";
import {
  ChatWidthSetting,
  InterfaceLanguageSetting,
  ContrastSetting,
  FontSmoothingSetting,
  InterfaceFontSetting,
  MonospaceFontSetting,
  PanelAnimationSetting,
  PromptFontSetting,
  TerminalFontSizeSetting,
  WrapCodeSetting,
} from "@/components/settings/AppearancePreferenceRows";
import {
  DarkPaletteSetting,
  PaletteFileSetting,
} from "@/components/settings/AppearancePaletteRows";
import { useSettingsNavState } from "@/components/settings/settings-nav";
import { useRevealSettingsSearchTarget } from "@/components/settings/useRevealSettingsSearchTarget";
import { PluginsOverview } from "@/components/plugin/PluginsOverview";
import { PluginDetailPaneView } from "@/views/ToolsView";
import { SETTINGS_PLUGIN_ROUTE_PATH } from "@/lib/route-paths";
import { PluginSettingsPage } from "@/components/plugin/PluginSettings";
import { FileOpenersSettingsSection } from "@/components/settings/FileOpenersSettingsSection";
import { VoiceInputSettingsSection } from "@/components/settings/VoiceInputSettingsSection";
import { AiServicesSettingsSection } from "@/components/settings/AiServicesSettingsSection";
import { KeyboardSettingsSection } from "@/components/settings/KeyboardSettingsSection";
import { BrowserSettingsSection } from "@/components/settings/BrowserSettingsSection";
import { MachinesSettingsSection } from "@/components/settings/MachinesSettingsSection";
import { ProjectsSettingsSection } from "@/components/settings/ProjectsSettingsSection";
import { ArchivedThreadsSettingsSection } from "@/components/settings/ArchivedThreadsSettingsSection";
import {
  useUpdateGeneralSettings,
  useUpdateAppearance,
  useUpdateExperiments,
} from "@/hooks/mutations/settings-mutations";
import { useSystemConfig } from "@/hooks/queries/system-queries";
import { useWorkspaceOpenTargets } from "@/hooks/useWorkspaceOpenTargets";
import {
  isDesktopBrowserAvailable,
  isGhosttyTerminalAvailable,
} from "@/lib/pult-desktop";
import { showMutationErrorToast } from "@/lib/mutation-errors";
import {
  FAVICON_COLOR_VALUES,
  getFaviconGlyphHref,
} from "@/lib/favicon-color-preference";
import { useOpenLinksInAppBrowserPreference } from "@/lib/in-app-browser-link-preference";
import { useRewriteLocalhostLinksPreference } from "@/lib/localhost-link-rewrite-preference";
import { localhostLinkRewriteDescription } from "@/lib/localhost-link-rewrite-description";
import {
  SETTINGS_ROUTE_PATH,
  getRootComposeRoutePath,
} from "@/lib/route-paths";
import { useNavigateToThreadAfterCreatePreference } from "@/lib/root-compose-create-preference";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  resolvePreferredWorkspaceOpenTarget,
  supportsWorkspaceOpenTargetCapability,
  useFileOpenTargetPreference,
  useWorkspaceOpenTargetPreference,
  type StoredWorkspaceOpenTargetPreference,
  type WorkspaceOpenTargetCapability,
} from "@/lib/workspace-open-target-preference";
import { getWorkspaceOpenTargetFallbackLabel } from "@/components/workspace-open-target/workspace-open-target-display";
import type { LocalHostDaemonAccessState } from "@/lib/local-host-daemon-access";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

interface ThemePreferenceOption {
  label: string;
  value: ThemePreference;
}

interface FaviconColorOption {
  label: string;
  value: FaviconColorPreference;
}

interface LocalOpenTargetPreferenceDefinition {
  capability: WorkspaceOpenTargetCapability;
  emptyDescription: string;
  label: string;
}

interface LocalOpenTargetPreferenceControlProps {
  definition: LocalOpenTargetPreferenceDefinition;
  onTargetChange: (targetId: WorkspaceOpenTargetId) => void;
  preferredTargetId: StoredWorkspaceOpenTargetPreference;
  targets: WorkspaceOpenTarget[];
}

export interface LocalOpenTargetSettingsSectionProps {
  accessState: LocalHostDaemonAccessState;
  directoryTargetId: StoredWorkspaceOpenTargetPreference;
  fileTargetId: StoredWorkspaceOpenTargetPreference;
  hasDaemon: boolean;
  onDirectoryTargetChange: (targetId: WorkspaceOpenTargetId) => void;
  onFileTargetChange: (targetId: WorkspaceOpenTargetId) => void;
  onRequestAccess: () => Promise<boolean>;
  targets: WorkspaceOpenTarget[];
}

interface FaviconColorSettingsControlProps {
  disabled: boolean;
  faviconColor: FaviconColorPreference;
  onFaviconColorChange: (faviconColor: FaviconColorPreference) => void;
}

interface AppearanceSettingsSectionProps {
  appearance: AppTheme;
  appearanceDisabled: boolean;
  customThemes: readonly string[];
  pluginThemes: readonly PluginThemeMeta[];
  faviconColor: FaviconColorPreference;
  onAppearanceThemeChange: (themeId: string) => void;
  onAppearanceThemePrefetch: (themeIds: readonly string[]) => void;
  onAppearanceThemePreview: (themeId: string | null) => void;
  onCreatePalette: () => void;
  onFaviconColorChange: (faviconColor: FaviconColorPreference) => void;
  onThemePreferenceChange: (themePreference: ThemePreference) => void;
  themePreference: ThemePreference;
}

interface GeneralSettingsSectionProps {
  terminalRenderer: TerminalRenderer | undefined;
  onTerminalRendererChange: (renderer: TerminalRenderer) => void;
  confirmThreadArchive: boolean;
  onConfirmThreadArchiveChange: (enabled: boolean) => void;
  keepHistoryAfterContextClear: boolean;
  onKeepHistoryAfterContextClearChange: (enabled: boolean) => void;
  resumeThreadsAfterRestart: boolean;
  onResumeThreadsAfterRestartChange: (enabled: boolean) => void;
  toolTimelineDetail: ToolTimelineDetail;
  onToolTimelineDetailChange: (next: ToolTimelineDetail) => void;
  desktopBrowserAvailable: boolean;
  generalSettingsDisabled: boolean;
  managedBranchPrefix: string;
  navigateToThreadAfterCreate: boolean;
  onManagedBranchPrefixChange: (prefix: string) => Promise<void> | void;
  onNavigateToThreadAfterCreateChange: (enabled: boolean) => void;
  onOpenLinksInAppBrowserChange: (enabled: boolean) => void;
  onReplaySetupGuide: () => void;
  onRewriteLocalhostLinksChange: (enabled: boolean) => void;
  onFollowUpBehaviorChange: (behavior: FollowUpBehavior) => void;
  onTerminalCopyOnSelectChange: (enabled: boolean) => void;
  terminalCopyOnSelect: boolean;
  openLinksInAppBrowser: boolean;
  rewriteLocalhostLinks: boolean;
  followUpBehavior: FollowUpBehavior;
}

interface PrivacySettingsSectionProps {
  onStreamerModeChange: (enabled: boolean) => void;
  streamerMode: boolean;
  disabled: boolean;
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
}

function appPaletteLabel(
  appearance: AppTheme,
  pluginThemes: readonly PluginThemeMeta[],
): string {
  const meta = builtInThemes.find((entry) => entry.id === appearance.themeId);
  return (
    meta?.name ??
    pluginThemes.find((entry) => entry.id === appearance.themeId)?.name ??
    appearance.themeId
  );
}

interface ExperimentsSettingsSectionProps {
  performanceDiagnosticsAvailable: boolean;
  disabled: boolean;
  experiments: Experiments;
  onExperimentChange: (key: ExperimentKey, enabled: boolean) => void;
}

const THEME_PREFERENCE_OPTIONS: ReadonlyArray<ThemePreferenceOption> = [
  { label: "System", value: "system" },
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
];

const THEME_PREFERENCE_LABELS: Record<ThemePreference, string> = {
  dark: "Dark",
  light: "Light",
  system: "System",
};

const FAVICON_COLOR_OPTIONS: ReadonlyArray<FaviconColorOption> = [
  { label: "Default", value: "default" },
  { label: "Red", value: "red" },
  { label: "Orange", value: "orange" },
  { label: "Yellow", value: "yellow" },
  { label: "Green", value: "green" },
  { label: "Teal", value: "teal" },
  { label: "Blue", value: "blue" },
  { label: "Purple", value: "purple" },
  { label: "Pink", value: "pink" },
];

const FAVICON_COLOR_LABELS: Record<FaviconColorPreference, string> = {
  blue: "Blue",
  default: "Default",
  green: "Green",
  orange: "Orange",
  pink: "Pink",
  purple: "Purple",
  red: "Red",
  teal: "Teal",
  yellow: "Yellow",
};

const CREATE_CUSTOM_PALETTE_PROMPT =
  "Create a custom Pult palette. First run `pult theme dir` to find the custom theme directory. Ask me for the palette name and visual direction, then create `<theme-dir>/<name>/theme.css` with light and dark theme variables compatible with Pult's theme tokens.";
interface PaletteMenuItemProps {
  active: boolean;
  children: ReactNode;
  onPreview: (themeId: string | null) => void;
  onSelect: (themeId: string) => void;
  themeId: string;
}

function PaletteMenuItem({
  active,
  children,
  onPreview,
  onSelect,
  themeId,
}: PaletteMenuItemProps) {
  return (
    <DropdownMenuItem
      role="menuitemradio"
      aria-checked={active}
      onFocus={() => onPreview(themeId)}
      onBlur={() => onPreview(null)}
      onSelect={() => onSelect(themeId)}
    >
      {children}
      <Icon
        name="Check"
        className={cn(
          "ml-auto",
          !active && "opacity-0",
          COARSE_POINTER_ICON_SIZE_CLASS,
        )}
      />
    </DropdownMenuItem>
  );
}

function FaviconColorPreview({ value }: { value: FaviconColorPreference }) {
  return (
    <span
      aria-hidden
      className={cn("size-4 shrink-0", value === "default" && "bg-foreground")}
      style={{
        mask: `url("${getFaviconGlyphHref()}") center / contain no-repeat`,
        ...(value === "default"
          ? undefined
          : { backgroundColor: FAVICON_COLOR_VALUES[value] }),
      }}
    />
  );
}

function FaviconColorSettingsControl({
  disabled,
  faviconColor,
  onFaviconColorChange,
}: FaviconColorSettingsControlProps) {
  const t = useSettingsTranslate();
  return (
    <SettingsWithControl
      label="Favicon color"
      description={settingDescriptions["Favicon color"]}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={SETTINGS_DROPDOWN_TRIGGER_CLASS}
            aria-label={`${t("Favicon color")}: ${t(FAVICON_COLOR_LABELS[faviconColor])}`}
            disabled={disabled}
          >
            <span className="flex min-w-0 items-center gap-2">
              <FaviconColorPreview value={faviconColor} />
              <span className="min-w-0 truncate">
                {t(FAVICON_COLOR_LABELS[faviconColor])}
              </span>
            </span>
            <Icon
              name="ChevronDown"
              className="size-3.5 text-muted-foreground"
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className={SETTINGS_DROPDOWN_CONTENT_CLASS}
        >
          {FAVICON_COLOR_OPTIONS.map((option) => (
            <DropdownMenuItem
              key={option.value}
              role="menuitemradio"
              aria-checked={faviconColor === option.value}
              onSelect={() => onFaviconColorChange(option.value)}
            >
              <FaviconColorPreview value={option.value} />
              {t(option.label)}
              <Icon
                name="Check"
                className={cn(
                  "ml-auto",
                  faviconColor !== option.value && "opacity-0",
                  COARSE_POINTER_ICON_SIZE_CLASS,
                )}
              />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </SettingsWithControl>
  );
}

const DIRECTORY_TARGET_PREFERENCE: LocalOpenTargetPreferenceDefinition = {
  capability: "openDirectory",
  emptyDescription: "No local app can open directories.",
  label: "Directory default",
};

const FILE_TARGET_PREFERENCE: LocalOpenTargetPreferenceDefinition = {
  capability: "openFile",
  emptyDescription: "No local app can open files.",
  label: "File default",
};

function LocalOpenTargetPreferenceControl({
  definition,
  onTargetChange,
  preferredTargetId,
  targets,
}: LocalOpenTargetPreferenceControlProps) {
  const t = useSettingsTranslate();
  const compatibleTargets = useMemo(
    () =>
      targets.filter((target) =>
        supportsWorkspaceOpenTargetCapability({
          capability: definition.capability,
          target,
        }),
      ),
    [definition.capability, targets],
  );
  const resolvedTarget = useMemo(
    () =>
      resolvePreferredWorkspaceOpenTarget({
        capability: definition.capability,
        preferredTargetId,
        targets,
      }),
    [definition.capability, preferredTargetId, targets],
  );
  const unavailableMessage =
    compatibleTargets.length === 0 ? definition.emptyDescription : null;
  const selectedTargetId = resolvedTarget?.id ?? preferredTargetId;
  const buttonLabel =
    resolvedTarget?.label ??
    (preferredTargetId
      ? getWorkspaceOpenTargetFallbackLabel(preferredTargetId)
      : "Unavailable");

  return (
    <SettingsWithControl label={definition.label}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={SETTINGS_DROPDOWN_TRIGGER_CLASS}
            aria-label={`${t(definition.label)}: ${buttonLabel}`}
          >
            <span className="flex min-w-0 items-center gap-2">
              {selectedTargetId ? (
                <WorkspaceOpenTargetIcon
                  {...(resolvedTarget
                    ? { target: resolvedTarget }
                    : { targetId: selectedTargetId })}
                  className="size-5"
                />
              ) : null}
              <span className="min-w-0 truncate">{buttonLabel}</span>
            </span>
            <Icon
              name="ChevronDown"
              className="size-3.5 text-muted-foreground"
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className={SETTINGS_DROPDOWN_CONTENT_CLASS}
        >
          {unavailableMessage ? (
            <div
              role="note"
              className="px-2 py-[0.3125rem] text-xs leading-snug text-foreground"
            >
              {unavailableMessage}
            </div>
          ) : (
            compatibleTargets.map((target) => (
              <DropdownMenuItem
                key={target.id}
                role="menuitemradio"
                aria-checked={resolvedTarget?.id === target.id}
                onSelect={() => onTargetChange(target.id)}
              >
                <WorkspaceOpenTargetIcon target={target} className="size-5" />
                <span className="min-w-0 truncate">{target.label}</span>
                <Icon
                  name="Check"
                  className={cn(
                    "ml-auto",
                    resolvedTarget?.id !== target.id && "opacity-0",
                    COARSE_POINTER_ICON_SIZE_CLASS,
                  )}
                />
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </SettingsWithControl>
  );
}

async function requestLocalOpenTargetAccess(
  onRequestAccess: () => Promise<boolean>,
  setPending: (pending: boolean) => void,
): Promise<void> {
  setPending(true);
  try {
    await onRequestAccess();
  } catch (error) {
    showMutationErrorToast({
      error,
      fallbackMessage: "Failed to connect to Pult on this device",
    });
  } finally {
    setPending(false);
  }
}

export function LocalOpenTargetSettingsSection({
  accessState,
  directoryTargetId,
  fileTargetId,
  hasDaemon,
  onDirectoryTargetChange,
  onFileTargetChange,
  onRequestAccess,
  targets,
}: LocalOpenTargetSettingsSectionProps) {
  const [accessRequestPending, setAccessRequestPending] = useState(false);

  if (accessState === "unavailable") {
    return null;
  }

  const handleRequestAccess = () =>
    requestLocalOpenTargetAccess(onRequestAccess, setAccessRequestPending);

  if (!hasDaemon) {
    const accessDenied = accessState === "denied";
    const accessAvailable = accessState === "available";
    const descriptionText = accessDenied
      ? "Your browser blocked access to Pult on this device. Allow local network access for this site in browser settings, then reload Pult."
      : accessAvailable
        ? "Pult couldn’t connect to its local editor helper. Make sure the Pult desktop app or CLI is running on this device, then retry. If it is already running, a remote browser origin may need to be configured."
        : "Enable access so Pult can discover editors on this device. Your browser may ask for permission to access the local network.";
    const buttonLabel = accessRequestPending
      ? accessAvailable
        ? "Retrying…"
        : "Enabling…"
      : accessDenied
        ? "Blocked"
        : accessAvailable
          ? "Retry"
          : "Enable";

    return (
      <SettingsSection title="File preferences">
        <SettingsWithControl
          label="Local editor integration"
          description={descriptionText}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={accessRequestPending || accessDenied}
            onClick={() => void handleRequestAccess()}
          >
            {buttonLabel}
          </Button>
        </SettingsWithControl>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection title="File preferences">
      <div className="space-y-5">
        <LocalOpenTargetPreferenceControl
          definition={DIRECTORY_TARGET_PREFERENCE}
          onTargetChange={onDirectoryTargetChange}
          preferredTargetId={directoryTargetId}
          targets={targets}
        />
        <LocalOpenTargetPreferenceControl
          definition={FILE_TARGET_PREFERENCE}
          onTargetChange={onFileTargetChange}
          preferredTargetId={fileTargetId}
          targets={targets}
        />
      </div>
    </SettingsSection>
  );
}

const IN_APP_BROWSER_LINK_SETTING_LABEL = "Open links in the in-app browser";
const REWRITE_LOCALHOST_LINKS_SETTING_LABEL = "Rewrite localhost links";
const NAVIGATE_TO_THREAD_AFTER_CREATE_SETTING_LABEL =
  "Navigate to threads on creation";
const DIAGNOSTIC_EVENTS_SETTING_LABEL = "Show diagnostic events";
const FOLLOW_UP_BEHAVIOR_SETTING_LABEL = "Default thread followup behavior";
const STREAMER_MODE_SETTING_LABEL = "Streamer mode";
const MANAGED_BRANCH_PREFIX_SETTING_LABEL = "New branch prefix";
const MANAGED_BRANCH_PREFIX_EXAMPLE_SLUG = "fix-login-flow-thr_ab12cd34ef";

function ManagedBranchPrefixSetting(props: TextSettingProps) {
  const t = useSettingsTranslate();
  const language = useLanguage();
  const { draft, setDraft, reset, commit, onBlur, error, errorId } =
    useTextSettingDraft(props);
  const valid = managedBranchPrefixSchema.safeParse(draft).success;

  return (
    <SettingsWithControl
      label={MANAGED_BRANCH_PREFIX_SETTING_LABEL}
      description={
        valid ? (
          language === "ru" ? (
            `Pult добавляет префикс к имени каждой новой ветки для worktree, например ${draft}${MANAGED_BRANCH_PREFIX_EXAMPLE_SLUG}. Оставь поле пустым, чтобы не использовать префикс.`
          ) : (
            `Pult puts this in front of every branch it creates for a worktree, such as ${draft}${MANAGED_BRANCH_PREFIX_EXAMPLE_SLUG}. Leave it empty for no prefix.`
          )
        ) : (
          <span className="text-destructive-text" role="alert">
            {t("This prefix cannot start a valid git branch name.")}
          </span>
        )
      }
      controlPlacement="below"
    >
      <Input
        value={draft}
        aria-label={t(MANAGED_BRANCH_PREFIX_SETTING_LABEL)}
        aria-describedby={valid ? errorId : undefined}
        aria-invalid={!valid}
        disabled={props.disabled}
        placeholder={t("No prefix")}
        className={cn(
          "h-8 font-mono text-xs",
          !valid && "border-destructive focus-visible:ring-destructive",
        )}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={valid ? onBlur : reset}
        onKeyDown={(event) => {
          if (isNonImeKey(event, "Enter")) {
            event.preventDefault();
            if (valid) void commit();
            else reset();
          }
          if (isNonImeKey(event, "Escape")) {
            event.preventDefault();
            reset();
          }
        }}
      />
      {valid && error}
    </SettingsWithControl>
  );
}

export function AppearanceSettingsSection({
  appearance,
  appearanceDisabled,
  customThemes,
  pluginThemes,
  faviconColor,
  onAppearanceThemeChange,
  onAppearanceThemePrefetch,
  onAppearanceThemePreview,
  onFaviconColorChange,
  onCreatePalette,
  onThemePreferenceChange,
  themePreference,
}: AppearanceSettingsSectionProps) {
  const t = useSettingsTranslate();
  const paletteSelectedRef = useRef(false);
  const previewPalette = (themeId: string | null) => {
    if (themeId === null && paletteSelectedRef.current) return;
    onAppearanceThemePreview(themeId);
  };
  const selectPalette = (themeId: string) => {
    paletteSelectedRef.current = true;
    onAppearanceThemeChange(themeId);
  };
  return (
    <div className="space-y-10">
      <SettingsSection title="Colors & themes">
        <div className="space-y-5">
          <SettingsWithControl label="Theme">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={SETTINGS_DROPDOWN_TRIGGER_CLASS}
                  aria-label={`${t("Theme")}: ${t(THEME_PREFERENCE_LABELS[themePreference])}`}
                >
                  {t(THEME_PREFERENCE_LABELS[themePreference])}
                  <Icon
                    name="ChevronDown"
                    className="size-3.5 text-muted-foreground"
                  />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className={SETTINGS_DROPDOWN_CONTENT_CLASS}
              >
                {THEME_PREFERENCE_OPTIONS.map((option) => (
                  <DropdownMenuItem
                    key={option.value}
                    role="menuitemradio"
                    aria-checked={themePreference === option.value}
                    onSelect={() => onThemePreferenceChange(option.value)}
                  >
                    {t(option.label)}
                    <Icon
                      name="Check"
                      className={cn(
                        "ml-auto",
                        themePreference !== option.value && "opacity-0",
                        COARSE_POINTER_ICON_SIZE_CLASS,
                      )}
                    />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </SettingsWithControl>

          <SettingsWithControl
            label="Palette"
            description={settingDescriptions.Palette}
          >
            <DropdownMenu
              onOpenChange={(open) => {
                if (open) {
                  paletteSelectedRef.current = false;
                  onAppearanceThemePrefetch([
                    ...builtInThemes.map((entry) => entry.id),
                    ...customThemes,
                    ...pluginThemes.map((theme) => theme.id),
                  ]);
                  return;
                }
                previewPalette(null);
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={SETTINGS_DROPDOWN_TRIGGER_CLASS}
                  aria-label={`${t("Palette")}: ${appPaletteLabel(appearance, pluginThemes)}`}
                  disabled={appearanceDisabled}
                >
                  <span className="min-w-0 truncate">
                    {appPaletteLabel(appearance, pluginThemes)}
                  </span>
                  <Icon
                    name="ChevronDown"
                    className="size-3.5 text-muted-foreground"
                  />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className={SETTINGS_DROPDOWN_CONTENT_CLASS}
              >
                {builtInThemes.map((entry) => (
                  <PaletteMenuItem
                    key={entry.id}
                    themeId={entry.id}
                    active={appearance.themeId === entry.id}
                    onPreview={previewPalette}
                    onSelect={selectPalette}
                  >
                    {entry.name}
                  </PaletteMenuItem>
                ))}
                {customThemes.map((name) => (
                  <PaletteMenuItem
                    key={`custom:${name}`}
                    themeId={name}
                    active={appearance.themeId === name}
                    onPreview={previewPalette}
                    onSelect={selectPalette}
                  >
                    {name}
                  </PaletteMenuItem>
                ))}
                {pluginThemes.map((theme) => (
                  <PaletteMenuItem
                    key={theme.id}
                    themeId={theme.id}
                    active={appearance.themeId === theme.id}
                    onPreview={previewPalette}
                    onSelect={selectPalette}
                  >
                    {theme.name}
                    <span className="text-muted-foreground">
                      ({theme.pluginId})
                    </span>
                  </PaletteMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onCreatePalette}>
                  <Icon
                    name="Plus"
                    className={COARSE_POINTER_ICON_SIZE_CLASS}
                  />
                  {t("Create")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SettingsWithControl>

          <DarkPaletteSetting
            customThemes={customThemes}
            pluginThemes={pluginThemes}
            disabled={appearanceDisabled}
          />
          <PaletteFileSetting
            appearance={appearance}
            customThemes={customThemes}
            pluginThemes={pluginThemes}
            disabled={appearanceDisabled}
            onActivate={selectPalette}
          />
          <FaviconColorSettingsControl
            disabled={appearanceDisabled}
            faviconColor={faviconColor}
            onFaviconColorChange={onFaviconColorChange}
          />
          <SplitDimmingSetting />
        </div>
      </SettingsSection>
      <SettingsSection title="Interface">
        <div className="space-y-5">
          <InterfaceLanguageSetting />
          <ChatWidthSetting />
          <ContrastSetting />
          <PanelAnimationSetting />
          <SidebarNavigationProviderSetting />
          <SidebarThreadListSetting />
          <SidebarAttentionSectionsSetting />
          <FeatureBadgeSetting />
          <CodeRendererSettings />
          <SidebarFooterSettings />
        </div>
      </SettingsSection>
      <SettingsSection title="Typography">
        <div className="space-y-5">
          <InterfaceFontSetting />
          <PromptFontSetting />
          <MonospaceFontSetting />
          <TerminalFontSizeSetting />
          <WrapCodeSetting />
          <FontSmoothingSetting />
        </div>
      </SettingsSection>
    </div>
  );
}

export function GeneralSettingsSection({
  terminalRenderer,
  onTerminalRendererChange,
  confirmThreadArchive,
  onConfirmThreadArchiveChange,
  keepHistoryAfterContextClear,
  onKeepHistoryAfterContextClearChange,
  toolTimelineDetail,
  onToolTimelineDetailChange,
  resumeThreadsAfterRestart,
  onResumeThreadsAfterRestartChange,
  desktopBrowserAvailable,
  generalSettingsDisabled,
  managedBranchPrefix,
  navigateToThreadAfterCreate,
  onManagedBranchPrefixChange,
  onNavigateToThreadAfterCreateChange,
  onOpenLinksInAppBrowserChange,
  onReplaySetupGuide,
  onRewriteLocalhostLinksChange,
  onFollowUpBehaviorChange,
  onTerminalCopyOnSelectChange,
  terminalCopyOnSelect,
  openLinksInAppBrowser,
  rewriteLocalhostLinks,
  followUpBehavior,
}: GeneralSettingsSectionProps) {
  const t = useSettingsTranslate();
  const localhostRewriteDescription = localhostLinkRewriteDescription(
    typeof window === "undefined" ? undefined : window.location.hostname,
    useLanguage(),
  );
  return (
    <>
      <SettingsSection title="Threads & editing">
        <div className="space-y-5">
          <SettingsWithControl
            label={NAVIGATE_TO_THREAD_AFTER_CREATE_SETTING_LABEL}
          >
            <Switch
              checked={navigateToThreadAfterCreate}
              onCheckedChange={onNavigateToThreadAfterCreateChange}
              aria-label={t(NAVIGATE_TO_THREAD_AFTER_CREATE_SETTING_LABEL)}
            />
          </SettingsWithControl>

          <SettingsWithControl
            label={FOLLOW_UP_BEHAVIOR_SETTING_LABEL}
            description={
              settingDescriptions["Default thread followup behavior"]
            }
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={SETTINGS_DROPDOWN_TRIGGER_CLASS}
                  disabled={generalSettingsDisabled}
                  aria-label={`${t(FOLLOW_UP_BEHAVIOR_SETTING_LABEL)}: ${t(followUpBehaviorLabel(followUpBehavior))}`}
                >
                  {t(followUpBehaviorLabel(followUpBehavior))}
                  <Icon
                    name="ChevronDown"
                    className="size-3.5 text-muted-foreground"
                  />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className={cn(SETTINGS_DROPDOWN_CONTENT_CLASS, "max-w-72")}
              >
                {FOLLOW_UP_BEHAVIOR_OPTIONS.map((option) => (
                  <DropdownMenuItem
                    key={option.label}
                    role="menuitemradio"
                    aria-checked={followUpBehavior === option.value}
                    className="items-start"
                    onSelect={() => onFollowUpBehaviorChange(option.value)}
                  >
                    <span className="min-w-0">
                      <span className="block">{t(option.label)}</span>
                      <span className="block text-2xs leading-snug text-subtle-foreground">
                        {t(option.description)}
                      </span>
                    </span>
                    <Icon
                      name="Check"
                      className={cn(
                        "ml-auto",
                        followUpBehavior !== option.value && "opacity-0",
                        COARSE_POINTER_ICON_SIZE_CLASS,
                      )}
                    />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </SettingsWithControl>

          <SettingsWithControl
            label="Thread archive confirmation"
            description={settingDescriptions["Thread archive confirmation"]}
          >
            <Switch
              checked={confirmThreadArchive}
              disabled={generalSettingsDisabled}
              onCheckedChange={onConfirmThreadArchiveChange}
              aria-label={t("Thread archive confirmation")}
            />
          </SettingsWithControl>

          <SnoozePresetsSetting disabled={generalSettingsDisabled} />

          <SettingsWithControl
            label="Show messages from before a context clear"
            description={
              settingDescriptions["Show messages from before a context clear"]
            }
          >
            <Switch
              checked={keepHistoryAfterContextClear}
              disabled={generalSettingsDisabled}
              onCheckedChange={onKeepHistoryAfterContextClearChange}
              aria-label={t("Show messages from before a context clear")}
            />
          </SettingsWithControl>

          <SettingsWithControl
            label="Resume interrupted threads after a restart"
            description={
              settingDescriptions["Resume interrupted threads after a restart"]
            }
          >
            <Switch
              checked={resumeThreadsAfterRestart}
              disabled={generalSettingsDisabled}
              onCheckedChange={onResumeThreadsAfterRestartChange}
              aria-label={t("Resume interrupted threads after a restart")}
            />
          </SettingsWithControl>

          <ToolTimelineSetting
            value={toolTimelineDetail}
            disabled={generalSettingsDisabled}
            onChange={onToolTimelineDetailChange}
          />

          <SettingsWithControl
            label="Setup guide"
            description={settingDescriptions["Setup guide"]}
          >
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={generalSettingsDisabled}
                onClick={onReplaySetupGuide}
              >
                {t("Show setup guide")}
              </Button>
              <InterfaceTourButton />
              <InterfaceTourButton tour="features" />
            </div>
          </SettingsWithControl>
        </div>
      </SettingsSection>
      <SettingsSection title="Links">
        <div className="space-y-5">
          {desktopBrowserAvailable ? (
            <SettingsWithControl
              label={IN_APP_BROWSER_LINK_SETTING_LABEL}
              description={
                settingDescriptions["Open links in the in-app browser"]
              }
            >
              <Switch
                checked={openLinksInAppBrowser}
                onCheckedChange={onOpenLinksInAppBrowserChange}
                aria-label={t(IN_APP_BROWSER_LINK_SETTING_LABEL)}
              />
            </SettingsWithControl>
          ) : null}

          {localhostRewriteDescription !== null ? (
            <SettingsWithControl
              label={REWRITE_LOCALHOST_LINKS_SETTING_LABEL}
              description={
                <span className="break-words [overflow-wrap:anywhere]">
                  {localhostRewriteDescription}
                </span>
              }
            >
              <Switch
                checked={rewriteLocalhostLinks}
                onCheckedChange={onRewriteLocalhostLinksChange}
                aria-label={t(REWRITE_LOCALHOST_LINKS_SETTING_LABEL)}
              />
            </SettingsWithControl>
          ) : null}
          <ApplicationLinkApprovalsSettings />
        </div>
      </SettingsSection>
      <SettingsSection title="Terminals" bodyClassName="space-y-5">
        {terminalRenderer !== undefined && (
          <ChoiceDropdownSetting
            label="Terminal renderer"
            triggerAriaLabel="Terminal renderer"
            description={settingDescriptions["Terminal renderer"]}
            options={Object.values(TERMINAL_RENDERERS)}
            selected={TERMINAL_RENDERERS[terminalRenderer]}
            onSelect={onTerminalRendererChange}
            disabled={generalSettingsDisabled}
          />
        )}
        <SettingsWithControl
          label="Copy on select"
          description={settingDescriptions["Copy on select"]}
        >
          <Switch
            checked={terminalCopyOnSelect}
            disabled={generalSettingsDisabled}
            onCheckedChange={onTerminalCopyOnSelectChange}
            aria-label={t("Copy on select")}
          />
        </SettingsWithControl>
      </SettingsSection>
      <SettingsSection title="Git">
        <div className="space-y-5">
          <ManagedBranchPrefixSetting
            value={managedBranchPrefix}
            disabled={generalSettingsDisabled}
            onChange={onManagedBranchPrefixChange}
          />
        </div>
      </SettingsSection>
    </>
  );
}

export function PrivacySettingsSection({
  disabled,
  enabled,
  onEnabledChange,
  streamerMode,
  onStreamerModeChange,
}: PrivacySettingsSectionProps) {
  const t = useSettingsTranslate();
  return (
    <SettingsSection title="Privacy & diagnostics">
      <div className="space-y-5">
        <SettingsWithControl
          label={STREAMER_MODE_SETTING_LABEL}
          description={settingDescriptions["Streamer mode"]}
        >
          <Switch
            checked={streamerMode}
            disabled={disabled}
            onCheckedChange={onStreamerModeChange}
            aria-label={t(STREAMER_MODE_SETTING_LABEL)}
          />
        </SettingsWithControl>

        <SettingsWithControl
          label={DIAGNOSTIC_EVENTS_SETTING_LABEL}
          description={settingDescriptions["Show diagnostic events"]}
        >
          <Switch
            checked={enabled}
            disabled={disabled}
            onCheckedChange={onEnabledChange}
            aria-label={t(DIAGNOSTIC_EVENTS_SETTING_LABEL)}
          />
        </SettingsWithControl>
      </div>
    </SettingsSection>
  );
}

export function ExperimentsSettingsSection({
  performanceDiagnosticsAvailable,
  disabled,
  experiments,
  onExperimentChange,
}: ExperimentsSettingsSectionProps) {
  return (
    <SettingsSection
      title="Experiments"
      description="Early features that are off by default. Opt in to try them."
    >
      <div className="space-y-5">
        {visibleExperimentKeys(performanceDiagnosticsAvailable).map(
          (experimentKey) => {
            const definition = EXPERIMENT_DEFINITIONS[experimentKey];
            return (
              <SettingsWithControl
                key={experimentKey}
                label={definition.label}
                description={definition.description}
              >
                <Switch
                  checked={experiments[experimentKey]}
                  disabled={disabled}
                  onCheckedChange={(enabled) =>
                    onExperimentChange(experimentKey, enabled)
                  }
                  aria-label={definition.label}
                />
              </SettingsWithControl>
            );
          },
        )}
      </div>
    </SettingsSection>
  );
}

export function SettingsView() {
  const navigate = useNavigate();
  const themePreference = useThemePreference();
  const systemConfigQuery = useSystemConfig();
  const { hasDaemon } = useHostDaemon();
  const { accessState, requestAccess } = useLocalHostDaemonAccess();
  const { workspaceOpenTargets } = useWorkspaceOpenTargets({
    enabled: hasDaemon,
  });
  const [directoryTargetId, setDirectoryTargetId] =
    useWorkspaceOpenTargetPreference(workspaceOpenTargets);
  const [fileTargetId, setFileTargetId] =
    useFileOpenTargetPreference(workspaceOpenTargets);
  const [openLinksInAppBrowser, setOpenLinksInAppBrowser] =
    useOpenLinksInAppBrowserPreference();
  const [rewriteLocalhostLinks, setRewriteLocalhostLinks] =
    useRewriteLocalhostLinksPreference();
  const [navigateToThreadAfterCreate, setNavigateToThreadAfterCreate] =
    useNavigateToThreadAfterCreatePreference();
  const [desktopBrowserAvailable] = useState(isDesktopBrowserAvailable);
  const experiments = systemConfigQuery.data?.experiments ?? defaultExperiments;
  const updateExperimentsMutation = useUpdateExperiments();
  const generalSettings =
    systemConfigQuery.data?.generalSettings ?? defaultAppSettings;
  const updateGeneralSettingsMutation = useUpdateGeneralSettings();
  const appearance = systemConfigQuery.data?.appearance ?? defaultAppTheme;
  const updateAppearanceMutation = useUpdateAppearance();
  const appThemePreview = useAppThemePreview();
  const location = useLocation();
  const { activePluginId, activeSection, hasUnknownSection } =
    useSettingsNavState();
  useRevealSettingsSearchTarget();
  if (hasUnknownSection) {
    return <Navigate to={SETTINGS_ROUTE_PATH} replace />;
  }

  if (activeSection === "plugins") {
    const pluginId = matchPath(SETTINGS_PLUGIN_ROUTE_PATH, location.pathname)
      ?.params.pluginId;
    return (
      <div className="-mx-4 -mt-4 flex min-h-0 flex-1 flex-col overflow-hidden md:-mx-5 md:-mt-5">
        {pluginId ? (
          <PluginDetailPaneView pluginId={pluginId} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col pt-4 md:pt-5">
            <PluginsOverview />
          </div>
        )}
      </div>
    );
  }

  let content: ReactNode = null;
  if (activePluginId !== null) {
    content = <PluginSettingsPage pluginId={activePluginId} />;
  } else if (activeSection === "providers") {
    content = (
      <ProvidersSettingsSection
        disabled={systemConfigQuery.data === undefined}
        generalSettings={generalSettings}
        onGeneralSettingsChange={(next) =>
          updateGeneralSettingsMutation.mutateAsync(next).catch(() => undefined)
        }
      />
    );
  } else if (activeSection === "ai-services") {
    content = (
      <AiServicesSettingsSection
        threadTitleInstructions={generalSettings.threadTitleInstructions}
        threadTitleInstructionsDisabled={systemConfigQuery.data === undefined}
        onThreadTitleInstructionsChange={async (instructions) => {
          await updateGeneralSettingsMutation.mutateAsync({
            threadTitleInstructions: instructions,
          });
        }}
      />
    );
  } else if (activeSection === "appearance") {
    content = (
      <AppearanceSettingsSection
        appearance={appearance}
        appearanceDisabled={
          systemConfigQuery.data === undefined ||
          updateAppearanceMutation.isPending
        }
        customThemes={systemConfigQuery.data?.customThemes ?? []}
        pluginThemes={systemConfigQuery.data?.pluginThemes ?? []}
        faviconColor={appearance.faviconColor}
        themePreference={themePreference}
        onAppearanceThemeChange={(themeId) =>
          updateAppearanceMutation.mutate(
            {
              themeId,
              faviconColor: appearance.faviconColor,
            },
            { onError: () => appThemePreview.previewTheme(null) },
          )
        }
        onAppearanceThemePrefetch={appThemePreview.prefetchThemes}
        onAppearanceThemePreview={appThemePreview.previewTheme}
        onCreatePalette={() =>
          void navigate(getRootComposeRoutePath(), {
            state: {
              focusPrompt: true,
              initialPrompt: CREATE_CUSTOM_PALETTE_PROMPT,
            },
          })
        }
        onFaviconColorChange={(faviconColor) =>
          updateAppearanceMutation.mutate({
            themeId: appearance.themeId,
            faviconColor,
          })
        }
        onThemePreferenceChange={setPreferredTheme}
      />
    );
  } else if (activeSection === "keyboard") {
    content = <KeyboardSettingsSection />;
  } else if (activeSection === "browser") {
    content = <BrowserSettingsSection />;
  } else if (activeSection === "files") {
    content = (
      <>
        <LocalOpenTargetSettingsSection
          accessState={accessState}
          directoryTargetId={directoryTargetId}
          fileTargetId={fileTargetId}
          hasDaemon={hasDaemon}
          onDirectoryTargetChange={setDirectoryTargetId}
          onFileTargetChange={setFileTargetId}
          onRequestAccess={requestAccess}
          targets={workspaceOpenTargets}
        />
        <FileOpenersSettingsSection />
      </>
    );
  } else if (activeSection === "projects") {
    content = <ProjectsSettingsSection />;
  } else if (activeSection === "machines") {
    content = (
      <>
        <MachinesSettingsSection />
        <MachineAccessSettings />
      </>
    );
  } else if (activeSection === "environment-variables") {
    content = <MachineEnvironmentSettings />;
  } else if (activeSection === "mobile") {
    content = <MobileAppSection />;
  } else if (activeSection === "remote-access") {
    content = <RemoteAccessSettingsSection />;
  } else if (activeSection === "experiments") {
    content = (
      <ExperimentsSettingsSection
        disabled={systemConfigQuery.data === undefined}
        experiments={experiments}
        performanceDiagnosticsAvailable={
          systemConfigQuery.data?.performanceDiagnosticsAvailable ?? false
        }
        onExperimentChange={(key, enabled) =>
          updateExperimentsMutation.mutate({ [key]: enabled })
        }
      />
    );
  } else if (activeSection === "archived") {
    content = <ArchivedThreadsSettingsSection />;
  } else {
    content = (
      <>
        <GeneralSettingsSection
          terminalRenderer={
            isGhosttyTerminalAvailable()
              ? generalSettings.terminalRenderer
              : undefined
          }
          onTerminalRendererChange={(terminalRenderer) =>
            updateGeneralSettingsMutation.mutate({ terminalRenderer })
          }
          confirmThreadArchive={generalSettings.confirmThreadArchive}
          onConfirmThreadArchiveChange={(enabled) =>
            updateGeneralSettingsMutation.mutate({
              confirmThreadArchive: enabled,
            })
          }
          keepHistoryAfterContextClear={
            generalSettings.keepHistoryAfterContextClear
          }
          onKeepHistoryAfterContextClearChange={(enabled) =>
            updateGeneralSettingsMutation.mutate({
              ...generalSettings,
              keepHistoryAfterContextClear: enabled,
            })
          }
          resumeThreadsAfterRestart={generalSettings.resumeThreadsAfterRestart}
          onResumeThreadsAfterRestartChange={(enabled) =>
            updateGeneralSettingsMutation.mutate({
              resumeThreadsAfterRestart: enabled,
            })
          }
          toolTimelineDetail={generalSettings.toolTimelineDetail}
          onToolTimelineDetailChange={(toolTimelineDetail) =>
            updateGeneralSettingsMutation.mutate({ toolTimelineDetail })
          }
          onReplaySetupGuide={() =>
            updateGeneralSettingsMutation.mutate({
              ...generalSettings,
              onboardingCompletedAt: null,
            })
          }
          desktopBrowserAvailable={desktopBrowserAvailable}
          generalSettingsDisabled={systemConfigQuery.data === undefined}
          managedBranchPrefix={generalSettings.managedBranchPrefix}
          onManagedBranchPrefixChange={async (prefix) => {
            await updateGeneralSettingsMutation.mutateAsync({
              managedBranchPrefix: prefix,
            });
          }}
          navigateToThreadAfterCreate={navigateToThreadAfterCreate}
          openLinksInAppBrowser={openLinksInAppBrowser}
          rewriteLocalhostLinks={rewriteLocalhostLinks}
          followUpBehavior={generalSettings.followUpBehavior}
          terminalCopyOnSelect={generalSettings.terminalCopyOnSelect}
          onTerminalCopyOnSelectChange={(enabled) =>
            updateGeneralSettingsMutation.mutate({
              ...generalSettings,
              terminalCopyOnSelect: enabled,
            })
          }
          onNavigateToThreadAfterCreateChange={setNavigateToThreadAfterCreate}
          onOpenLinksInAppBrowserChange={setOpenLinksInAppBrowser}
          onRewriteLocalhostLinksChange={setRewriteLocalhostLinks}
          onFollowUpBehaviorChange={(behavior) =>
            updateGeneralSettingsMutation.mutate({
              followUpBehavior: behavior,
            })
          }
        />
        <VoiceInputSettingsSection />
        <PrivacySettingsSection
          streamerMode={generalSettings.streamerMode}
          onStreamerModeChange={(enabled) =>
            updateGeneralSettingsMutation.mutate({
              streamerMode: enabled,
            })
          }
          enabled={generalSettings.showDiagnosticEvents}
          disabled={systemConfigQuery.data === undefined}
          onEnabledChange={(enabled) =>
            updateGeneralSettingsMutation.mutate({
              showDiagnosticEvents: enabled,
            })
          }
        />
      </>
    );
  }

  return (
    <PageShell contentClassName="pt-4 md:pt-5">
      <div className="mx-auto w-full max-w-3xl space-y-10">{content}</div>
    </PageShell>
  );
}
