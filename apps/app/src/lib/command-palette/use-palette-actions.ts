import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  pluginCommandId,
  pluginCommandIdSchema,
  type PluginCommandId,
} from "@pult/domain";
import {
  useAppCommandAvailabilitySubscription,
  useAppCommandRunner,
  useAppCommandShortcuts,
} from "@/components/commands/AppCommandProvider";
import {
  buildPluginSettingsEntries,
  type PluginSettingsCandidate,
} from "@/components/settings/plugin-settings-entries";
import { useSettingsNavSections } from "@/components/settings/settings-nav";
import { pluginListQueryOptions } from "@/hooks/queries/plugin-settings-queries";
import { useServerChoices } from "@/hooks/useServerChoices";
import { useTranslate } from "@/lib/i18n";
import { useAppNavigationHost } from "@/lib/app-navigation-host";
import { useBindPluginActionContext } from "@/lib/plugin-action-context-provider";
import { usePluginSlotKind, type PluginCommandPaletteActionSlot } from "@/lib/plugin-slots";
import type { PaletteAction } from "./palette-action";
import {
  buildAppCommandActions,
  PALETTE_COMMAND_IDS,
} from "./palette-app-commands";
import {
  buildFocusedSurfacePaletteActions,
  buildPluginComposerCommandActions,
} from "./palette-plugin-actions";
import { buildPluginPagePaletteActions } from "./palette-plugin-page-actions";
import { buildSettingsPaletteActions } from "./palette-settings-actions";

type AppPluginCommandSlot = Extract<
  PluginCommandPaletteActionSlot,
  { target: "app" }
>;

export interface PaletteCommandActions {
  appPluginCommands: readonly AppPluginCommandSlot[];
  buildActions: (target: EventTarget | null) => PaletteAction[];
  pluginCommandIds: readonly PluginCommandId[];
}

export function usePaletteCommandActions(args: {
  projectId: string | null;
  threadId: string | null;
}): PaletteCommandActions {
  const { projectId, threadId } = args;
  const runner = useAppCommandRunner();
  const translate = useTranslate();
  const shortcuts = useAppCommandShortcuts(PALETTE_COMMAND_IDS);
  const bindPluginActionContext = useBindPluginActionContext();
  const navigationHost = useAppNavigationHost();
  const commandSlots = usePluginSlotKind("commandPaletteActions");
  const pluginCommandIds = useMemo(
    () =>
      commandSlots.map((command) =>
        pluginCommandId(command.pluginId, command.id),
      ),
    [commandSlots],
  );
  const pluginShortcuts = useAppCommandShortcuts(pluginCommandIds);
  const appPluginCommands = useMemo(
    () =>
      commandSlots.filter(
        (command): command is AppPluginCommandSlot => command.target === "app",
      ),
    [commandSlots],
  );
  const composerPluginCommands = useMemo(
    () => commandSlots.filter((command) => command.target === "composer"),
    [commandSlots],
  );

  const buildActions = useCallback(
    (target: EventTarget | null) => [
      ...buildAppCommandActions({
        target,
        translate,
        isCommandAvailable: runner.isCommandAvailable,
        dispatch: runner.dispatch,
        shortcuts,
      }),
      ...[
        ...buildFocusedSurfacePaletteActions({
          slots: appPluginCommands,
          threadId,
          projectId,
          bind: bindPluginActionContext,
          host: navigationHost,
        }),
        ...buildPluginComposerCommandActions({
          slots: composerPluginCommands,
          target,
          isCommandAvailable: runner.isCommandAvailable,
          dispatch: runner.dispatch,
        }),
      ].map((action) => ({
        ...action,
        shortcut:
          pluginShortcuts.get(pluginCommandIdSchema.parse(action.id)) ?? null,
      })),
    ],
    [
      appPluginCommands,
      bindPluginActionContext,
      composerPluginCommands,
      navigationHost,
      projectId,
      pluginShortcuts,
      runner.dispatch,
      runner.isCommandAvailable,
      shortcuts,
      threadId,
      translate,
    ],
  );

  return { appPluginCommands, buildActions, pluginCommandIds };
}

export function usePaletteNavigationActions(
  installedPlugins: readonly PluginSettingsCandidate[],
): PaletteAction[] {
  const navigate = useNavigate();
  const fileOpeners = usePluginSlotKind("fileOpeners");
  const navPanels = usePluginSlotKind("navPanels");
  const pluginSettingsSections = usePluginSlotKind("settingsSections");
  const settingsSections = useSettingsNavSections(fileOpeners);
  const serverChoices = useServerChoices();
  return useMemo(() => {
    const go = (path: string) => void navigate(path);
    const settingsActions = buildSettingsPaletteActions({
      navigate: go,
      pluginEntries: buildPluginSettingsEntries({
        installedPlugins,
        settingsSections: pluginSettingsSections,
      }),
      sections: settingsSections,
    });
    const pluginPageActions = buildPluginPagePaletteActions({
      navigate: go,
      panels: navPanels,
    });
    const serverActions: PaletteAction[] =
      serverChoices === null
        ? []
        : serverChoices.servers
            .filter((server) => !server.active)
            .map((server) => ({
              id: `server:${server.id}`,
              title: `Switch to ${server.name}`,
              bucket: "Actions",
              group: "Servers",
              shortcut: null,
              run: () => serverChoices.switchTo(server.id),
            }));
    return [...settingsActions, ...pluginPageActions, ...serverActions];
  }, [
    installedPlugins,
    navPanels,
    navigate,
    pluginSettingsSections,
    serverChoices,
    settingsSections,
  ]);
}

export interface ResolvedPaletteAction {
  id: string;
  title: string;
  run(): void;
}

const NO_INSTALLED_PLUGINS: readonly PluginSettingsCandidate[] = [];

export function usePaletteAction(args: {
  id: string | null;
  projectId: string | null;
  threadId: string | null;
}): ResolvedPaletteAction | null {
  const { id } = args;
  const { buildActions } = usePaletteCommandActions(args);
  const installedQuery = useQuery({
    ...pluginListQueryOptions({ enabled: id !== null }),
  });
  const installedPlugins = installedQuery.data ?? NO_INSTALLED_PLUGINS;
  const navigationActions = usePaletteNavigationActions(installedPlugins);
  const subscribe = useAppCommandAvailabilitySubscription();
  const find = useCallback(
    (target: EventTarget | null): PaletteAction | null => {
      if (id === null) return null;
      return (
        [...buildActions(target), ...navigationActions].find(
          (action) => action.id === id,
        ) ?? null
      );
    },
    [buildActions, id, navigationActions],
  );
  const title = useSyncExternalStore(
    subscribe,
    () => find(null)?.title ?? null,
    () => null,
  );
  return useMemo(() => {
    if (id === null || title === null) return null;
    return {
      id,
      title,
      run() {
        const target =
          typeof document === "undefined" ? null : document.activeElement;
        find(target)?.run();
      },
    };
  }, [find, id, title]);
}
