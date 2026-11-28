import { usePluginEnabledMutation } from "@/components/plugin/usePluginEnabledMutation";
import { EmptyState } from "@pult/shared-ui/empty-state";
import { Switch } from "@pult/shared-ui/switch";
import { ResourceIconFrame } from "@pult/shared-ui/resource-list";
import type { PluginListItem } from "@/hooks/queries/plugin-settings-queries";
import { pluginNeedsAttention } from "@/hooks/usePluginAttention";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  pluginRowStatusSignal,
  pluginRuntimeStatusPresentation,
} from "./plugin-status";
import { PluginSignalLogo } from "./PluginRowSignal";
import { PluginCard, PluginCardGrid, PluginAuthorByline } from "./PluginCard";
import { PluginLogo } from "./plugin-ui";

export function InstalledPluginsTab({
  plugins,
  onOpenPlugin,
}: {
  plugins: readonly PluginListItem[];
  onOpenPlugin: (pluginId: string, trigger: HTMLButtonElement) => void;
}) {
  if (plugins.length === 0) {
    return (
      <EmptyState message="No plugins installed. Create a plugin or install one from a local source." />
    );
  }

  return (
    <PluginCardGrid>
      {plugins.map((plugin) => (
        <InstalledPluginRow
          key={plugin.id}
          plugin={plugin}
          onOpenPlugin={onOpenPlugin}
        />
      ))}
    </PluginCardGrid>
  );
}

export function InstalledPluginRow({
  plugin,
  onOpenPlugin,
}: {
  plugin: PluginListItem;
  onOpenPlugin: (pluginId: string, trigger: HTMLButtonElement) => void;
}) {
  const { toggle, enabled } = usePluginEnabledMutation(plugin);
  const isLocal = plugin.source.startsWith("path:");
  const runtimeStatus = pluginRuntimeStatusPresentation(plugin);
  const statusSignal = pluginRowStatusSignal(plugin, runtimeStatus);
  const notRunning = pluginNeedsAttention({
    enabled: enabled === true,
    status: plugin.status,
  });
  const runtimeStatusToneClass =
    runtimeStatus?.tone === "error"
      ? "text-destructive-text"
      : runtimeStatus?.tone === "warning"
        ? "text-warning-text"
        : "text-muted-foreground";

  const openDetail = (trigger: HTMLButtonElement) =>
    onOpenPlugin(plugin.id, trigger);
  return (
    <div data-testid={`plugin-row-${plugin.id}`}>
      <PluginCard
        leading={
          <PluginSignalLogo signal={statusSignal} onStatusClick={openDetail}>
            <ResourceIconFrame className="size-6 rounded border border-border bg-muted/40 text-muted-foreground">
              {() => <PluginLogo plugin={plugin} className="size-4" />}
            </ResourceIconFrame>
          </PluginSignalLogo>
        }
        title={plugin.name ?? plugin.id}
        byline={
          isLocal ? (
            "Local"
          ) : plugin.publisherLabel !== null ? (
            <PluginAuthorByline
              name={
                plugin.provenance === "builtin"
                  ? "Bundled with Pult"
                  : plugin.publisherLabel
              }
              github={null}
              official={plugin.provenance === "builtin"}
            >
              {plugin.provenance === "builtin"
                ? "Bundled with Pult"
                : plugin.publisherLabel}
            </PluginAuthorByline>
          ) : null
        }
        description={
          runtimeStatus === null ? (
            plugin.description
          ) : (
            <span>
              <span
                data-testid={`plugin-runtime-status-${plugin.id}`}
                className={cn("font-medium", runtimeStatusToneClass)}
              >
                {runtimeStatus.label}
              </span>
              {" · "}
              <span>{plugin.statusDetail ?? runtimeStatus.condition}</span>
            </span>
          )
        }
        openLabel={`${plugin.name ?? plugin.id} plugin details`}
        onOpen={openDetail}
        footerAction={
          <span className="flex items-center gap-2">
            {notRunning ? (
              <span
                data-testid={`plugin-not-running-${plugin.id}`}
                className={cn("sr-only", runtimeStatusToneClass)}
              >
                not running
              </span>
            ) : null}
            <Switch
              checked={enabled}
              disabled={toggle.isPending}
              onCheckedChange={(next) => toggle.mutate(next)}
              aria-label={`${enabled ? "Disable" : "Enable"} ${plugin.id}${
                notRunning ? ` (${plugin.status}, not running)` : ""
              }`}
            />
          </span>
        }
      />
    </div>
  );
}
