import { Fragment, useState, type ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Toggle } from "@/components/ui/toggle";
import { Icon } from "@/components/ui/icon";
import { experimental_ProviderIcon as ProviderIcon } from "@pult/plugin-sdk/app";
import { compareAccounts, type Comparison } from "./usage-comparison.js";
import { formatResetCountdown, formatUsagePercent } from "./usage-format.js";
import { useRussian } from "./usage-language.js";
import { UsageMeter, StaleUsage } from "./usage-meter.js";
import { usageErrorMessage } from "./usage-feedback.js";
import { HistoryContent } from "./UsageHistory.js";
import type { UsageProvider } from "./usage-schema.js";

export function AccountComparison({
  accounts,
  unavailable,
  children,
}: {
  accounts: UsageProvider[];
  unavailable: boolean;
  children: ReactNode;
}) {
  const ru = useRussian();
  const [period, setPeriod] = useState<Comparison["period"] | "all" | null>(
    null,
  );
  const [sort, setSort] = useState<Comparison["sort"]>("usage");
  const [highOnly, setHighOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const has = (kind: Comparison["period"]) =>
    accounts.some(
      (account) =>
        account.usage?.status === "ok" &&
        account.usage.windows.some(
          (window) => window.kind === kind && window.model === null,
        ),
    );
  const fiveHour = has("five-hour");
  const weekly = has("weekly");
  if (accounts.length < 2 || (!fiveHour && !weekly)) return children;
  const provider = accounts[0]!;
  const selected =
    period === "all" || (period === "weekly" && weekly)
      ? period
      : fiveHour
        ? "five-hour"
        : "weekly";
  const rows =
    selected === "all"
      ? []
      : compareAccounts(accounts, { period: selected, sort, highOnly });
  return (
    <div className="space-y-2 py-3.5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-2 wrap-anywhere text-sm font-medium">
          <ProviderIcon
            providerKind="agent"
            provider={{ ...provider, id: provider.providerId }}
            className="size-4"
          />
          {provider.displayName}
        </h3>
        <ToggleGroup
          type="single"
          size="sm"
          className="flex-wrap justify-start"
          aria-label={ru ? "Период квоты" : "Quota period"}
          value={selected}
          onValueChange={(value) => {
            if (
              value === "all" ||
              value === "five-hour" ||
              value === "weekly"
            ) {
              setPeriod(value);
              setOpen(null);
            }
          }}
        >
          {fiveHour && (
            <ToggleGroupItem className="text-xs" value="five-hour">
              {ru ? "5 часов" : "5 hours"}
            </ToggleGroupItem>
          )}
          {weekly && (
            <ToggleGroupItem className="text-xs" value="weekly">
              {ru ? "Неделя" : "Week"}
            </ToggleGroupItem>
          )}
          <ToggleGroupItem className="text-xs" value="all">
            {ru ? "Все лимиты" : "All limits"}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {selected === "all" ? (
        children
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ToggleGroup
              type="single"
              size="sm"
              value={sort}
              aria-label={ru ? "Сортировка" : "Sort accounts"}
              onValueChange={(value) => {
                if (value === "reset" || value === "usage") setSort(value);
              }}
            >
              <ToggleGroupItem className="text-xs" value="usage">
                {ru ? "По расходу" : "By usage"}
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="reset">
                {ru ? "По сбросу" : "By reset"}
              </ToggleGroupItem>
            </ToggleGroup>
            <Toggle
              size="sm"
              variant="outline"
              className="text-xs"
              pressed={highOnly}
              onPressedChange={setHighOnly}
            >
              {highOnly && <Icon name="Check" />}
              {ru ? "От 80%" : "80% or more"}
            </Toggle>
          </div>
          <table className="w-full table-fixed text-left text-xs tabular-nums">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className="w-2/5 py-1.5 font-normal">
                  {ru ? "Аккаунт" : "Account"}
                </th>
                <th
                  scope="col"
                  aria-sort={sort === "usage" ? "descending" : undefined}
                  className="font-normal"
                >
                  {ru ? "Расход" : "Usage"}
                </th>
                <th
                  scope="col"
                  aria-sort={sort === "reset" ? "ascending" : undefined}
                  className="text-right font-normal"
                >
                  {ru ? "До сброса" : "Until reset"}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ account, quota }) => {
                const usage = account.usage;
                const name =
                  (usage?.status === "ok" ? usage.accountEmail : null) ??
                  account.accountLabel ??
                  account.id;
                const stale = unavailable || !!account.refreshError;
                const expanded = !!quota && open === quota.historyId;
                const label =
                  (ru ? "История расхода · " : "Usage history · ") + name;
                return (
                  <Fragment key={account.id}>
                    <tr className="border-t border-border">
                      <th scope="row" className="py-2 pr-2 font-medium">
                        {quota ? (
                          <button
                            type="button"
                            className="flex w-full items-center gap-1 rounded-sm text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={label}
                            aria-expanded={expanded}
                            onClick={() =>
                              setOpen(expanded ? null : quota.historyId)
                            }
                          >
                            <Icon
                              name={expanded ? "ChevronDown" : "ChevronRight"}
                              className="size-3.5 shrink-0"
                            />
                            <span className="min-w-0 wrap-anywhere">
                              {name}
                            </span>
                          </button>
                        ) : (
                          <span className="block wrap-anywhere">{name}</span>
                        )}
                      </th>
                      <td>
                        {quota ? (
                          <div className="flex items-center gap-1.5">
                            <UsageMeter
                              usedPercent={quota.usedPercent}
                              stale={stale}
                            />
                            <span>
                              {formatUsagePercent(quota.usedPercent, ru)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">
                            {ru ? "Нет данных" : "No data"}
                          </span>
                        )}
                      </td>
                      <td className="pl-1 text-right text-muted-foreground">
                        {formatResetCountdown(quota?.resetsAt ?? null, ru) ??
                          "—"}
                      </td>
                    </tr>
                    {stale && usage?.status === "ok" && (
                      <tr>
                        <td colSpan={3} className="pb-2">
                          <StaleUsage
                            observedAt={usage.observedAt}
                            error={account.refreshError}
                          />
                        </td>
                      </tr>
                    )}
                    {usage &&
                      usage.status !== "ok" &&
                      usage.status !== "not_installed" && (
                        <tr>
                          <td
                            colSpan={3}
                            className="wrap-anywhere pb-2 text-muted-foreground"
                          >
                            {usage.status === "expired"
                              ? ru
                                ? "Сессия истекла. Войди снова."
                                : account.expiredHint
                              : usage.status === "unauthenticated"
                                ? ru
                                  ? "Войди в аккаунт."
                                  : account.signInHint
                                : usageErrorMessage(usage.message, ru)}
                          </td>
                        </tr>
                      )}
                    {expanded && usage?.status === "ok" && (
                      <tr>
                        <td colSpan={3} className="pb-3">
                          <HistoryContent
                            key={quota.historyId}
                            historyId={quota.historyId}
                            observedAt={usage.observedAt}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!rows.length && (
                <tr>
                  <td colSpan={3} className="py-2 text-muted-foreground">
                    {ru
                      ? "Ни один аккаунт не достиг порога."
                      : "No accounts reached the threshold."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
