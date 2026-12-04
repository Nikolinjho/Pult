import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@pult/shared-ui/button";
import { PluginMobileSettingsSections } from "@/components/plugin/PluginSettingsSections";
import { applyPluginInstallJob } from "@/hooks/cache-owners/plugin-cache-owner";
import {
  startCatalogPluginInstall,
  useCatalogEntryInstallJob,
} from "@/hooks/queries/plugin-install-job-queries";
import { usePluginList } from "@/hooks/queries/plugin-settings-queries";
import { usePluginSlotKind } from "@/lib/plugin-slots";
import { getPluginDetailRoutePath } from "@/lib/route-paths";
import { PHONE_ACCESS_PLUGIN_ID } from "./settings-sections";

const catalogEntry = { entryId: "tailscale", marketplace: "pult-official" };

function PhonePluginSetup() {
  const plugins = usePluginList({ enabled: true });
  const queryClient = useQueryClient();
  const activeJob = useCatalogEntryInstallJob({
    ...catalogEntry,
    listings: [],
  });
  const install = useMutation({
    mutationFn: () => startCatalogPluginInstall(fetch, catalogEntry),
    onSuccess: (job) => applyPluginInstallJob({ queryClient, job }),
  });
  if (!plugins.data) {
    return plugins.isError ? (
      <Button
        variant="outline"
        size="sm"
        onClick={() => void plugins.refetch()}
      >
        Retry loading plugins
      </Button>
    ) : (
      <p role="status" className="text-sm text-muted-foreground">
        Loading Tailscale…
      </p>
    );
  }
  if (
    plugins.data.plugins.some((plugin) => plugin.id === PHONE_ACCESS_PLUGIN_ID)
  ) {
    return (
      <p className="text-sm text-muted-foreground">
        Open the Tailscale plugin to check its status or enable it.{" "}
        <Link
          className="text-foreground underline"
          to={getPluginDetailRoutePath({
            pluginId: PHONE_ACCESS_PLUGIN_ID,
            view: "installed",
          })}
        >
          Manage Tailscale
        </Link>
      </p>
    );
  }
  const installing = install.isPending || activeJob !== null;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        Install the bundled Tailscale plugin to connect your phone.
      </p>
      <Button size="sm" disabled={installing} onClick={() => install.mutate()}>
        {installing ? "Installing Tailscale…" : "Install Tailscale plugin"}
      </Button>
    </div>
  );
}

export function MobileAppSection() {
  const available = usePluginSlotKind("settingsSections").some(
    (section) =>
      section.pluginId === PHONE_ACCESS_PLUGIN_ID &&
      section.experimental_page === "mobile",
  );
  return (
    <section
      aria-labelledby="iphone-settings-title"
      data-settings-anchor="Pult on iPhone"
      className="space-y-3"
    >
      <h2 id="iphone-settings-title" className="text-base font-semibold">
        Pult on iPhone
      </h2>
      {available ? (
        <PluginMobileSettingsSections pluginId={PHONE_ACCESS_PLUGIN_ID} />
      ) : (
        <PhonePluginSetup />
      )}
      <p className="text-sm text-subtle-foreground">
        To keep Pult on your Home Screen, choose Share in Safari, then Add to
        Home Screen. Your Mac needs to stay awake and connected.
      </p>
    </section>
  );
}
