import type { PluginRuntimeStatus } from "@pult/server-contract";
import type { IconName } from "@pult/shared-ui/icon";
import type { PluginListItem } from "@/hooks/queries/plugin-settings-queries";

export interface PluginRuntimeStatusPresentation {
  icon: IconName;
  label: string;
  tone: "error" | "warning" | "muted";
  condition: string;
  recovery: string;
}

type PluginRuntimeStatusDefinition = Omit<
  PluginRuntimeStatusPresentation,
  "condition" | "recovery"
>;

const PLUGIN_RUNTIME_STATUS_DEFINITIONS: Record<
  PluginRuntimeStatus,
  PluginRuntimeStatusDefinition | null
> = {
  starting: { icon: "Clock", label: "Starting", tone: "muted" },
  running: null,
  error: { icon: "CircleX", label: "Failed", tone: "error" },
  incompatible: {
    icon: "AlertCircle",
    label: "Incompatible",
    tone: "error",
  },
  missing: { icon: "FileQuestion", label: "Missing", tone: "error" },
  disabled: null,
  "needs-configuration": {
    icon: "Settings",
    label: "Needs configuration",
    tone: "warning",
  },
  degraded: { icon: "AlertTriangle", label: "Degraded", tone: "warning" },
};

function configuredPathUnavailable(plugin: PluginListItem): boolean {
  return /\bconfigured\b.*\b(directory|folder|path)\b/iu.test(
    plugin.statusDetail ?? "",
  );
}

function pluginRuntimeRecovery(plugin: PluginListItem): string {
  switch (plugin.status) {
    case "error":
      if (configuredPathUnavailable(plugin))
        return "Check the path, then reload.";
      return plugin.source.startsWith("path:")
        ? "Fix the plugin, then reload."
        : "Try reloading it.";
    case "incompatible":
      return plugin.provenance === "builtin"
        ? "Use a compatible Pult build."
        : "Install a compatible version.";
    case "missing":
      if (plugin.source.startsWith("path:"))
        return "Restore the folder, then reload.";
      return plugin.provenance === "builtin"
        ? "Reinstall Pult."
        : "Reinstall from its source.";
    case "needs-configuration":
      return plugin.hasSettings ? "" : "Then reload.";
    case "degraded":
      return "Wait, then reload.";
    default:
      return "";
  }
}

function pluginRuntimeCondition(plugin: PluginListItem): string {
  switch (plugin.status) {
    case "starting":
      return "The plugin is starting.";
    case "error":
      return configuredPathUnavailable(plugin)
        ? "Configured folder unavailable."
        : "The plugin couldn't start.";
    case "incompatible":
      return "This version is incompatible with Pult.";
    case "missing":
      return "Plugin files are missing.";
    case "needs-configuration": {
      const detail = plugin.statusDetail?.trim();
      return detail && detail.length <= 60
        ? detail
        : "Complete the required settings.";
    }
    case "degraded":
      return "A service is still stopping.";
    default:
      return "";
  }
}

export function pluginRuntimeStatusPresentation(
  plugin: PluginListItem,
): PluginRuntimeStatusPresentation | null {
  const definition = PLUGIN_RUNTIME_STATUS_DEFINITIONS[plugin.status];
  if (definition === null) return null;
  return {
    ...definition,
    condition: pluginRuntimeCondition(plugin),
    recovery: pluginRuntimeRecovery(plugin),
  };
}

export interface PluginRowStatusSignal {
  icon: IconName;
  label: string;
  tone: PluginRuntimeStatusPresentation["tone"];
  detail: string | null;
}

export function pluginRowStatusSignal(
  plugin: PluginListItem,
  status: PluginRuntimeStatusPresentation | null,
): PluginRowStatusSignal | null {
  if (status === null) return null;
  return {
    icon: status.icon,
    label: status.label,
    tone: status.tone,
    detail: plugin.statusDetail,
  };
}
