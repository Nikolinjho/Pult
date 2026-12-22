import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  useRpc,
  experimental_ProviderIcon as ProviderIcon,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { AccountComparison } from "./AccountComparison.js";
import {
  formatUsageReset,
  formatUsagePercent,
  formatUsdCents,
  usageLabel,
} from "./usage-format.js";
import { UsageLanguage, useRussian } from "./usage-language.js";
import { StaleUsage, UsageMeter } from "./usage-meter.js";
import { UsageHistory } from "./UsageHistory.js";
import type { providerUsageRpcContract, UsageRequest } from "./server.js";
import {
  emptyUsageMessage,
  hasReportedUsage,
  offlineUsageMessage,
  UsageFeedback,
  usageFeedbackMessages,
  usageErrorMessage,
} from "./usage-feedback.js";
import {
  selectUsageMachine,
  type UsageMachine,
  type UsageProvider,
  type ProviderUsage,
  type UsageSnapshot,
  type UsageWindow,
} from "./usage-schema.js";
function SettingsBadge({ children }: { children: ReactNode }) {
  return (
    <span className="max-w-full rounded-sm bg-muted wrap-anywhere px-1.5 py-0.5 text-2xs leading-none text-subtle-foreground">
      {children}
    </span>
  );
}

interface ProviderConfig {
  name: string;
  providerId: string;
  signInHint: string;
  expiredHint: string;
  provider: UsageProvider;
}

function UsageWindowRow({
  window,
  stale,
  observedAt,
}: {
  window: UsageWindow;
  stale: boolean;
  observedAt: number | null;
}) {
  const ru = useRussian();
  const reset = formatUsageReset(window.resetsAt, ru);
  const value = window.cost
    ? `${formatUsdCents(window.cost.usedUsdCents, true, ru)} / ${formatUsdCents(window.cost.limitUsdCents, false, ru)}`
    : ru
      ? `Использовано ${formatUsagePercent(window.usedPercent, ru)}`
      : `${formatUsagePercent(window.usedPercent, ru)} used`;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs text-foreground">
          {usageLabel(window, ru)}
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {value}
        </span>
      </div>
      <UsageMeter usedPercent={window.usedPercent} stale={stale} />
      <div className="flex flex-wrap items-center justify-between gap-1">
        {reset && <p className="text-xs text-muted-foreground">{reset}</p>}
        <UsageHistory quota={window} observedAt={observedAt} />
      </div>
    </div>
  );
}

interface ProviderUsageBlockProps {
  refreshError?: string;
  accountLabel?: string;
  config: ProviderConfig;
  usage: ProviderUsage | undefined;
  isLoading: boolean;
  isError: boolean;
}

interface UsageLocation {
  id: string;
  name: string;
  kind: "host" | "source";
  disabled: boolean;
}

function UsageLocationPicker({
  locations,
  selectedLocationId,
  onSelectLocation,
}: {
  locations: readonly UsageLocation[];
  selectedLocationId: string | null;
  onSelectLocation: (locationId: string) => void;
}) {
  const ru = useRussian();
  const selectedLocation =
    locations.find((location) => location.id === selectedLocationId) ??
    locations[0];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="max-w-48 gap-1.5"
          aria-label={[
            ru ? "Источник данных" : "Usage source",
            selectedLocation?.name,
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <Icon
            name={selectedLocation?.kind === "source" ? "Layers" : "Laptop"}
            className="size-3.5 shrink-0"
          />
          <span className="min-w-0 truncate">
            {selectedLocation?.name ?? "Source"}
          </span>
          <Icon name="ChevronDown" className="size-3.5 shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        mobileTitle={ru ? "Источник данных" : "Usage source"}
      >
        {locations.map((location) => {
          const connected = !location.disabled;
          return (
            <DropdownMenuItem
              key={location.id}
              role="menuitemradio"
              aria-checked={location.id === selectedLocation?.id}
              disabled={!connected}
              onSelect={() => onSelectLocation(location.id)}
              className="flex items-center gap-2"
            >
              <Icon
                name={location.kind === "source" ? "Layers" : "Laptop"}
                className="size-3.5 shrink-0"
              />
              <span className="min-w-0 flex-1 wrap-anywhere whitespace-normal">
                {location.name}
              </span>
              {location.id === selectedLocation?.id ? (
                <Icon name="Check" className="size-3.5 shrink-0" />
              ) : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ProviderUsageBlock({
  refreshError,
  accountLabel,
  config,
  usage,
  isLoading,
  isError,
}: ProviderUsageBlockProps) {
  const stale = isError || !!refreshError;
  const planLabel = usage?.status === "ok" ? usage.planLabel : null;
  const accountEmail =
    accountLabel ?? (usage?.status === "ok" ? usage.accountEmail : null);
  const headingId = useId();
  const showsUsageWindows = usage?.status === "ok" && usage.windows.length > 0;

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3.5 py-3.5 first:pt-0 last:pb-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span aria-hidden="true" className="mt-0.5 shrink-0">
            <ProviderIcon
              providerKind="agent"
              provider={{ ...config.provider, id: config.providerId }}
              className="size-4"
            />
          </span>
          <div className="min-w-0 flex-1">
            <h3
              id={headingId}
              className="text-sm font-semibold text-foreground"
            >
              {config.name}
            </h3>
            {accountEmail && accountEmail !== config.name ? (
              <p className="wrap-anywhere text-xs text-muted-foreground">
                {accountEmail}
              </p>
            ) : null}
            {showsUsageWindows && stale ? (
              <StaleUsage observedAt={usage.observedAt} error={refreshError} />
            ) : null}
            {!showsUsageWindows ? (
              <div className={accountEmail ? "mt-1.5" : undefined}>
                <ProviderUsageBody
                  config={config}
                  usage={usage}
                  isLoading={isLoading}
                  isError={isError}
                />
              </div>
            ) : null}
          </div>
        </div>
        {planLabel ? <SettingsBadge>{planLabel}</SettingsBadge> : null}
      </div>
      {showsUsageWindows ? (
        <div className="pl-6">
          <ProviderUsageBody
            config={config}
            usage={usage}
            isLoading={isLoading}
            isError={stale}
          />
        </div>
      ) : null}
    </section>
  );
}

function UsageResourceGroup({
  config,
  resources,
  isLoading,
  isError,
}: {
  config: ProviderConfig;
  resources: UsageProvider[];
  isLoading: boolean;
  isError: boolean;
}) {
  return (
    <AccountComparison accounts={resources} unavailable={isError}>
      <div className="py-3.5 first:pt-0 last:pb-0">
        {resources.map((resource) => {
          const email =
            resource.usage?.status === "ok"
              ? (resource.usage.accountEmail ?? resource.accountLabel)
              : resource.accountLabel;
          const usage = resource.usage ?? undefined;
          return (
            <ProviderUsageBlock
              key={resource.id}
              refreshError={resource.refreshError}
              accountLabel={email ?? undefined}
              config={config}
              usage={usage}
              isLoading={isLoading}
              isError={isError}
            />
          );
        })}
      </div>
    </AccountComparison>
  );
}

function ProviderUsageBody({
  config,
  usage,
  isLoading,
  isError,
}: ProviderUsageBlockProps) {
  const ru = useRussian();
  if (isError && !usage) {
    return (
      <p className="text-xs text-muted-foreground">
        {usageFeedbackMessages(ru).unavailable}
      </p>
    );
  }
  if (!usage) {
    return (
      <p className="text-xs text-muted-foreground">
        {isLoading
          ? usageFeedbackMessages(ru).loading
          : ru
            ? "Нет данных о квоте."
            : "Usage not provided."}
      </p>
    );
  }
  switch (usage.status) {
    case "ok":
      if (usage.windows.length === 0) {
        return (
          <p className="text-xs text-muted-foreground">
            {ru
              ? "Для этого тарифа нет данных о лимитах."
              : "No usage limits reported for this plan."}
          </p>
        );
      }
      return (
        <div className="space-y-3.5">
          {usage.windows.map((window) => (
            <UsageWindowRow
              key={window.historyId}
              window={window}
              stale={isError}
              observedAt={usage.observedAt}
            />
          ))}
        </div>
      );
    case "not_installed":
      return (
        <p className="text-xs text-muted-foreground">
          {ru
            ? "Не установлен на этой машине."
            : "Not installed on this machine."}
        </p>
      );
    case "unauthenticated":
      return (
        <p className="text-xs text-muted-foreground">
          {ru ? "Войди в аккаунт." : config.signInHint}
        </p>
      );
    case "expired":
      return (
        <p className="text-xs text-muted-foreground">
          {ru ? "Сессия истекла. Войди снова." : config.expiredHint}
        </p>
      );
    case "error":
      return (
        <p className="wrap-anywhere text-xs text-muted-foreground">
          {usageErrorMessage(usage.message, ru)}
        </p>
      );
    default:
      return null;
  }
}

export function UsageSettingsContent({
  machines,
  selectedId,
  loading,
  error,
  onSelect,
  onRefresh,
}: {
  machines: UsageMachine[];
  selectedId: string | null;
  loading: boolean;
  error: boolean;
  onSelect: (machineId: string) => void;
  onRefresh: () => void;
}) {
  const ru = useRussian();
  const selected = selectUsageMachine(machines, selectedId, null);
  const groups = new Map<string, UsageProvider[]>();
  for (const provider of selected?.providers ?? []) {
    if (provider.usage?.status === "not_installed") continue;
    const group = groups.get(provider.providerId);
    if (group) group.push(provider);
    else groups.set(provider.providerId, [provider]);
  }
  const retry =
    error ||
    !!selected?.error ||
    selected?.providers.some(
      (account) => account.refreshError || account.usage?.status === "error",
    );
  const notice =
    selected?.status === "disconnected"
      ? offlineUsageMessage(selected, hasReportedUsage(selected.providers), ru)
      : error || selected?.error
        ? hasReportedUsage(selected?.providers ?? [])
          ? usageFeedbackMessages(ru).refreshFailed
          : usageFeedbackMessages(ru).loadFailed
        : selected === null
          ? loading
            ? usageFeedbackMessages(ru).loading
            : usageFeedbackMessages(ru).noSources
          : groups.size === 0
            ? emptyUsageMessage(selected, ru)
            : null;
  return (
    <section className="@container/usage-settings space-y-3">
      <div
        className={cn(
          machines.length > 1
            ? "flex flex-col gap-3 @min-[36rem]/usage-settings:flex-row @min-[36rem]/usage-settings:justify-between @min-[36rem]/usage-settings:gap-4 @min-[36rem]/usage-settings:items-start"
            : "flex flex-row items-start justify-between gap-4",
        )}
      >
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="min-w-0 text-sm font-semibold text-foreground">
              {ru ? "Лимиты providers" : "Usage limits"}
            </h2>
          </div>
          <p className="mt-0.5 text-xs leading-normal text-subtle-foreground">
            {ru
              ? "Расход квот по подпискам."
              : "Your provider subscription usage."}
          </p>
        </div>
        <div className="max-w-full self-start">
          <div className="flex flex-wrap items-center gap-1">
            {machines.length > 1 ? (
              <UsageLocationPicker
                locations={machines.map((machine) => ({
                  id: machine.id,
                  name: machine.displayName,
                  kind: machine.id.startsWith("source:") ? "source" : "host",
                  disabled: machine.status !== "connected",
                }))}
                selectedLocationId={selected?.id ?? null}
                onSelectLocation={onSelect}
              />
            ) : null}
            <Button
              variant="ghost"
              size={retry ? "sm" : "icon"}
              className={cn(
                "text-muted-foreground hover:text-foreground",
                !retry && "size-7",
              )}
              disabled={loading}
              onClick={onRefresh}
              aria-label={
                ru
                  ? loading
                    ? "Обновляем квоты"
                    : "Обновить квоты"
                  : loading
                    ? "Refreshing usage data"
                    : "Refresh usage data"
              }
            >
              <Icon
                name="RotateCcw"
                className={cn(
                  "size-3.5",
                  loading && "motion-safe:animate-spin",
                )}
              />
              {retry &&
                (ru
                  ? loading
                    ? "Обновляем…"
                    : "Обновить"
                  : loading
                    ? "Refreshing…"
                    : "Refresh")}
            </Button>
          </div>
        </div>
      </div>
      <div className="rounded-lg border border-border bg-card px-4 py-3.5">
        {notice ? (
          <UsageFeedback
            message={notice}
            loading={notice === usageFeedbackMessages(ru).loading}
            className={groups.size > 0 ? "mb-3" : undefined}
          />
        ) : null}
        <div className="divide-y divide-border">
          {[...groups].map(([id, resources]) => {
            const provider = resources[0]!;
            return (
              <UsageResourceGroup
                key={JSON.stringify([selected?.id, id])}
                config={{
                  name: provider.displayName,
                  providerId: id,
                  signInHint: provider.signInHint,
                  expiredHint: provider.expiredHint,
                  provider,
                }}
                resources={resources}
                isLoading={loading}
                isError={
                  error ||
                  Boolean(selected?.error) ||
                  selected?.status === "disconnected"
                }
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}

interface UsageLoadTarget {
  disposed: () => boolean;
  setMachines: (machines: UsageMachine[]) => void;
  setError: (error: boolean) => void;
}

export async function loadUsage(
  getUsage: (input: UsageRequest) => Promise<UsageSnapshot>,
  selectedId: string | null,
  force: boolean,
  target: UsageLoadTarget,
): Promise<void> {
  try {
    const inventory = await getUsage({
      force: false,
      machineIds: null,
      providerIds: [],
      maxAgeMs: 60_000,
    });
    if (target.disposed()) return;
    target.setMachines(inventory.machines);
    const selected = selectUsageMachine(inventory.machines, selectedId, null);
    const providerIds = [
      ...new Set(selected?.providers.map((provider) => provider.providerId)),
    ];
    if (selected && selected.status === "connected" && providerIds.length > 0) {
      const result = await getUsage({
        force,
        machineIds: [selected.id],
        providerIds,
        maxAgeMs: 60_000,
      });
      if (target.disposed()) return;
      target.setMachines(result.machines);
    }
    target.setError(false);
  } catch {
    if (!target.disposed()) target.setError(true);
  }
}

export function UsageSettings() {
  const rpc = useRpc<typeof providerUsageRpcContract>();
  const [machines, setMachines] = useState<UsageMachine[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const forceGeneration = useRef(0);
  useEffect(() => {
    const request = { disposed: false, running: false };
    const force = refresh > forceGeneration.current;
    forceGeneration.current = refresh;
    async function load(force: boolean) {
      if (request.running) return;
      request.running = true;
      setLoading(true);
      try {
        await loadUsage(
          (input) => rpc.call("getUsage", input),
          selectedId,
          force,
          { disposed: () => request.disposed, setMachines, setError },
        );
      } finally {
        request.running = false;
        if (!request.disposed) setLoading(false);
      }
    }
    void load(force);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, 60_000);
    return () => {
      request.disposed = true;
      window.clearInterval(timer);
    };
  }, [rpc, selectedId, refresh]);
  return (
    <UsageLanguage>
      <UsageSettingsContent
        machines={machines}
        selectedId={selectedId}
        loading={loading}
        error={error}
        onSelect={setSelectedId}
        onRefresh={() => setRefresh((value) => value + 1)}
      />
    </UsageLanguage>
  );
}
