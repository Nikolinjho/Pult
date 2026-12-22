import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { PluginMarketplace } from "@pult/server-contract";
import { Badge } from "@pult/shared-ui/badge";
import { Button } from "@pult/shared-ui/button";
import { Input } from "@pult/shared-ui/input";
import { Switch } from "@pult/shared-ui/switch";
import { SettingsSection } from "@/components/ui/settings-section";
import { appToast } from "@/components/ui/app-toast";
import {
  ConfirmDeleteDialog,
  ConfirmDeleteDialogContent,
} from "@pult/shared-ui/confirm-delete-dialog";
import { pluginAdminErrorMessage } from "@/lib/plugin-admin-error";
import { invalidatePluginMarketplaces } from "@/hooks/cache-owners/plugin-cache-owner";
import {
  addPluginMarketplace,
  refreshPluginMarketplaces,
  removePluginMarketplace,
  setPluginMarketplaceEnabled,
  usePluginMarketplaces,
} from "@/hooks/queries/plugin-catalog-queries";
import {
  fillTemplate,
  pluralLabel,
  renderTemplate,
  useLanguage,
  type Translate,
} from "@/lib/i18n";
import type { InterfaceLanguage } from "@pult/domain";
import { useSettingsTranslate } from "./settings-i18n";

const SOURCE_PLACEHOLDER = "https://example.com/marketplace.json";
const SUBDIRECTORY_PLACEHOLDER = "Subdirectory (optional)";

function formatRefreshedAt(
  marketplace: PluginMarketplace,
  t: Translate,
  language: InterfaceLanguage,
): string {
  if (!marketplace.enabled) {
    return t("Disabled. Not refreshed, and its plugins are hidden");
  }
  if (marketplace.lastError !== null) {
    return fillTemplate(t("Last refresh failed: {message}"), {
      message: marketplace.lastError,
    });
  }
  if (marketplace.lastRefreshAt === null) return t("Never refreshed");
  return fillTemplate(t("Refreshed {time}"), {
    time: new Date(marketplace.lastRefreshAt).toLocaleString(language),
  });
}

export function MarketplacesSettingsSection() {
  const t = useSettingsTranslate();
  const language = useLanguage();
  const pluginCount = (count: number) =>
    pluralLabel(language, count, {
      en: ["{count} plugin", "{count} plugins"],
      ru: ["{count} плагин", "{count} плагина", "{count} плагинов"],
    });
  const queryClient = useQueryClient();
  const [source, setSource] = useState("");
  const [subdirectory, setSubdirectory] = useState("");
  const isGitSource = source.trimStart().startsWith("git:");
  const [removing, setRemoving] = useState<PluginMarketplace | null>(null);
  const marketplacesQuery = usePluginMarketplaces({ enabled: true });
  const marketplaces = marketplacesQuery.data ?? [];

  const invalidate = () => invalidatePluginMarketplaces({ queryClient });

  const add = useMutation({
    meta: { showErrorToast: false },
    mutationFn: (value: { source: string; subdirectory: string | null }) =>
      addPluginMarketplace(fetch, value),
    onSuccess: (marketplace) => {
      setSource("");
      setSubdirectory("");
      invalidate();
      appToast.success(
        fillTemplate(t("Added {name}"), { name: marketplace.displayName }),
        {
          description: fillTemplate(
            t("{plugins} listed. Adding a marketplace installs nothing."),
            { plugins: pluginCount(marketplace.entryCount) },
          ),
        },
      );
    },
    onError: (error) => {
      appToast.error(t("Adding the marketplace failed"), {
        description: pluginAdminErrorMessage(error),
      });
    },
  });

  const refresh = useMutation({
    meta: { showErrorToast: false },
    mutationFn: (name: string) => refreshPluginMarketplaces(fetch, name),
    onSuccess: (results) => {
      invalidate();
      const failed = results.filter((result) => !result.ok);
      if (failed.length === 0) {
        appToast.success(t("Marketplace refreshed"));
        return;
      }
      appToast.error(t("Refreshing the marketplace failed"), {
        description: fillTemplate(
          t("{error}. The last catalog Pult validated is still in use."),
          { error: failed[0]?.error ?? t("Unknown error") },
        ),
      });
    },
    onError: (error) => {
      appToast.error(t("Refreshing the marketplace failed"), {
        description: pluginAdminErrorMessage(error),
      });
    },
  });

  const setEnabled = useMutation({
    meta: { showErrorToast: false },
    mutationFn: (value: { name: string; enabled: boolean }) =>
      setPluginMarketplaceEnabled(fetch, value),
    onSuccess: () => invalidate(),
    onError: (error, value) => {
      appToast.error(
        t(
          value.enabled
            ? "Enabling the marketplace failed"
            : "Disabling the marketplace failed",
        ),
        { description: pluginAdminErrorMessage(error) },
      );
    },
  });

  const remove = useMutation({
    meta: { showErrorToast: false },
    mutationFn: (name: string) => removePluginMarketplace(fetch, name),
    onSuccess: (result) => {
      setRemoving(null);
      invalidate();
      appToast.success(t("Marketplace removed"), {
        description:
          result.convertedPluginIds.length === 0
            ? undefined
            : fillTemplate(t("Kept as direct installs: {plugins}"), {
                plugins: result.convertedPluginIds.join(", "),
              }),
      });
    },
    onError: (error) => {
      appToast.error(t("Removing the marketplace failed"), {
        description: pluginAdminErrorMessage(error),
      });
    },
  });

  return (
    <SettingsSection
      title="Plugin marketplaces"
      description="Pult reads plugin catalogs from these marketplaces. Adding one validates and caches its catalog; it never installs, updates, or runs plugin code."
    >
      <div className="space-y-1.5">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Input
              value={source}
              aria-label={t("Marketplace source")}
              placeholder={SOURCE_PLACEHOLDER}
              className="h-8 font-mono text-xs"
              onChange={(event) => setSource(event.target.value)}
            />
            {isGitSource ? (
              <Input
                value={subdirectory}
                aria-label={t("Marketplace subdirectory")}
                placeholder={t(SUBDIRECTORY_PLACEHOLDER)}
                className="h-8 font-mono text-xs"
                onChange={(event) => setSubdirectory(event.target.value)}
              />
            ) : null}
          </div>
          <Button
            type="button"
            size="sm"
            disabled={source.trim().length === 0 || add.isPending}
            onClick={() =>
              add.mutate({
                source: source.trim(),
                subdirectory:
                  isGitSource && subdirectory.trim().length > 0
                    ? subdirectory.trim()
                    : null,
              })
            }
          >
            {t(add.isPending ? "Adding…" : "Add")}
          </Button>
        </div>
        <p className="text-2xs text-subtle-foreground">
          {renderTemplate(
            t(
              "An https manifest URL, {git}, or {path} on the Pult server’s machine.",
            ),
            {
              git: <code>git:&lt;url&gt;[@&lt;ref&gt;]</code>,
              path: <code>path:&lt;directory&gt;</code>,
            },
          )}
          {isGitSource
            ? ` ${t("Set a subdirectory when the repository keeps marketplace.json outside its root.")}`
            : null}
        </p>
      </div>

      <ul className="space-y-2 pt-3">
        {marketplaces.map((marketplace) => (
          <li
            key={marketplace.name}
            className="flex items-start gap-3 rounded-md border border-border p-3"
          >
            <div
              className={
                marketplace.enabled
                  ? "min-w-0 flex-1 space-y-1 text-foreground"
                  : "min-w-0 flex-1 space-y-1 text-muted-foreground"
              }
            >
              <div className="flex items-center gap-2 text-sm">
                {marketplace.displayName}
                <span className="font-mono text-2xs text-subtle-foreground">
                  {marketplace.name}
                </span>
                {marketplace.official ? (
                  <Badge variant="outline" className="text-2xs font-normal">
                    {t("Official")}
                  </Badge>
                ) : null}
              </div>
              <p className="truncate font-mono text-2xs text-subtle-foreground">
                {marketplace.source}
                {marketplace.subdirectory === null
                  ? null
                  : ` · ${fillTemplate(t("subdirectory {path}"), { path: marketplace.subdirectory })}`}
              </p>
              <p className="text-2xs text-subtle-foreground">
                {pluginCount(marketplace.entryCount)} ·{" "}
                {formatRefreshedAt(marketplace, t, language)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {marketplace.canDisable ? (
                <Switch
                  checked={marketplace.enabled}
                  disabled={setEnabled.isPending}
                  aria-label={fillTemplate(t("Enable {name}"), {
                    name: marketplace.displayName,
                  })}
                  onCheckedChange={(enabled) =>
                    setEnabled.mutate({ name: marketplace.name, enabled })
                  }
                />
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refresh.isPending || !marketplace.enabled}
                aria-label={fillTemplate(t("Refresh {name}"), {
                  name: marketplace.displayName,
                })}
                onClick={() => refresh.mutate(marketplace.name)}
              >
                {t("Refresh")}
              </Button>
              {marketplace.official ? null : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={fillTemplate(t("Remove {name}"), {
                    name: marketplace.displayName,
                  })}
                  onClick={() => setRemoving(marketplace)}
                >
                  {t("Remove")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDeleteDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setRemoving(null);
        }}
      >
        <ConfirmDeleteDialogContent
          title={fillTemplate(t("Remove {name}?"), {
            name: removing?.displayName ?? t("marketplace"),
          })}
          description={t(
            "Its catalog and cached icons are deleted. Plugins installed from it keep running as direct installs and keep checking for updates from their recorded source.",
          )}
          confirmLabel={t(remove.isPending ? "Removing…" : "Remove")}
          pending={remove.isPending}
          onConfirm={() => {
            if (removing !== null) remove.mutate(removing.name);
          }}
          onCancel={() => setRemoving(null)}
        />
      </ConfirmDeleteDialog>
    </SettingsSection>
  );
}
