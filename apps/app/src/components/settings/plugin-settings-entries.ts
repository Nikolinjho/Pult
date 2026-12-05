import type { InstalledPlugin } from "@pult/server-contract";
import { arePluginSettingsAvailable } from "@/lib/plugin-settings-availability";

export interface PluginSettingsCandidate {
  enabled: boolean;
  hasSettings: boolean;
  icon: string | null;
  id: string;
  name: string | null;
  status: InstalledPlugin["status"];
}

interface PluginSettingsSectionOwner {
  pluginId: string;
  experimental_page?: string;
}

export interface PluginSettingsEntry {
  hasSettingsForm: boolean;
  icon: string | null;
  id: string;
  label: string;
}

interface BuildPluginSettingsEntriesArgs {
  installedPlugins: readonly PluginSettingsCandidate[];
  settingsSections: readonly PluginSettingsSectionOwner[];
}

export function buildPluginSettingsEntries(
  args: BuildPluginSettingsEntriesArgs,
): readonly PluginSettingsEntry[] {
  const pluginsWithCustomSettings = new Set(
    args.settingsSections
      .filter((section) => section.experimental_page !== "appearance")
      .map((section) => section.pluginId),
  );
  return args.installedPlugins
    .filter(
      (plugin) =>
        plugin.enabled &&
        (plugin.hasSettings || pluginsWithCustomSettings.has(plugin.id)),
    )
    .map((plugin) => ({
      hasSettingsForm: plugin.hasSettings && arePluginSettingsAvailable(plugin),
      id: plugin.id,
      label: plugin.name ?? plugin.id,
      icon: plugin.icon,
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}
