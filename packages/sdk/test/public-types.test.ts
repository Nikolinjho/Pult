import { describe, expectTypeOf, it } from "vitest";
import type {
  PultRealtime as RootPultRealtime,
  PultSdk as RootPultSdk,
  PultRealtimeConnectionEvent as RootRealtimeConnection,
  FileReadResult as RootFileRead,
  GuideRenderResult as RootGuideRender,
  HostGetResult as RootHostGet,
  PluginListResult as RootPluginList,
  PluginGetSourceResult as RootPluginGetSource,
  PluginApplyUpdateResult as RootPluginApplyUpdate,
  PluginCatalogStatusResult as RootPluginCatalogStatus,
  PermissionMode as RootPermissionMode,
  ProjectAttachmentUploadResult as RootProjectAttachmentUpload,
  ProjectFileContentResult as RootProjectFileContent,
  ProjectGetResult as RootProjectGet,
  ProjectWorkspaceRoutingArgs as RootProjectWorkspaceRoutingArgs,
  ProviderListArgs as RootProviderListArgs,
  ProviderListResult as RootProviderList,
  ProviderModelsArgs as RootProviderModelsArgs,
  StatusResult as RootStatus,
  SystemVersionResult as RootSystemVersion,
  TerminalCreateArgs as RootTerminalCreateArgs,
  TerminalListResult as RootTerminalListResult,
  ThemeCatalogResult as RootThemeCatalog,
  ThemeSetInput as RootThemeSetInput,
  ThreadSectionListResult as RootThreadSectionList,
  ThreadSpawnResult as RootThreadSpawn,
} from "@pult/sdk";
import type {
  PultSdk as BrowserPultSdk,
  BrowserPultSdk as BrowserRuntimePultSdk,
  PultRealtimeConnectionEvent as BrowserRealtimeConnection,
  FileReadResult as BrowserFileRead,
  GuideRenderResult as BrowserGuideRender,
  HostGetResult as BrowserHostGet,
  PluginListResult as BrowserPluginList,
  PluginGetSourceResult as BrowserPluginGetSource,
  PluginApplyUpdateResult as BrowserPluginApplyUpdate,
  PluginCatalogStatusResult as BrowserPluginCatalogStatus,
  ProjectAttachmentUploadResult as BrowserProjectAttachmentUpload,
  ProjectFileContentResult as BrowserProjectFileContent,
  ProjectGetResult as BrowserProjectGet,
  ProjectWorkspaceRoutingArgs as BrowserProjectWorkspaceRoutingArgs,
  ProviderListArgs as BrowserProviderListArgs,
  ProviderListResult as BrowserProviderList,
  ProviderModelsArgs as BrowserProviderModelsArgs,
  StatusResult as BrowserStatus,
  SystemVersionResult as BrowserSystemVersion,
  TerminalCreateArgs as BrowserTerminalCreateArgs,
  TerminalListResult as BrowserTerminalListResult,
  ThemeCatalogResult as BrowserThemeCatalog,
  ThemeSetInput as BrowserThemeSetInput,
  ThreadSectionListResult as BrowserThreadSectionList,
  ThreadSpawnResult as BrowserThreadSpawn,
  createBrowserPultSdk,
} from "@pult/sdk/browser";
import type {
  PultSdk as CorePultSdk,
  PultRealtimeConnectionEvent as CoreRealtimeConnection,
  FileReadResult as CoreFileRead,
  GuideRenderResult as CoreGuideRender,
  HostGetResult as CoreHostGet,
  PluginListResult as CorePluginList,
  PluginGetSourceResult as CorePluginGetSource,
  PluginApplyUpdateResult as CorePluginApplyUpdate,
  PluginCatalogStatusResult as CorePluginCatalogStatus,
  ProjectAttachmentUploadResult as CoreProjectAttachmentUpload,
  ProjectFileContentResult as CoreProjectFileContent,
  ProjectGetResult as CoreProjectGet,
  ProjectWorkspaceRoutingArgs as CoreProjectWorkspaceRoutingArgs,
  ProviderListArgs as CoreProviderListArgs,
  ProviderListResult as CoreProviderList,
  ProviderModelsArgs as CoreProviderModelsArgs,
  StatusResult as CoreStatus,
  SystemVersionResult as CoreSystemVersion,
  TerminalCreateArgs as CoreTerminalCreateArgs,
  TerminalListResult as CoreTerminalListResult,
  ThemeCatalogResult as CoreThemeCatalog,
  ThemeSetInput as CoreThemeSetInput,
  ThreadSectionListResult as CoreThreadSectionList,
  ThreadSpawnResult as CoreThreadSpawn,
} from "@pult/sdk/core";
import type {
  PultSdk as NodePultSdk,
  PultRealtimeConnectionEvent as NodeRealtimeConnection,
  FileReadResult as NodeFileRead,
  GuideRenderResult as NodeGuideRender,
  HostGetResult as NodeHostGet,
  PluginListResult as NodePluginList,
  PluginGetSourceResult as NodePluginGetSource,
  PluginApplyUpdateResult as NodePluginApplyUpdate,
  PluginCatalogStatusResult as NodePluginCatalogStatus,
  ProjectAttachmentUploadResult as NodeProjectAttachmentUpload,
  ProjectFileContentResult as NodeProjectFileContent,
  ProjectGetResult as NodeProjectGet,
  ProjectWorkspaceRoutingArgs as NodeProjectWorkspaceRoutingArgs,
  ProviderListArgs as NodeProviderListArgs,
  ProviderListResult as NodeProviderList,
  ProviderModelsArgs as NodeProviderModelsArgs,
  StatusResult as NodeStatus,
  SystemVersionResult as NodeSystemVersion,
  TerminalCreateArgs as NodeTerminalCreateArgs,
  TerminalListResult as NodeTerminalListResult,
  ThemeCatalogResult as NodeThemeCatalog,
  ThemeSetInput as NodeThemeSetInput,
  ThreadSectionListResult as NodeThreadSectionList,
  ThreadSpawnResult as NodeThreadSpawn,
} from "@pult/sdk/node";

interface RootSurface {
  fileRead: RootFileRead;
  guideRender: RootGuideRender;
  hostGet: RootHostGet;
  pluginList: RootPluginList;
  pluginGetSource: RootPluginGetSource;
  pluginApplyUpdate: RootPluginApplyUpdate;
  pluginCatalogStatus: RootPluginCatalogStatus;
  projectAttachmentUpload: RootProjectAttachmentUpload;
  projectFileContent: RootProjectFileContent;
  projectGet: RootProjectGet;
  projectWorkspaceRoutingArgs: RootProjectWorkspaceRoutingArgs;
  providerList: RootProviderList;
  providerListArgs: RootProviderListArgs;
  providerModelsArgs: RootProviderModelsArgs;
  realtimeConnection: RootRealtimeConnection;
  status: RootStatus;
  systemVersion: RootSystemVersion;
  terminalCreateArgs: RootTerminalCreateArgs;
  terminalList: RootTerminalListResult;
  themeCatalog: RootThemeCatalog;
  themeSetInput: RootThemeSetInput;
  threadSectionList: RootThreadSectionList;
  threadSpawn: RootThreadSpawn;
}

interface BrowserSurface {
  fileRead: BrowserFileRead;
  guideRender: BrowserGuideRender;
  hostGet: BrowserHostGet;
  pluginList: BrowserPluginList;
  pluginGetSource: BrowserPluginGetSource;
  pluginApplyUpdate: BrowserPluginApplyUpdate;
  pluginCatalogStatus: BrowserPluginCatalogStatus;
  projectAttachmentUpload: BrowserProjectAttachmentUpload;
  projectFileContent: BrowserProjectFileContent;
  projectGet: BrowserProjectGet;
  projectWorkspaceRoutingArgs: BrowserProjectWorkspaceRoutingArgs;
  providerList: BrowserProviderList;
  providerListArgs: BrowserProviderListArgs;
  providerModelsArgs: BrowserProviderModelsArgs;
  realtimeConnection: BrowserRealtimeConnection;
  status: BrowserStatus;
  systemVersion: BrowserSystemVersion;
  terminalCreateArgs: BrowserTerminalCreateArgs;
  terminalList: BrowserTerminalListResult;
  themeCatalog: BrowserThemeCatalog;
  themeSetInput: BrowserThemeSetInput;
  threadSectionList: BrowserThreadSectionList;
  threadSpawn: BrowserThreadSpawn;
}

interface CoreSurface {
  fileRead: CoreFileRead;
  guideRender: CoreGuideRender;
  hostGet: CoreHostGet;
  pluginList: CorePluginList;
  pluginGetSource: CorePluginGetSource;
  pluginApplyUpdate: CorePluginApplyUpdate;
  pluginCatalogStatus: CorePluginCatalogStatus;
  projectAttachmentUpload: CoreProjectAttachmentUpload;
  projectFileContent: CoreProjectFileContent;
  projectGet: CoreProjectGet;
  projectWorkspaceRoutingArgs: CoreProjectWorkspaceRoutingArgs;
  providerList: CoreProviderList;
  providerListArgs: CoreProviderListArgs;
  providerModelsArgs: CoreProviderModelsArgs;
  realtimeConnection: CoreRealtimeConnection;
  status: CoreStatus;
  systemVersion: CoreSystemVersion;
  terminalCreateArgs: CoreTerminalCreateArgs;
  terminalList: CoreTerminalListResult;
  themeCatalog: CoreThemeCatalog;
  themeSetInput: CoreThemeSetInput;
  threadSectionList: CoreThreadSectionList;
  threadSpawn: CoreThreadSpawn;
}

interface NodeSurface {
  fileRead: NodeFileRead;
  guideRender: NodeGuideRender;
  hostGet: NodeHostGet;
  pluginList: NodePluginList;
  pluginGetSource: NodePluginGetSource;
  pluginApplyUpdate: NodePluginApplyUpdate;
  pluginCatalogStatus: NodePluginCatalogStatus;
  projectAttachmentUpload: NodeProjectAttachmentUpload;
  projectFileContent: NodeProjectFileContent;
  projectGet: NodeProjectGet;
  projectWorkspaceRoutingArgs: NodeProjectWorkspaceRoutingArgs;
  providerList: NodeProviderList;
  providerListArgs: NodeProviderListArgs;
  providerModelsArgs: NodeProviderModelsArgs;
  realtimeConnection: NodeRealtimeConnection;
  status: NodeStatus;
  systemVersion: NodeSystemVersion;
  terminalCreateArgs: NodeTerminalCreateArgs;
  terminalList: NodeTerminalListResult;
  themeCatalog: NodeThemeCatalog;
  themeSetInput: NodeThemeSetInput;
  threadSectionList: NodeThreadSectionList;
  threadSpawn: NodeThreadSpawn;
}

type ExpectedPultSdkKey =
  | "experimental_desktopBrowsers"
  | "experimental_promptHistory"
  | "experimental_server"
  | "environments"
  | "files"
  | "guide"
  | "hosts"
  | "plugins"
  | "projects"
  | "providers"
  | "remoteAccess"
  | "skills"
  | "status"
  | "subscribe"
  | "system"
  | "terminals"
  | "theme"
  | "threadSections"
  | "threads";

type ExpectedRealtimeKey = "subscribe";

type ExpectedEnvironmentsKey =
  | "experimental_cleanup"
  | "experimental_create"
  | "archiveThreads"
  | "commit"
  | "delete"
  | "list"
  | "listProviders"
  | "get"
  | "paths"
  | "update";

type ExpectedFilesKey =
  | "createPreview"
  | "list"
  | "listPaths"
  | "mkdir"
  | "move"
  | "read"
  | "remove"
  | "write";

type ExpectedGuideKey = "render";

type ExpectedHostsKey =
  | "cloneDefaultPath"
  | "experimental_create"
  | "experimental_getEnrollmentCommand"
  | "experimental_reconnect"
  | "createJoinCode"
  | "delete"
  | "experimental_deleteOldServerCopy"
  | "directory"
  | "experimental_discoverRepos"
  | "get"
  | "installProviderCli"
  | "experimental_startProviderCliInstall"
  | "experimental_providerCliInstallJobs"
  | "list"
  | "experimental_listProviders"
  | "pathsExist"
  | "pickFolder"
  | "providerCliStatus"
  | "experimental_resume"
  | "experimental_retryCleanup"
  | "retryUpdate"
  | "experimental_suspend"
  | "experimental_reconcile"
  | "update";

type ExpectedPluginsKey =
  | "experimental_discoverRpc"
  | "experimental_getSafeMode"
  | "experimental_setSafeMode"
  | "experimental_pruneCache"
  | "applyUpdate"
  | "experimental_startUpdate"
  | "experimental_updateJobs"
  | "callRpc"
  | "catalog"
  | "checkUpdates"
  | "disable"
  | "enable"
  | "getSettings"
  | "getSource"
  | "install"
  | "installJobs"
  | "list"
  | "listUpdateResults"
  | "marketplaces"
  | "reload"
  | "remove"
  | "startInstall"
  | "token"
  | "updateSettings";

type ExpectedPluginCatalogKey =
  "install" | "installPlan" | "search" | "startInstall" | "status";

type ExpectedPluginMarketplacesKey =
  "add" | "list" | "refresh" | "remove" | "setEnabled";

type ExpectedPluginInstallJobsKey = "cancel" | "get" | "list";

type ExpectedExperimentalPromptHistoryKey = "list";

type ExpectedProjectsKey =
  | "machineEnvironment"
  | "replaceMachineEnvironment"
  | "setMachineEnvironmentVariable"
  | "deleteMachineEnvironmentVariable"
  | "attachments"
  | "branches"
  | "commands"
  | "create"
  | "defaultExecutionOptions"
  | "delete"
  | "fileContent"
  | "files"
  | "get"
  | "git"
  | "list"
  | "paths"
  | "promptHistory"
  | "reorder"
  | "sidebarBootstrap"
  | "sources"
  | "update";

type ExpectedProjectSourcesKey = "add" | "delete" | "update";
type ExpectedProjectGitKey =
  | "defaultBranchStatus"
  | "defaultBranchStatuses"
  | "pullDefaultBranch"
  | "resolveRepository"
  | "settings"
  | "updateSettings";
type ExpectedProjectAttachmentsKey = "copy" | "read" | "upload";

type ExpectedProvidersKey = "catalog" | "list" | "models" | "setEnabled";

type ExpectedStatusKey = "get";

type ExpectedSystemKey =
  | "acknowledgeAppUpdate"
  | "experimental_features"
  | "appUpdate"
  | "applyAppUpdate"
  | "setMachineEnvironmentVariable"
  | "deleteMachineEnvironmentVariable"
  | "machineEnvironment"
  | "replaceMachineEnvironment"
  | "aiServices"
  | "attention"
  | "cliSkillsStatus"
  | "config"
  | "executionOptions"
  | "installCliSkills"
  | "experimental_cancelScheduledAppUpdate"
  | "experimental_setAppUpdateAuto"
  | "experimental_cliCommand"
  | "experimental_installCliCommand"
  | "experimental_recordTelemetryEvent"
  | "experimental_removeCliCommand"
  | "experimental_scheduleAppUpdate"
  | "reloadConfig"
  | "setAiServiceSelection"
  | "testAiService"
  | "transcribeVoice"
  | "uiPreferences"
  | "updateExperiments"
  | "updateGeneralSettings"
  | "updateKeyboardSettings"
  | "providerStates"
  | "usageLimits"
  | "experimental_usageReport"
  | "version";

type ExpectedSystemUiPreferencesKey = "list" | "reset" | "set";

type ExpectedSystemFeaturesKey = "list" | "setExplored";

type ExpectedThemeKey = "catalog" | "create" | "get" | "resolve" | "set";

type ExpectedThreadSectionsKey = "create" | "delete" | "list" | "update";

type ExpectedThreadsKey =
  | "experimental_listAncestors"
  | "experimental_semanticIndexStatus"
  | "experimental_semanticSearch"
  | "experimental_listDescendants"
  | "experimental_listCascade"
  | "experimental_listPluginMetadata"
  | "experimental_headState"
  | "experimental_handoff"
  | "experimental_previewHandoff"
  | "experimental_regenerateTitle"
  | "getPluginMetadata"
  | "updatePluginMetadata"
  | "context"
  | "archive"
  | "archiveAll"
  | "cancelDeletion"
  | "cancelPlan"
  | "childSummary"
  | "clearContext"
  | "clearGoal"
  | "compact"
  | "conversationOutline"
  | "count"
  | "defaultExecutionOptions"
  | "delete"
  | "editMessage"
  | "experimental_fileSteps"
  | "experimental_restoreFiles"
  | "events"
  | "fork"
  | "get"
  | "interactions"
  | "list"
  | "listRunning"
  | "markRead"
  | "markUnread"
  | "message"
  | "open"
  | "output"
  | "paneAction"
  | "pendingDeletion"
  | "pin"
  | "promptHistory"
  | "queue"
  | "queuedMessages"
  | "reorderPinned"
  | "resolveMentions"
  | "restoreEnvironment"
  | "scheduleDeletion"
  | "retry"
  | "search"
  | "send"
  | "snooze"
  | "spawn"
  | "stop"
  | "storageFiles"
  | "storageLocation"
  | "storagePaths"
  | "tabs"
  | "timeline"
  | "timelineTurnSummaryDetails"
  | "touchedPaths"
  | "unarchive"
  | "unpin"
  | "unsnooze"
  | "update"
  | "wait"
  | "workspaceFolders";

type ExpectedThreadEventsKey = "list" | "wait";
/**
 * The cross-thread queue area answers exactly one question — what is queued
 * right now — so it has exactly one method. A row's own operations (send-now,
 * edit, reorder, delete) live on `queuedMessages`.
 */
type ExpectedThreadQueueKey = "list";
type ExpectedThreadInteractionsKey =
  "cancel" | "get" | "list" | "resolve" | "respond";
type ExpectedThreadQueuedMessagesKey =
  | "create"
  | "delete"
  | "experimental_holdForEdit"
  | "experimental_releaseEditHold"
  | "list"
  | "reorder"
  | "send"
  | "setGroupBoundary"
  | "update";
type ExpectedThreadTabsKey = "get" | "update";
type ExpectedTerminalsKey =
  | "close"
  | "create"
  | "get"
  | "input"
  | "list"
  | "output"
  | "rename"
  | "restart"
  | "resize";

describe("SDK public type entrypoints", () => {
  it("export the same transport-independent DTO surface", () => {
    expectTypeOf<BrowserSurface>().toEqualTypeOf<RootSurface>();
    expectTypeOf<CoreSurface>().toEqualTypeOf<RootSurface>();
    expectTypeOf<NodeSurface>().toEqualTypeOf<RootSurface>();
  });

  it("preserves the complete SDK surface at every entrypoint", () => {
    expectTypeOf<keyof RootPultSdk>().toEqualTypeOf<ExpectedPultSdkKey>();
    expectTypeOf<BrowserPultSdk>().toEqualTypeOf<RootPultSdk>();
    expectTypeOf<CorePultSdk>().toEqualTypeOf<RootPultSdk>();
    expectTypeOf<NodePultSdk>().toEqualTypeOf<RootPultSdk>();
  });

  it("keeps the local guide area off the browser SDK instance", () => {
    expectTypeOf<keyof BrowserRuntimePultSdk>().toEqualTypeOf<
      Exclude<ExpectedPultSdkKey, "guide">
    >();
    expectTypeOf<
      ReturnType<typeof createBrowserPultSdk>
    >().toEqualTypeOf<BrowserRuntimePultSdk>();
  });

  it("exports only the public permission presets", () => {
    expectTypeOf<RootPermissionMode>().toEqualTypeOf<
      "accept-edits" | "auto" | "full"
    >();
  });

  it("makes provider host selectors mutually exclusive", () => {
    expectTypeOf<{
      environmentId: string;
      hostId: string;
    }>().not.toMatchTypeOf<RootProviderListArgs>();
    expectTypeOf<{ hostId: string }>().toMatchTypeOf<RootProviderModelsArgs>();
    expectTypeOf<{
      environmentId: string;
    }>().toMatchTypeOf<RootProviderModelsArgs>();
  });

  it("makes project workspace selectors mutually exclusive", () => {
    expectTypeOf<{
      environmentId: string;
      hostId: string;
    }>().not.toMatchTypeOf<RootProjectWorkspaceRoutingArgs>();
    expectTypeOf<{
      hostId: string;
    }>().toMatchTypeOf<RootProjectWorkspaceRoutingArgs>();
    expectTypeOf<{
      environmentId: string;
    }>().toMatchTypeOf<RootProjectWorkspaceRoutingArgs>();
  });

  it("uses explicit mutually exclusive terminal scopes", () => {
    expectTypeOf<{
      cols: number;
      rows: number;
      scope: {
        kind: "thread";
        threadId: string;
        environmentId: string;
      };
    }>().not.toMatchTypeOf<RootTerminalCreateArgs>();
    expectTypeOf<{
      cols: number;
      rows: number;
      scope: { kind: "environment"; environmentId: string };
    }>().toMatchTypeOf<RootTerminalCreateArgs>();
    expectTypeOf<{
      cols: number;
      rows: number;
      scope: { kind: "host_path"; hostId: string; cwd: null };
    }>().toMatchTypeOf<RootTerminalCreateArgs>();
  });

  it("snapshots every SDK area and nested method group", () => {
    expectTypeOf<keyof RootPultRealtime>().toEqualTypeOf<ExpectedRealtimeKey>();
    expectTypeOf<
      keyof RootPultSdk["environments"]
    >().toEqualTypeOf<ExpectedEnvironmentsKey>();
    expectTypeOf<
      keyof RootPultSdk["files"]
    >().toEqualTypeOf<ExpectedFilesKey>();
    expectTypeOf<
      keyof RootPultSdk["guide"]
    >().toEqualTypeOf<ExpectedGuideKey>();
    expectTypeOf<
      keyof RootPultSdk["hosts"]
    >().toEqualTypeOf<ExpectedHostsKey>();
    expectTypeOf<
      keyof RootPultSdk["plugins"]
    >().toEqualTypeOf<ExpectedPluginsKey>();
    expectTypeOf<
      keyof RootPultSdk["plugins"]["catalog"]
    >().toEqualTypeOf<ExpectedPluginCatalogKey>();
    expectTypeOf<
      keyof RootPultSdk["plugins"]["marketplaces"]
    >().toEqualTypeOf<ExpectedPluginMarketplacesKey>();
    expectTypeOf<
      keyof RootPultSdk["plugins"]["installJobs"]
    >().toEqualTypeOf<ExpectedPluginInstallJobsKey>();
    expectTypeOf<
      keyof RootPultSdk["projects"]
    >().toEqualTypeOf<ExpectedProjectsKey>();
    expectTypeOf<
      keyof RootPultSdk["projects"]["attachments"]
    >().toEqualTypeOf<ExpectedProjectAttachmentsKey>();
    expectTypeOf<
      keyof RootPultSdk["projects"]["sources"]
    >().toEqualTypeOf<ExpectedProjectSourcesKey>();
    expectTypeOf<
      keyof RootPultSdk["projects"]["git"]
    >().toEqualTypeOf<ExpectedProjectGitKey>();
    expectTypeOf<
      keyof RootPultSdk["experimental_promptHistory"]
    >().toEqualTypeOf<ExpectedExperimentalPromptHistoryKey>();
    expectTypeOf<
      keyof RootPultSdk["providers"]
    >().toEqualTypeOf<ExpectedProvidersKey>();
    expectTypeOf<
      keyof RootPultSdk["status"]
    >().toEqualTypeOf<ExpectedStatusKey>();
    expectTypeOf<
      keyof RootPultSdk["system"]
    >().toEqualTypeOf<ExpectedSystemKey>();
    expectTypeOf<
      keyof RootPultSdk["system"]["uiPreferences"]
    >().toEqualTypeOf<ExpectedSystemUiPreferencesKey>();
    expectTypeOf<
      keyof RootPultSdk["system"]["experimental_features"]
    >().toEqualTypeOf<ExpectedSystemFeaturesKey>();
    expectTypeOf<
      keyof RootPultSdk["terminals"]
    >().toEqualTypeOf<ExpectedTerminalsKey>();
    expectTypeOf<
      keyof RootPultSdk["theme"]
    >().toEqualTypeOf<ExpectedThemeKey>();
    expectTypeOf<
      keyof RootPultSdk["threadSections"]
    >().toEqualTypeOf<ExpectedThreadSectionsKey>();
    expectTypeOf<
      keyof RootPultSdk["threads"]
    >().toEqualTypeOf<ExpectedThreadsKey>();
    expectTypeOf<
      keyof RootPultSdk["threads"]["events"]
    >().toEqualTypeOf<ExpectedThreadEventsKey>();
    expectTypeOf<
      keyof RootPultSdk["threads"]["queue"]
    >().toEqualTypeOf<ExpectedThreadQueueKey>();
    expectTypeOf<
      keyof RootPultSdk["threads"]["interactions"]
    >().toEqualTypeOf<ExpectedThreadInteractionsKey>();
    expectTypeOf<
      keyof RootPultSdk["threads"]["queuedMessages"]
    >().toEqualTypeOf<ExpectedThreadQueuedMessagesKey>();
    expectTypeOf<
      keyof RootPultSdk["threads"]["tabs"]
    >().toEqualTypeOf<ExpectedThreadTabsKey>();
  });
});
