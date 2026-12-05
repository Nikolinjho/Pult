import { useMemo } from "react";
import {
  useSystemAiServices,
  useSystemConfig,
  useSystemProviders,
  useSystemProviderCatalog,
} from "@/hooks/queries/system-queries";
import { usePluginCommandBindings } from "@/hooks/usePluginCommandBindings";
import { browserPlatform, presentAppShortcut } from "@/lib/app-keybindings";
import { usePluginList } from "@/hooks/queries/plugin-settings-queries";
import { useHosts } from "@/hooks/queries/host-queries";
import { useSidebarNavigation } from "@/hooks/queries/sidebar-navigation-query";
import { useHostDaemon, useLocalHostDaemonAccess } from "@/hooks/useHostDaemon";
import { useWorkspaceOpenTargets } from "@/hooks/useWorkspaceOpenTargets";
import { usePluginSlotKind } from "@/lib/plugin-slots";
import {
  getPluginDetailRoutePath,
  getSettingsMachineRoutePath,
  getSettingsProjectRoutePath,
} from "@/lib/route-paths";
import { localhostLinkRewriteDescription } from "@/lib/localhost-link-rewrite-description";
import { supportsWorkspaceOpenTargetCapability } from "@/lib/workspace-open-target-preference";
import { AI_TASK_ROWS, PROJECT_GIT_SETTING_LABELS } from "./setting-descriptions";
import { useAtomValue } from "jotai";
import { formatSnoozeDuration } from "@pult/shared-ui/lib/snooze-time";
import { snoozePresetsAtom } from "@/lib/thread-snooze/snooze-presets";
import type { SettingsSearchCatalog } from "./settings-search";

function replacementKeywords(
  slots: readonly { pluginId: string; title: string; description?: string }[],
): string[] {
  return [
    "Automatic",
    "built-in",
    ...slots.flatMap((slot) => [
      slot.title,
      slot.pluginId,
      slot.description ?? "",
    ]),
  ];
}

export function useSettingsSearchCatalog(
  enabled: boolean,
): SettingsSearchCatalog {
  const sources = usePluginSlotKind("sourceCodeRenderers");
  const diffs = usePluginSlotKind("diffRenderers");
  const composers = usePluginSlotKind("composers");
  const navigations = usePluginSlotKind("experimentalSidebarNavigations");
  const lists = usePluginSlotKind("threadLists");
  const footer = usePluginSlotKind("sidebarFooterItems");
  const config = useSystemConfig({ enabled }).data;
  const services = useSystemAiServices({ enabled }).data?.services;
  const providers = useSystemProviders({ enabled }).data;
  const providerCatalog = useSystemProviderCatalog({ enabled }).data;
  const { defaults, keybindings } = usePluginCommandBindings();
  const installed = usePluginList({ enabled }).data?.plugins;
  const projects = useSidebarNavigation({ enabled }).data?.projects;
  const hosts = useHosts({ enabled }).data;
  const { hasDaemon } = useHostDaemon();
  const { accessState } = useLocalHostDaemonAccess();
  const snoozePresets = useAtomValue(snoozePresetsAtom);
  const { workspaceOpenTargets } = useWorkspaceOpenTargets({
    enabled: enabled && hasDaemon,
  });

  return useMemo(() => {
    if (!enabled) return {};
    const shortcuts: Record<string, string[]> = {};
    for (const binding of [...defaults, ...keybindings]) {
      if (!binding.shortcut) continue;
      const shortcut = presentAppShortcut(binding.shortcut, browserPlatform());
      const labels = shortcuts[binding.command] ?? [];
      labels.push(
        shortcut.label,
        shortcut.ariaKeyshortcuts,
        shortcut.ariaKeyshortcuts
          .replace("Meta+", "Cmd+")
          .replace("Control+", "Ctrl+"),
      );
      shortcuts[binding.command] = labels;
    }
    const access = config?.serverAccess;
    const providerRows = (providers ?? []).map((provider) => ({
      title: provider.displayName,
      anchor: provider.id,
      keywords: [provider.id, "default enable disable reorder"],
    }));
    const rows: SettingsSearchCatalog["rows"] = {
      plugins: (installed ?? []).map((plugin) => ({
        title: `Manage ${plugin.name ?? plugin.id}`,
        anchor: null,
        keywords: [
          plugin.id,
          plugin.description ?? "",
          plugin.enabled ? "enabled" : "disabled",
        ],
        to: getPluginDetailRoutePath({
          pluginId: plugin.id,
          view: "installed",
        }),
      })),
      projects: (projects ?? []).flatMap((project) => [
        {
          title: project.name,
          anchor: null,
          keywords: ["repository", project.gitRemoteUrl ?? ""],
          to: getSettingsProjectRoutePath(project.id),
        },
        ...PROJECT_GIT_SETTING_LABELS.map((label) => ({
          title: label,
          keywords: [project.name, "git", "default branch", "main"],
          to: getSettingsProjectRoutePath(project.id),
        })),
      ]),
      machines: [
        ...(hosts ?? []).map((host) => ({
          title: host.name,
          anchor: null,
          keywords: [host.type, host.status],
          to: getSettingsMachineRoutePath(host.id),
        })),
        ...(access?.defaultProviderId === "direct"
          ? [
              {
                title: "Server address",
                keywords: [
                  "Use your own domain or an address on a shared network. Your devices must be able to reach this address; localhost won’t work.",
                ],
              },
            ]
          : []),
      ],
      providers: [
        ...providerRows,
        ...(providerCatalog ?? [])
          .filter((provider) => !provider.enabled || !provider.pluginEnabled)
          .map((provider) => ({
            title: provider.displayName,
            anchor: provider.id,
            keywords: [provider.pluginName, provider.id, "disabled enable"],
          })),
        ...(providerRows.length
          ? [
              {
                title: "Collapse finished turns",
                keywords: ["fold", ...providerRows.map((row) => row.title)],
              },
            ]
          : []),
      ],
      files:
        accessState === "unavailable"
          ? []
          : hasDaemon
            ? [
                {
                  title: "Directory default",
                  keywords: workspaceOpenTargets
                    .filter((target) =>
                      supportsWorkspaceOpenTargetCapability({
                        target,
                        capability: "openDirectory",
                      }),
                    )
                    .map((target) => target.label),
                },
                {
                  title: "File default",
                  keywords: workspaceOpenTargets
                    .filter((target) =>
                      supportsWorkspaceOpenTargetCapability({
                        target,
                        capability: "openFile",
                      }),
                    )
                    .map((target) => target.label),
                },
              ]
            : [
                {
                  title: "Local editor integration",
                  keywords: [
                    "enable access",
                    "discover editors",
                    "local network",
                    "desktop app or CLI",
                    "retry",
                    "blocked",
                  ],
                },
              ],
    };
    return {
      rows,
      optionKeywords: {
        keyboard: shortcuts,
        "ai-services": Object.fromEntries(
          AI_TASK_ROWS.map((row) => [
            row.label,
            (services ?? [])
              .filter((service) => service.tasks.includes(row.task))
              .flatMap((service) => [
                service.displayName,
                service.pluginId,
                service.status.ready ? "" : service.status.message,
              ]),
          ]),
        ),
        appearance: {
          Palette: [
            ...(config?.customThemes ?? []),
            ...(config?.pluginThemes ?? []).flatMap((theme) => [
              theme.name,
              theme.pluginId,
            ]),
          ],
          "Dark palette": [
            ...(config?.customThemes ?? []),
            ...(config?.pluginThemes ?? []).map((theme) => theme.name),
          ],
          "Source code": replacementKeywords(sources),
          Diffs: replacementKeywords(diffs),
          Composer: replacementKeywords(composers),
          Navigation: replacementKeywords(navigations),
          "Sidebar thread list": replacementKeywords(lists),
          "Sidebar footer": ["iPhone", ...footer.map((item) => item.label)],
        },
        general: {
          "Snooze presets": snoozePresets.map((preset) =>
            preset.kind === "after"
              ? `In ${formatSnoozeDuration(preset.minutes)}`
              : `${preset.day} at ${preset.time}`,
          ),
          "Rewrite localhost links": [
            localhostLinkRewriteDescription(
              typeof window === "undefined"
                ? undefined
                : window.location.hostname,
            ) ?? "",
          ],
        },
      },
    };
  }, [
    snoozePresets,
    accessState,
    composers,
    config,
    defaults,
    diffs,
    enabled,
    installed,
    keybindings,
    providerCatalog,
    footer,
    hasDaemon,
    hosts,
    lists,
    navigations,
    projects,
    providers,
    services,
    sources,
    workspaceOpenTargets,
  ]);
}
