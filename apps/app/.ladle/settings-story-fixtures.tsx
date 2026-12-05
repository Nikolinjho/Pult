import { useEffect, useState, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { PERSONAL_PROJECT_ID, type Host, type ProviderInfo } from "@pult/domain";
import type {
  SidebarBootstrapResponse,
  SystemAiServicesResponse,
  SystemVersionResponse,
} from "@pult/server-contract";
import type { ProviderCliStatusResponse } from "@pult/host-daemon-contract";
import {
  hostProviderCliStatusQueryKey,
  hostsQueryKey,
  machineEnvironmentQueryKey,
  pluginListQueryKey,
  pluginMarketplacesQueryKey,
  sidebarNavigationQueryKey,
  systemAiServicesQueryKey,
  systemConfigQueryKey,
  systemProvidersQueryKey,
  systemVersionQueryKey,
} from "../src/hooks/queries/query-keys";
import { createAppQueryClient } from "../src/lib/query-client";
import { makeSystemConfig } from "../src/test/fixtures/system-config";
import {
  remoteAccessQueryKey,
  systemMachineProvidersQueryKey,
} from "../src/hooks/queries/query-keys";
import {
  MANUAL_MACHINE_PROVIDER,
  MODAL_MACHINE_PROVIDER,
} from "./machine-story-fixtures";
import { makeProviderInfo } from "@pult/test-helpers/domain-fixtures";
import {
  HOST_IDS,
  HOST_NAMES,
  PROJECT_IDS,
  PROJECT_NAMES,
  STORY_PROJECT_SOURCES,
  makeHost,
  makeProject,
  makeThreadListEntry,
  makeProviderCliStatus,
} from "./story-fixtures";
import codexLogoUrl from "../../../plugins/provider-codex/icons/codex.svg";
import claudeCodeLogoUrl from "../../../plugins/provider-claude-code/icons/claude-code.svg";
import cursorLogoUrl from "../../../plugins/provider-acp/icons/cursor.svg";

const STORY_GIT_HEALTH = {
  status: "logged in" as const,
  statusMessage: "gh is authenticated",
};

const STORY_GLOBAL_VARIABLES = [
  { name: "ANTHROPIC_API_KEY", value: null, secret: true as const, note: null },
  {
    name: "DATABASE_URL",
    value: null,
    secret: true as const,
    note: "Points at the staging replica, not production.",
  },
  { name: "SENTRY_DSN", value: null, secret: true as const, note: null },
];

const STORY_AI_SERVICES: SystemAiServicesResponse = {
  selections: {
    "thread-title": { mode: "automatic" },
    "commit-message": { mode: "automatic" },
    voice: { mode: "automatic" },
    "history-search": { mode: "automatic" },
  },
  services: [
    {
      id: "pult",
      displayName: "Pult cloud",
      pluginId: "pult-ai",
      tasks: ["thread-title", "commit-message", "voice"],
      automaticRank: 0,
      status: { ready: true },
    },
    {
      id: "codex",
      displayName: "Codex",
      pluginId: "provider-codex",
      tasks: ["thread-title", "commit-message"],
      automaticRank: 1,
      status: { ready: false, message: "Run `codex login` to sign in" },
    },
  ],
};

const SETTINGS_STORY_NOW = Date.parse("2026-08-19T08:00:00.000Z");

const SETTINGS_STORY_PRIMARY_HOST = makeHost({
  createdAt: SETTINGS_STORY_NOW - 45 * 24 * 60 * 60_000,
  lastSeenAt: SETTINGS_STORY_NOW,
});

const SETTINGS_STORY_HOSTS = [
  SETTINGS_STORY_PRIMARY_HOST,
  makeHost({
    id: HOST_IDS.remote,
    name: HOST_NAMES.remote,
    maxPermissionMode: "auto",
    createdAt: SETTINGS_STORY_NOW - 18 * 24 * 60 * 60_000,
    lastSeenAt: SETTINGS_STORY_NOW - 3 * 60_000,
  }),
];

const localProviderStatus = {
  codex: makeProviderCliStatus("codex", {
    currentVersion: "0.145.0",
    latestVersion: "0.146.0",
    needsUpdate: true,
    installAction: {
      kind: "update",
      label: "Update",
      command: "codex update",
    },
  }),
  "claude-code": makeProviderCliStatus("claude-code", {
    currentVersion: "2.1.0",
    latestVersion: "2.1.0",
  }),
  "acp-cursor": makeProviderCliStatus("acp-cursor", {
    currentVersion: "0.49.0",
    latestVersion: "0.49.0",
  }),
} satisfies ProviderCliStatusResponse;

const remoteProviderStatus = {
  codex: makeProviderCliStatus("codex", {
    currentVersion: "0.145.0",
    latestVersion: "0.146.0",
    needsUpdate: true,
    installAction: {
      kind: "update",
      label: "Update",
      command: "codex update",
    },
  }),
  "claude-code": makeProviderCliStatus("claude-code", {
    currentVersion: "2.1.0",
    latestVersion: "2.1.0",
  }),
  "acp-cursor": makeProviderCliStatus("acp-cursor", {
    installed: false,
    executablePath: null,
    currentVersion: null,
    latestVersion: "0.49.0",
    installSource: undefined,
  }),
} satisfies ProviderCliStatusResponse;

const project = makeProject({
  id: PROJECT_IDS.pult,
  gitRemoteUrl: "git@github.com:acme/widgets.git",
  sources: [...STORY_PROJECT_SOURCES],
});
const pierreProject = makeProject({
  id: PROJECT_IDS.pierre,
  name: PROJECT_NAMES.pierre,
  gitRemoteUrl: "https://github.com/acme/pierre.git",
  sources: [
    {
      id: "src_pierre_remote",
      projectId: PROJECT_IDS.pierre,
      type: "local_path",
      hostId: HOST_IDS.remote,
      path: "/home/michael/pierre",
      isDefault: true,
      createdAt: 0,
      updatedAt: 0,
    },
  ],
});
const ingestProject = makeProject({
  id: PROJECT_IDS.ingest,
  name: PROJECT_NAMES.ingest,
  gitRemoteUrl: null,
  sources: [],
});
const personalProject = makeProject({
  id: PERSONAL_PROJECT_ID,
  kind: "personal",
  name: "Personal",
  sources: [],
});

const sidebarNavigation = {
  sections: [],
  projects: [
    {
      ...project,
      defaultExecutionOptions: null,
      threads: [
        makeThreadListEntry({ id: "thr_pult_1", projectId: PROJECT_IDS.pult }),
        makeThreadListEntry({ id: "thr_pult_2", projectId: PROJECT_IDS.pult }),
        makeThreadListEntry({ id: "thr_pult_3", projectId: PROJECT_IDS.pult }),
      ],
    },
    {
      ...pierreProject,
      defaultExecutionOptions: null,
      threads: [
        makeThreadListEntry({
          id: "thr_pierre_1",
          projectId: PROJECT_IDS.pierre,
        }),
      ],
    },
    { ...ingestProject, defaultExecutionOptions: null, threads: [] },
  ],
  personalProject: {
    ...personalProject,
    defaultExecutionOptions: null,
    threads: [],
  },
} satisfies SidebarBootstrapResponse;

const systemConfig = makeSystemConfig({
  primaryHostId: HOST_IDS.local,
  primaryHostPlatform: "darwin",
  voiceTranscriptionEnabled: true,
  dataDir: "/Users/michael/.pult",
});

const systemVersion = {
  currentVersion: "0.39.0",
  latestVersion: "0.39.0",
  currentCommit: null,
  installKind: "npm",
  source: "github",
  releaseUrl:
    "https://github.com/example-owner/example-app/releases/tag/v0.39.0",
  updateAvailable: false,
  isDevelopment: false,
  upgradeCommand:
    "git fetch --tags && git checkout v0.39.0 && node scripts/reinstall-pult.mjs",
} satisfies SystemVersionResponse;

const systemProviders = [
  makeProviderInfo({
    id: "codex",
    displayName: "Codex",
    logoUrl: codexLogoUrl,
  }),
  makeProviderInfo({
    id: "claude-code",
    displayName: "Claude Code",
    logoUrl: claudeCodeLogoUrl,
  }),
  makeProviderInfo({
    id: "acp-cursor",
    displayName: "Cursor",
    logoUrl: cursorLogoUrl,
  }),
] satisfies ProviderInfo[];

function createSettingsStoryQueryClient(hosts: Host[] = SETTINGS_STORY_HOSTS) {
  const queryClient = createAppQueryClient({
    showMutationErrorToasts: false,
    defaultOptions: {
      mutations: { retry: false },
      queries: {
        gcTime: Infinity,
        retry: false,
        staleTime: Infinity,
      },
    },
  });
  queryClient.setQueryData(hostsQueryKey(), hosts);
  queryClient.setQueryData(hostsQueryKey(true), hosts);
  queryClient.setQueryData(systemConfigQueryKey(), systemConfig);
  queryClient.setQueryData(systemProvidersQueryKey(), systemProviders);
  queryClient.setQueryData(systemVersionQueryKey(), systemVersion);
  queryClient.setQueryData(sidebarNavigationQueryKey(), sidebarNavigation);
  queryClient.setQueryData(pluginMarketplacesQueryKey(), []);
  queryClient.setQueryData(systemAiServicesQueryKey(), STORY_AI_SERVICES);
  queryClient.setQueryData(machineEnvironmentQueryKey(null), {
    builtInGit: STORY_GIT_HEALTH,
    variables: STORY_GLOBAL_VARIABLES,
    inheritedVariables: [],
  });
  queryClient.setQueryData(machineEnvironmentQueryKey(PROJECT_IDS.pult), {
    builtInGit: STORY_GIT_HEALTH,
    variables: [
      {
        name: "DATABASE_URL",
        value: null,
        secret: true,
        note: "Points at the Pult sandbox.",
      },
    ],
    inheritedVariables: STORY_GLOBAL_VARIABLES,
  });
  queryClient.setQueryData(
    hostProviderCliStatusQueryKey(HOST_IDS.local),
    localProviderStatus,
  );
  queryClient.setQueryData(
    hostProviderCliStatusQueryKey(HOST_IDS.remote),
    remoteProviderStatus,
  );
  queryClient.setQueryData(pluginListQueryKey(true), []);
  queryClient.setQueryData(remoteAccessQueryKey("status"), {
    enabled: true,
    listening: true,
    ingressUrl: "http://127.0.0.1:45120",
    passwordSet: true,
    passkeyCount: 1,
    signInConfigured: true,
    gateActive: true,
    gateId: "story-gate",
    publicOrigins: [
      { providerId: "tailscale", origin: "https://studio.example-tailnet.ts.net" },
    ],
    lockedUntil: null,
    pendingCount: 1,
  });
  queryClient.setQueryData(remoteAccessQueryKey("devices"), {
    devices: [
      {
        id: "rdev_pending",
        label: "iPhone (Safari)",
        userAgent: "Mozilla/5.0 (iPhone)",
        status: "pending",
        approvalCode: "482913",
        createdAt: Date.now() - 30_000,
        decidedAt: null,
        lastSeenAt: null,
        lastIp: "203.0.113.24",
        passkeyCount: 0,
      },
      {
        id: "rdev_tablet",
        label: "iPad (Safari)",
        userAgent: "Mozilla/5.0 (iPad)",
        status: "approved",
        approvalCode: null,
        createdAt: Date.now() - 86_400_000,
        decidedAt: Date.now() - 86_000_000,
        lastSeenAt: Date.now() - 600_000,
        lastIp: "198.51.100.8",
        passkeyCount: 1,
      },
    ],
  });
  queryClient.setQueryData(remoteAccessQueryKey("passkeys"), {
    passkeys: [
      {
        credentialId: "cred-story",
        deviceId: "rdev_tablet",
        deviceLabel: "iPad (Safari)",
        createdAt: Date.now() - 86_000_000,
        lastUsedAt: Date.now() - 600_000,
      },
    ],
  });
  queryClient.setQueryData(remoteAccessQueryKey("audit"), {
    entries: [
      {
        id: 3,
        at: Date.now() - 30_000,
        event: "access-requested",
        deviceId: "rdev_pending",
        ip: "203.0.113.24",
        detail: null,
      },
      {
        id: 2,
        at: Date.now() - 600_000,
        event: "signed-in",
        deviceId: "rdev_tablet",
        ip: "198.51.100.8",
        detail: "passkey",
      },
      {
        id: 1,
        at: Date.now() - 900_000,
        event: "sign-in-failed",
        deviceId: null,
        ip: "192.0.2.77",
        detail: "password",
      },
    ],
  });
  queryClient.setQueryData(systemMachineProvidersQueryKey(), [
    MANUAL_MACHINE_PROVIDER,
    MODAL_MACHINE_PROVIDER,
  ]);
  return queryClient;
}

export function SettingsStoryFixtures({
  children,
  hosts = SETTINGS_STORY_HOSTS,
}: {
  children: ReactNode;
  hosts?: Host[];
}) {
  const [queryClient] = useState(() => createSettingsStoryQueryClient(hosts));
  useEffect(() => {
    queryClient.setQueryData(hostsQueryKey(), hosts);
    queryClient.setQueryData(hostsQueryKey(true), hosts);
  }, [hosts, queryClient]);
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
