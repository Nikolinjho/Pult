import { RemoteAccessSettingsSection } from "@/components/settings/RemoteAccessSettingsSection";
import { MobileAppSection } from "@/components/settings/MobileAppSection";
import { useEffect, useRef, useState } from "react";
import { Route, Routes, useNavigate } from "react-router-dom";
import {
  defaultAppTheme,
  defaultExperiments,
  type AppTheme,
  type ExperimentUpdates,
  defaultAppSettings,
  defaultToolTimelineDetail,
  type AppSettings,
  type FollowUpBehavior,
  type TerminalRenderer,
} from "@pult/domain";
import type {
  PultBrowserCodeRequest,
  PultBrowserLogin,
  PultBrowserLoginsState,
  PultDesktopBrowserLoginsApi,
} from "@pult/desktop-contract";
import type {
  WorkspaceOpenTarget,
  WorkspaceOpenTargetId,
} from "@pult/host-daemon-contract";
import { VoiceInputSettingsSectionContent } from "@/components/settings/VoiceInputSettingsSection";
import { AiServicesSettingsSection } from "@/components/settings/AiServicesSettingsSection";
import { BrowserLoginCodes } from "@/components/settings/BrowserLoginCodeDialog";
import { BrowserLoginForms } from "@/components/settings/BrowserLoginFormHost";
import { BrowserLoginsSection } from "@/components/settings/BrowserLoginsSection";
import { ArchivedThreadsSettingsSection } from "@/components/settings/ArchivedThreadsSettingsSection";
import { FileOpenersSettingsSection } from "@/components/settings/FileOpenersSettingsSection";
import { KeyboardSettingsSection } from "@/components/settings/KeyboardSettingsSection";
import { MachineEnvironmentSettings } from "@/components/settings/MachineEnvironmentSettings";
import { MachinesSettingsSection } from "@/components/settings/MachinesSettingsSection";
import { ProjectsSettingsSection } from "@/components/settings/ProjectsSettingsSection";
import {
  SettingsStoryChrome,
  type SettingsStoryRoute,
  useSettingsStoryRoute,
} from "../../.ladle/story-settings-chrome";
import { SettingsStoryFixtures } from "../../.ladle/settings-story-fixtures";
import type { ThemePreference } from "@/hooks/useTheme";
import type { AudioInputDeviceOption } from "@/hooks/useAudioInputDevices";
import { useAudioInputDevicePreferenceValue } from "@/lib/audio-input-device-preference";
import {
  SETTINGS_MACHINE_ROUTE_PATH,
  SETTINGS_PROJECT_ROUTE_PATH,
} from "@/lib/route-paths";
import {
  AppearanceSettingsSection,
  PrivacySettingsSection,
  ExperimentsSettingsSection,
  GeneralSettingsSection,
  LocalOpenTargetSettingsSection,
  type LocalOpenTargetSettingsSectionProps,
} from "./SettingsView";
import { MachineSettingsView } from "./MachineSettingsView";
import { ProjectDetailSettingsView } from "./ProjectDetailSettingsView";
import { ProvidersSettingsSection } from "@/components/settings/ProvidersSettingsSection";

export default {
  title: "settings/Settings",
};

type StoredTargetId = LocalOpenTargetSettingsSectionProps["directoryTargetId"];

const audioInputDevices: AudioInputDeviceOption[] = [
  { deviceId: "macbook-mic", label: "MacBook Pro Microphone" },
  { deviceId: "studio-mic", label: "Studio Display Microphone" },
];

const vscodeTarget: WorkspaceOpenTarget = {
  capabilities: {
    openDirectory: true,
    openFile: true,
    openFileAtLine: true,
  },
  id: "vscode",
  label: "VS Code",
};

const finderTarget: WorkspaceOpenTarget = {
  capabilities: {
    openDirectory: true,
    openFile: false,
    openFileAtLine: false,
  },
  id: "finder",
  label: "Finder",
};

const terminalTarget: WorkspaceOpenTarget = {
  capabilities: {
    openDirectory: true,
    openFile: false,
    openFileAtLine: false,
  },
  id: "terminal",
  label: "Terminal",
};

const defaultAppTarget: WorkspaceOpenTarget = {
  capabilities: {
    openDirectory: true,
    openFile: true,
    openFileAtLine: false,
  },
  id: "default-app",
  label: "Default App",
};

const connectedTargets: WorkspaceOpenTarget[] = [
  vscodeTarget,
  finderTarget,
  terminalTarget,
  defaultAppTarget,
];

function useSettingsStoryState() {
  const [themePreference, setThemePreference] =
    useState<ThemePreference>("system");
  const [appearance, setAppearance] = useState<AppTheme>({
    ...defaultAppTheme,
    faviconColor: "red",
  });
  const [navigateToThreadAfterCreate, setNavigateToThreadAfterCreate] =
    useState(false);
  const [openLinksInAppBrowser, setOpenLinksInAppBrowser] = useState(false);
  const [rewriteLocalhostLinks, setRewriteLocalhostLinks] = useState(true);
  const [followUpBehavior, setFollowUpBehavior] =
    useState<FollowUpBehavior>("queue");
  const [confirmThreadArchive, setConfirmThreadArchive] = useState(true);
  const [keepHistoryAfterContextClear, setKeepHistoryAfterContextClear] =
    useState(false);
  const [toolTimelineDetail, setToolTimelineDetail] = useState(
    defaultToolTimelineDetail,
  );
  const [streamerMode, setStreamerMode] = useState(false);
  const [managedBranchPrefix, setManagedBranchPrefix] = useState(
    defaultAppSettings.managedBranchPrefix,
  );
  const [showDiagnosticEvents, setShowDiagnosticEvents] = useState(false);
  const [directoryTargetId, setDirectoryTargetId] =
    useState<StoredTargetId>("finder");
  const [fileTargetId, setFileTargetId] =
    useState<StoredTargetId>("default-app");

  return {
    appearance,
    directoryTargetId,
    fileTargetId,
    managedBranchPrefix,
    navigateToThreadAfterCreate,
    openLinksInAppBrowser,
    rewriteLocalhostLinks,
    followUpBehavior,
    confirmThreadArchive,
    setConfirmThreadArchive,
    keepHistoryAfterContextClear,
    setKeepHistoryAfterContextClear,
    toolTimelineDetail,
    setToolTimelineDetail,
    streamerMode,
    showDiagnosticEvents,
    setAppearance,
    setDirectoryTargetId,
    setFileTargetId,
    setManagedBranchPrefix,
    setNavigateToThreadAfterCreate,
    setOpenLinksInAppBrowser,
    setRewriteLocalhostLinks,
    setFollowUpBehavior,
    setStreamerMode,
    setShowDiagnosticEvents,
    setThemePreference,
    themePreference,
  };
}

function VoiceInputStory() {
  const preferredDeviceId = useAudioInputDevicePreferenceValue();

  return (
    <VoiceInputSettingsSectionContent
      devices={audioInputDevices}
      errorMessage={null}
      isLoading={false}
      isSupported={true}
      onRefresh={() => undefined}
      preferredDeviceId={preferredDeviceId}
    />
  );
}

function GeneralSettingsStory({
  desktopBrowserAvailable = false,
}: {
  desktopBrowserAvailable?: boolean;
}) {
  const state = useSettingsStoryState();
  const [resumeThreadsAfterRestart, setResumeThreadsAfterRestart] =
    useState(false);
  const [terminalCopyOnSelect, setTerminalCopyOnSelect] = useState(true);
  const [terminalRenderer, setTerminalRenderer] = useState<TerminalRenderer>(
    defaultAppSettings.terminalRenderer,
  );

  return (
    <>
      <GeneralSettingsSection
        terminalRenderer={terminalRenderer}
        onTerminalRendererChange={setTerminalRenderer}
        resumeThreadsAfterRestart={resumeThreadsAfterRestart}
        onResumeThreadsAfterRestartChange={setResumeThreadsAfterRestart}
        confirmThreadArchive={state.confirmThreadArchive}
        onConfirmThreadArchiveChange={state.setConfirmThreadArchive}
        keepHistoryAfterContextClear={state.keepHistoryAfterContextClear}
        onKeepHistoryAfterContextClearChange={
          state.setKeepHistoryAfterContextClear
        }
        toolTimelineDetail={state.toolTimelineDetail}
        onToolTimelineDetailChange={state.setToolTimelineDetail}
        desktopBrowserAvailable={desktopBrowserAvailable}
        generalSettingsDisabled={false}
        terminalCopyOnSelect={terminalCopyOnSelect}
        onTerminalCopyOnSelectChange={setTerminalCopyOnSelect}
        managedBranchPrefix={state.managedBranchPrefix}
        onManagedBranchPrefixChange={state.setManagedBranchPrefix}
        navigateToThreadAfterCreate={state.navigateToThreadAfterCreate}
        onNavigateToThreadAfterCreateChange={
          state.setNavigateToThreadAfterCreate
        }
        onOpenLinksInAppBrowserChange={state.setOpenLinksInAppBrowser}
        onReplaySetupGuide={() => {}}
        onRewriteLocalhostLinksChange={state.setRewriteLocalhostLinks}
        onFollowUpBehaviorChange={state.setFollowUpBehavior}
        openLinksInAppBrowser={state.openLinksInAppBrowser}
        rewriteLocalhostLinks={state.rewriteLocalhostLinks}
        followUpBehavior={state.followUpBehavior}
      />
      <VoiceInputStory />
      <PrivacySettingsSection
        onStreamerModeChange={state.setStreamerMode}
        streamerMode={state.streamerMode}
        disabled={false}
        enabled={state.showDiagnosticEvents}
        onEnabledChange={state.setShowDiagnosticEvents}
      />
    </>
  );
}

function AppearanceSettingsStory() {
  const state = useSettingsStoryState();

  return (
    <AppearanceSettingsSection
      appearance={state.appearance}
      appearanceDisabled={false}
      customThemes={["Monochrome Lab", "Low Contrast"]}
      pluginThemes={[]}
      faviconColor={state.appearance.faviconColor}
      onAppearanceThemeChange={(themeId) =>
        state.setAppearance((current) => ({ ...current, themeId }))
      }
      onAppearanceThemePrefetch={() => undefined}
      onAppearanceThemePreview={() => undefined}
      onCreatePalette={() => undefined}
      onFaviconColorChange={(faviconColor) =>
        state.setAppearance((current) => ({ ...current, faviconColor }))
      }
      onThemePreferenceChange={state.setThemePreference}
      themePreference={state.themePreference}
    />
  );
}

function FilePreferencesStory() {
  const state = useSettingsStoryState();

  function handleDirectoryTargetChange(targetId: WorkspaceOpenTargetId): void {
    state.setDirectoryTargetId(targetId);
  }

  function handleFileTargetChange(targetId: WorkspaceOpenTargetId): void {
    state.setFileTargetId(targetId);
  }

  return (
    <>
      <LocalOpenTargetSettingsSection
        accessState="available"
        directoryTargetId={state.directoryTargetId}
        fileTargetId={state.fileTargetId}
        hasDaemon={true}
        onDirectoryTargetChange={handleDirectoryTargetChange}
        onFileTargetChange={handleFileTargetChange}
        onRequestAccess={async () => true}
        targets={connectedTargets}
      />
      <FileOpenersSettingsSection />
    </>
  );
}

function ExperimentsStory() {
  const [overrides, setOverrides] = useState<ExperimentUpdates>({});

  return (
    <ExperimentsSettingsSection
      disabled={false}
      experiments={{
        ...defaultExperiments,
        ...overrides,
      }}
      performanceDiagnosticsAvailable={true}
      onExperimentChange={(key, enabled) =>
        setOverrides((current) => ({ ...current, [key]: enabled }))
      }
    />
  );
}

function ProvidersSettingsStory() {
  const [generalSettings, setGeneralSettings] =
    useState<AppSettings>(defaultAppSettings);
  return (
    <ProvidersSettingsSection
      disabled={false}
      generalSettings={generalSettings}
      onGeneralSettingsChange={(patch) =>
        setGeneralSettings((current) => ({ ...current, ...patch }))
      }
    />
  );
}

const STORY_CODE = "246802";
const STORY_CODE_CHECK_MS = 1_200;
const browserLoginListeners = new Set<
  (state: PultBrowserLoginsState) => void
>();
let browserLoginsState: PultBrowserLoginsState = {
  persistSessions: true,
  codeRequests: [],
  logins: [
    {
      id: "wiki",
      origin: "https://wiki.example.test",
      loginUrl: "https://wiki.example.test/login",
      allowHttp: false,
      enabled: true,
      status: { state: "needs-user", at: 1, reason: "extra-step" },
      username: "robin",
      signingIn: false,
    },
  ],
};

function updateBrowserLogins(
  codeState: PultBrowserCodeRequest["state"] | null,
  status: PultBrowserLogin["status"],
) {
  browserLoginsState = {
    ...browserLoginsState,
    logins: browserLoginsState.logins.map((login) => ({
      ...login,
      status,
      signingIn: codeState !== null,
    })),
    codeRequests: browserLoginsState.logins.flatMap(
      ({ id, loginUrl, username }) =>
        codeState === null || username === null
          ? []
          : [{ id, loginId: id, loginUrl, username, state: codeState }],
    ),
  };
  for (const listener of browserLoginListeners) listener(browserLoginsState);
}

const browserLogins: PultDesktopBrowserLoginsApi = {
  get: async () => browserLoginsState,
  findInKeychain: async (loginUrl) => {
    const { host } = new URL(loginUrl);
    return host.startsWith("ci.") ? { name: host, username: "robin" } : null;
  },
  save: async () => ({ ok: true }),
  signInOnce: async () => ({ ok: false, reason: "rejected" }),
  stopOffering: async () => {},
  setEnabled: async () => {},
  remove: async () => {},
  retry: () =>
    new Promise((resolve) => {
      const settle = ({ logins }: PultBrowserLoginsState) => {
        if (logins.some((login) => login.signingIn)) return;
        browserLoginListeners.delete(settle);
        resolve(
          logins.some((login) => login.status.state === "signed-in")
            ? "signed-in"
            : "needs-user",
        );
      };
      browserLoginListeners.add(settle);
      updateBrowserLogins("waiting", { state: "never" });
    }),
  signInManually: async () => {},
  enterCode: async (_requestId, code) => {
    updateBrowserLogins("checking", { state: "never" });
    window.setTimeout(() => {
      if (code === STORY_CODE)
        updateBrowserLogins(null, { state: "signed-in", at: Date.now() });
      else updateBrowserLogins("rejected", { state: "never" });
    }, STORY_CODE_CHECK_MS);
  },
  cancelCode: async () =>
    updateBrowserLogins(null, {
      state: "needs-user",
      at: Date.now(),
      reason: "extra-step",
    }),
  setPersistSessions: async () => {},
  onChanged: (listener) => {
    browserLoginListeners.add(listener);
    return () => browserLoginListeners.delete(listener);
  },
  onOpenForm: () => () => {},
  onSignInForm: (listener) => {
    const offer = (event: Event) => {
      if (event instanceof CustomEvent) listener(String(event.detail));
    };
    window.addEventListener("story-sign-in-form", offer);
    return () => window.removeEventListener("story-sign-in-form", offer);
  },
};

function SettingsStoryContent({ route }: { route: SettingsStoryRoute }) {
  if (route.kind === "machine") {
    return (
      <Routes>
        <Route
          path={SETTINGS_MACHINE_ROUTE_PATH}
          element={<MachineSettingsView />}
        />
      </Routes>
    );
  }
  if (route.kind === "project") {
    return (
      <Routes>
        <Route
          path={SETTINGS_PROJECT_ROUTE_PATH}
          element={<ProjectDetailSettingsView />}
        />
      </Routes>
    );
  }

  switch (route.id) {
    case "providers":
      return <ProvidersSettingsStory />;
    case "ai-services":
      return (
        <AiServicesSettingsSection
          threadTitleInstructions=""
          threadTitleInstructionsDisabled={false}
          onThreadTitleInstructionsChange={() => undefined}
        />
      );
    case "appearance":
      return <AppearanceSettingsStory />;
    case "keyboard":
      return <KeyboardSettingsSection />;
    case "browser":
      return (
        <>
          <BrowserLoginsSection logins={browserLogins} />
          <BrowserLoginForms logins={browserLogins} />
          <BrowserLoginCodes logins={browserLogins} />
        </>
      );
    case "files":
      return <FilePreferencesStory />;
    case "projects":
      return <ProjectsSettingsSection />;
    case "machines":
      return <MachinesSettingsSection />;
    case "environment-variables":
      return <MachineEnvironmentSettings />;
    case "mobile":
      return <MobileAppSection />;
    case "remote-access":
      return <RemoteAccessSettingsSection />;
    case "experiments":
      return <ExperimentsStory />;
    case "archived":
      return <ArchivedThreadsSettingsSection />;
    case "general":
      return (
        <>
          <GeneralSettingsStory desktopBrowserAvailable />
        </>
      );
  }
}

export function FullPage() {
  const navigate = useNavigate();
  const route = useSettingsStoryRoute();
  const initializedFromStoryPath = useRef(false);
  useEffect(() => {
    if (initializedFromStoryPath.current) return;
    initializedFromStoryPath.current = true;
    const storyPath =
      new URLSearchParams(window.location.hash.slice(1)).get("settingsPath") ??
      new URLSearchParams(window.location.search).get("settingsPath");
    if (storyPath?.startsWith("/settings") === true) {
      void navigate(storyPath, { replace: true });
    }
  }, [navigate]);

  return (
    <SettingsStoryFixtures>
      <SettingsStoryChrome contentOwnsPageShell={route.kind !== "section"}>
        <SettingsStoryContent route={route} />
      </SettingsStoryChrome>
    </SettingsStoryFixtures>
  );
}
