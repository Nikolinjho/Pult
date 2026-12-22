import { settingDescriptions } from "@/components/settings/setting-descriptions";
import { useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import {
  defaultAppSettings,
  IDLE_PROVIDER_SESSION_TIMEOUT_MINUTES,
  type AppSettings,
  type CompletedTurnDisplay,
  type ProviderInfo,
} from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { Switch } from "@pult/shared-ui/switch";
import {
  SettingsBadge,
  SettingsRow,
  SettingsRowList,
  SettingsSection,
  SettingsWithControl,
} from "@/components/ui/settings-section";
import { ProviderIcon } from "@/components/plugin/ProviderIcon";
import { useSetProviderEnabled } from "@/hooks/mutations/provider-mutations";
import {
  useSystemProviderCatalog,
  useSystemProviders,
} from "@/hooks/queries/system-queries";
import {
  SETTINGS_DROPDOWN_CONTENT_CLASS,
  SETTINGS_DROPDOWN_TRIGGER_CLASS,
} from "./settings-dropdown";
import {
  SortableSettingsRowList,
  useSortableSettingsRow,
} from "./sortable-settings-rows";
import {
  fillTemplate,
  pluralLabel,
  useLanguage,
  useTranslate,
} from "@/lib/i18n";
import { useSettingsTranslate } from "./settings-i18n";
import type { InterfaceLanguage } from "@pult/domain";

function idleTimeoutLabel(
  minutes: number,
  language: InterfaceLanguage,
): string {
  if (minutes === 0) return language === "ru" ? "Сразу" : "ASAP";
  return pluralLabel(language, minutes, {
    en: ["{count} minute", "{count} minutes"],
    ru: ["{count} минута", "{count} минуты", "{count} минут"],
  });
}

interface ProvidersSettingsSectionProps {
  disabled: boolean;
  generalSettings: AppSettings;
  onGeneralSettingsChange: (
    patch: Partial<AppSettings>,
  ) => Promise<unknown> | void;
}

function applyProviderOrder(
  providers: readonly ProviderInfo[],
  ids: readonly string[] | null,
): readonly ProviderInfo[] {
  if (
    ids === null ||
    providers.length !== ids.length ||
    providers.some((provider) => !ids.includes(provider.id))
  ) {
    return providers;
  }
  const providersById = new Map(
    providers.map((provider) => [provider.id, provider]),
  );
  return ids.flatMap((id) => {
    const provider = providersById.get(id);
    return provider === undefined ? [] : [provider];
  });
}

export function reorderProviderIds(
  ids: readonly string[],
  activeId: string,
  overId: string,
): string[] | null {
  const activeIndex = ids.indexOf(activeId);
  const overIndex = ids.indexOf(overId);
  if (activeIndex === -1 || overIndex === -1 || activeIndex === overIndex) {
    return null;
  }
  return arrayMove([...ids], activeIndex, overIndex);
}

function withProviderCompletedTurnDisplay(
  settings: AppSettings,
  provider: ProviderInfo,
  display: CompletedTurnDisplay,
): Pick<AppSettings, "providerCompletedTurnDisplay"> {
  const overrides = Object.fromEntries(
    Object.entries(settings.providerCompletedTurnDisplay).filter(
      ([providerId]) => providerId !== provider.id,
    ),
  );
  return {
    providerCompletedTurnDisplay:
      display === provider.completedTurnDisplay
        ? overrides
        : { ...overrides, [provider.id]: display },
  };
}

function ProviderRowIcon({
  provider,
}: {
  provider: Pick<ProviderInfo, "id" | "logoUrl"> &
    Partial<Pick<ProviderInfo, "icon" | "strings">>;
}) {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center">
      <ProviderIcon
        providerKind="agent"
        provider={provider}
        className={COARSE_POINTER_ICON_SIZE_CLASS}
      />
    </span>
  );
}

function ProviderActionsMenu({
  provider,
  enabled,
  isDefault,
  disabled,
  onToggle,
  onMakeDefault,
}: {
  provider: Pick<ProviderInfo, "displayName">;
  enabled: boolean;
  isDefault: boolean;
  disabled: boolean;
  onToggle: () => void;
  onMakeDefault: (() => void) | null;
}) {
  const t = useTranslate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 text-muted-foreground data-[state=open]:bg-state-active data-[state=open]:text-foreground"
          aria-label={fillTemplate(t("Actions for {name}"), {
            name: provider.displayName,
          })}
        >
          <Icon name="MoreHorizontal" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" mobileTitle={provider.displayName}>
        {enabled ? (
          <DropdownMenuCheckboxItem
            checked={isDefault}
            disabled={disabled || onMakeDefault === null}
            onCheckedChange={(checked) => {
              if (checked) onMakeDefault?.();
            }}
          >
            {t("Default")}
          </DropdownMenuCheckboxItem>
        ) : null}
        <DropdownMenuItem
          disabled={disabled}
          onSelect={onToggle}
          variant={enabled ? "destructive" : "default"}
        >
          {t(enabled ? "Disable" : "Enable")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface SortableProviderRowProps {
  disabled: boolean;
  generalSettings: AppSettings;
  index: number;
  onGeneralSettingsChange: ProvidersSettingsSectionProps["onGeneralSettingsChange"];
  provider: ProviderInfo;
  onDisable: () => void;
}

function SortableProviderRow({
  disabled,
  generalSettings,
  index,
  onGeneralSettingsChange,
  provider,
  onDisable,
}: SortableProviderRowProps) {
  const t = useTranslate();
  const { setNodeRef, style, isDragging, handle } = useSortableSettingsRow({
    id: provider.id,
    disabled,
    label: provider.displayName,
  });
  const isDefault =
    generalSettings.defaultProviderId === provider.id ||
    (generalSettings.defaultProviderId === null && index === 0);

  return (
    <SettingsRow
      ref={setNodeRef}
      data-settings-anchor={provider.id}
      style={style}
      className={cn(
        "group/provider-row",
        isDragging && "relative z-10 rounded-md bg-card opacity-90 shadow-lift",
      )}
    >
      {handle}
      <ProviderRowIcon provider={provider} />
      <span className="min-w-0 flex-1 truncate font-medium">
        {provider.displayName}
      </span>
      {!provider.available ? (
        <SettingsBadge>{t("Unavailable")}</SettingsBadge>
      ) : isDefault ? (
        <SettingsBadge>{t("Default")}</SettingsBadge>
      ) : null}
      <ProviderActionsMenu
        provider={provider}
        enabled
        isDefault={isDefault}
        disabled={disabled}
        onToggle={onDisable}
        onMakeDefault={
          provider.available
            ? () => {
                void onGeneralSettingsChange({
                  defaultProviderId: provider.id,
                });
              }
            : null
        }
      />
    </SettingsRow>
  );
}

interface CompletedTurnDisplayRowProps {
  disabled: boolean;
  generalSettings: AppSettings;
  onGeneralSettingsChange: ProvidersSettingsSectionProps["onGeneralSettingsChange"];
  provider: ProviderInfo;
}

function CompletedTurnDisplayRow({
  disabled,
  generalSettings,
  onGeneralSettingsChange,
  provider,
}: CompletedTurnDisplayRowProps) {
  const t = useTranslate();
  const display =
    generalSettings.providerCompletedTurnDisplay[provider.id] ??
    provider.completedTurnDisplay;
  return (
    <SettingsRow>
      <ProviderRowIcon provider={provider} />
      <span className="min-w-0 flex-1 truncate font-medium">
        {provider.displayName}
      </span>
      <Switch
        checked={display === "collapse"}
        disabled={disabled}
        aria-label={fillTemplate(t("Collapse finished {name} turns"), {
          name: provider.displayName,
        })}
        onCheckedChange={(checked) =>
          void onGeneralSettingsChange(
            withProviderCompletedTurnDisplay(
              generalSettings,
              provider,
              checked ? "collapse" : "flat",
            ),
          )
        }
      />
    </SettingsRow>
  );
}

export function ProvidersSettingsSection({
  disabled,
  generalSettings,
  onGeneralSettingsChange,
}: ProvidersSettingsSectionProps) {
  const t = useSettingsTranslate();
  const language = useLanguage();
  const providersQuery = useSystemProviders();
  const catalogQuery = useSystemProviderCatalog();
  const setEnabled = useSetProviderEnabled();
  const catalog = catalogQuery.data ?? [];
  const disabledProviders = catalog.filter(
    (provider) => !provider.enabled || !provider.pluginEnabled,
  );
  const controlsDisabled = disabled || setEnabled.isPending;
  const serverProviders: ProviderInfo[] = providersQuery.data ?? [];
  const [optimisticOrder, setOptimisticOrder] = useState<string[] | null>(null);
  const providers = applyProviderOrder(serverProviders, optimisticOrder);
  const ids = providers.map((provider) => provider.id);

  const handleReorder = (activeId: string, overId: string): void => {
    const next = reorderProviderIds(ids, activeId, overId);
    if (next === null) return;
    setOptimisticOrder(next);
    let write: Promise<unknown> | void;
    try {
      write = onGeneralSettingsChange({
        providerOrder: next,
      });
    } catch {
      setOptimisticOrder(null);
      return;
    }
    void Promise.resolve(write)
      .catch(() => undefined)
      .finally(() => setOptimisticOrder(null));
  };

  return (
    <>
      <SettingsSection
        title="Providers"
        description="Choose which agents you use in Pult. Drag to reorder them in provider pickers."
      >
        {providersQuery.isPending ? (
          <p className="text-sm text-muted-foreground">
            {t("Loading providers…")}
          </p>
        ) : providers.length === 0 && disabledProviders.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(
              "No providers available. Install a provider plugin in Settings → Plugins.",
            )}
          </p>
        ) : (
          <SortableSettingsRowList
            ids={ids}
            disabled={disabled}
            onReorder={handleReorder}
          >
            {providers.map((provider, index) => (
              <SortableProviderRow
                key={provider.id}
                disabled={controlsDisabled}
                onDisable={() =>
                  setEnabled.mutate({ providerId: provider.id, enabled: false })
                }
                generalSettings={generalSettings}
                index={index}
                onGeneralSettingsChange={onGeneralSettingsChange}
                provider={provider}
              />
            ))}
            {disabledProviders.map((provider) => (
              <SettingsRow
                key={provider.id}
                data-settings-anchor={provider.id}
                className="text-muted-foreground"
              >
                <span className="-ml-2 w-7 shrink-0" aria-hidden="true" />
                <span className="shrink-0 opacity-60 grayscale">
                  <ProviderRowIcon provider={provider.info ?? provider} />
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">
                  {provider.displayName}
                </span>
                <SettingsBadge>{t("Disabled")}</SettingsBadge>
                <ProviderActionsMenu
                  provider={provider}
                  enabled={false}
                  isDefault={false}
                  disabled={controlsDisabled}
                  onToggle={() =>
                    setEnabled.mutate({
                      providerId: provider.id,
                      enabled: true,
                    })
                  }
                  onMakeDefault={null}
                />
              </SettingsRow>
            ))}
          </SortableSettingsRowList>
        )}
      </SettingsSection>
      <SettingsSection title="Configuration">
        <div className="space-y-5">
          <SettingsWithControl
            label="Allow faster service tiers"
            description={settingDescriptions["Allow faster service tiers"]}
          >
            <Switch
              checked={generalSettings.allowFastServiceTier}
              disabled={disabled}
              onCheckedChange={(enabled) =>
                void onGeneralSettingsChange({
                  allowFastServiceTier: enabled,
                })
              }
              aria-label={t("Allow faster service tiers")}
            />
          </SettingsWithControl>
          <SettingsWithControl
            label="Release idle agent sessions"
            description={settingDescriptions["Release idle agent sessions"]}
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={SETTINGS_DROPDOWN_TRIGGER_CLASS}
                  disabled={disabled}
                  aria-label={`${t("Release idle agent sessions")}: ${idleTimeoutLabel(generalSettings.idleProviderSessionTimeoutMinutes, language)}`}
                >
                  {idleTimeoutLabel(
                    generalSettings.idleProviderSessionTimeoutMinutes,
                    language,
                  )}
                  <Icon
                    name="ChevronDown"
                    className="size-3.5 text-muted-foreground"
                  />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className={SETTINGS_DROPDOWN_CONTENT_CLASS}
              >
                {IDLE_PROVIDER_SESSION_TIMEOUT_MINUTES.map((minutes) => (
                  <DropdownMenuItem
                    key={minutes}
                    role="menuitemradio"
                    aria-checked={
                      minutes ===
                      generalSettings.idleProviderSessionTimeoutMinutes
                    }
                    onSelect={() =>
                      void onGeneralSettingsChange({
                        idleProviderSessionTimeoutMinutes: minutes,
                      })
                    }
                  >
                    {minutes ===
                    defaultAppSettings.idleProviderSessionTimeoutMinutes
                      ? fillTemplate(t("{value} (default)"), {
                          value: idleTimeoutLabel(minutes, language),
                        })
                      : idleTimeoutLabel(minutes, language)}
                    <Icon
                      name="Check"
                      className={cn(
                        "ml-auto",
                        minutes !==
                          generalSettings.idleProviderSessionTimeoutMinutes &&
                          "opacity-0",
                        COARSE_POINTER_ICON_SIZE_CLASS,
                      )}
                    />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </SettingsWithControl>
        </div>
        {providers.length === 0 ? null : (
          <div className="mt-4 space-y-3 border-t border-border pt-4">
            <div>
              <h3
                data-settings-anchor="Collapse finished turns"
                className="text-sm font-medium text-foreground"
              >
                {t("Collapse finished turns")}
              </h3>
              <p className="mt-0.5 text-xs leading-snug text-subtle-foreground">
                {t(settingDescriptions["Collapse finished turns"])}
              </p>
            </div>
            <SettingsRowList>
              {providers.map((provider) => (
                <CompletedTurnDisplayRow
                  key={provider.id}
                  disabled={disabled}
                  generalSettings={generalSettings}
                  onGeneralSettingsChange={onGeneralSettingsChange}
                  provider={provider}
                />
              ))}
            </SettingsRowList>
          </div>
        )}
      </SettingsSection>
    </>
  );
}
