import { useEffect, useId, useState } from "react";
import { useSdk, type PluginBrowserPultSdk } from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import {
  formatEstimatedUsd,
  formatReportDate,
  formatTokens,
} from "./usage-format.js";
import { UsageLanguage, useRussian } from "./usage-language.js";

export type UsageReportData = Awaited<
  ReturnType<PluginBrowserPultSdk["system"]["experimental_usageReport"]>
>;
type ReportAmounts = UsageReportData["totals"];
type ReportDays = UsageReportData["days"];
type ReportGrouping = UsageReportData["by"];

export type UsageReportState =
  | { status: "loading"; report: UsageReportData | null }
  | { status: "ready"; report: UsageReportData }
  | { status: "failed" };

const PERIODS: readonly ReportDays[] = [7, 30, 90];
const GROUPINGS: readonly ReportGrouping[] = ["model", "project"];

function groupingLabel(by: ReportGrouping, ru: boolean): string {
  if (by === "project") return ru ? "По проектам" : "By project";
  return ru ? "По моделям" : "By model";
}

function CostCell({ amounts }: { amounts: ReportAmounts }) {
  const ru = useRussian();
  if (amounts.estimatedCostUsd === null)
    return (
      <span className="text-muted-foreground">
        {ru ? "нет цены" : "no price"}
      </span>
    );
  return (
    <>
      {formatEstimatedUsd(amounts.estimatedCostUsd, ru)}
      {amounts.unpricedTokens > 0 && (
        <span className="block font-normal text-muted-foreground">
          {ru ? "без цены: " : "unpriced: "}
          {formatTokens(amounts.unpricedTokens, ru)}
        </span>
      )}
    </>
  );
}

function ReportTable({ report }: { report: UsageReportData }) {
  const ru = useRussian();
  const unnamed =
    report.by === "project"
      ? ru
        ? "Удалённый проект"
        : "Deleted project"
      : ru
        ? "Неизвестная модель"
        : "Unknown model";
  return (
    <table className="w-full table-fixed text-left text-xs tabular-nums">
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="w-1/2 pb-1.5 font-normal">
            {report.by === "project"
              ? ru
                ? "Проект"
                : "Project"
              : ru
                ? "Модель"
                : "Model"}
          </th>
          <th scope="col" className="pb-1.5 text-right font-normal">
            {ru ? "Токены" : "Tokens"}
          </th>
          <th scope="col" className="pb-1.5 text-right font-normal">
            {ru ? "Оценка" : "Estimate"}
          </th>
        </tr>
      </thead>
      <tbody>
        {report.rows.map((row) => (
          <tr key={row.id ?? ""} className="border-t border-border align-top">
            <th scope="row" className="py-2 pr-2 font-medium">
              <span className="block wrap-anywhere">{row.name ?? unnamed}</span>
              <span
                aria-hidden="true"
                className="mt-1 block h-1 min-w-0.5 rounded-full bg-primary"
                style={{
                  width: `${(100 * row.totalTokens) / report.totals.totalTokens}%`,
                }}
              />
            </th>
            <td className="py-2 text-right">
              {formatTokens(row.totalTokens, ru)}
            </td>
            <td className="py-2 pl-1 text-right">
              <CostCell amounts={row} />
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-border align-top font-medium">
          <th scope="row" className="pt-2 pr-2 font-medium">
            {ru ? "Итого" : "Total"}
          </th>
          <td className="pt-2 text-right">
            {formatTokens(report.totals.totalTokens, ru)}
          </td>
          <td className="pt-2 pl-1 text-right">
            <CostCell amounts={report.totals} />
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function ReportNotes({ report }: { report: UsageReportData }) {
  const ru = useRussian();
  const priced = formatReportDate(report.pricesCheckedAt, ru, "UTC");
  return (
    <p className="text-xs leading-normal text-subtle-foreground">
      {ru
        ? `Оценка по ценам API на ${priced}, а не счёт за подписку.`
        : `Estimated at API prices as of ${priced}, not a subscription bill.`}
      {report.trackedSince !== null &&
        (ru
          ? ` Учёт ведётся с ${formatReportDate(report.trackedSince, ru)}, записи хранятся 90 дней.`
          : ` Recorded since ${formatReportDate(report.trackedSince, ru)} and kept for 90 days.`)}
    </p>
  );
}

export function UsageReportContent({
  days,
  by,
  state,
  onDaysChange,
  onGroupingChange,
  onRetry,
}: {
  days: ReportDays;
  by: ReportGrouping;
  state: UsageReportState;
  onDaysChange: (days: ReportDays) => void;
  onGroupingChange: (by: ReportGrouping) => void;
  onRetry: () => void;
}) {
  const ru = useRussian();
  const headingId = useId();
  const report = state.status === "failed" ? null : state.report;
  const loading = state.status === "loading";
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div>
        <h2 id={headingId} className="text-sm font-semibold text-foreground">
          {ru ? "Расход токенов" : "Token usage"}
        </h2>
        <p className="mt-0.5 text-xs leading-normal text-subtle-foreground">
          {ru
            ? "Токены всех тредов и примерная стоимость."
            : "Tokens across all threads and an estimated cost."}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ToggleGroup
          type="single"
          size="sm"
          className="flex-wrap justify-start"
          aria-label={ru ? "Период расхода" : "Usage period"}
          value={String(days)}
          onValueChange={(value) => {
            const next = PERIODS.find((period) => String(period) === value);
            if (next !== undefined) onDaysChange(next);
          }}
        >
          {PERIODS.map((period) => (
            <ToggleGroupItem
              key={period}
              className="text-xs"
              value={String(period)}
            >
              {ru ? `${period} дней` : `${period} days`}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup
          type="single"
          size="sm"
          className="flex-wrap justify-start"
          aria-label={ru ? "Группировка расхода" : "Group usage"}
          value={by}
          onValueChange={(value) => {
            const next = GROUPINGS.find((grouping) => grouping === value);
            if (next !== undefined) onGroupingChange(next);
          }}
        >
          {GROUPINGS.map((grouping) => (
            <ToggleGroupItem
              key={grouping}
              className="text-xs"
              value={grouping}
            >
              {groupingLabel(grouping, ru)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div
        aria-busy={loading}
        className={cn(
          "rounded-lg border border-border bg-card px-4 py-3.5",
          loading && report !== null && "opacity-60",
        )}
      >
        {state.status === "failed" ? (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 text-xs"
          >
            {ru ? "Не удалось прочитать расход." : "Couldn’t read token usage."}
            <Button type="button" size="sm" variant="outline" onClick={onRetry}>
              {ru ? "Повторить" : "Retry"}
            </Button>
          </div>
        ) : report === null ? (
          <p role="status" className="text-xs text-muted-foreground">
            {ru ? "Считаю расход…" : "Reading token usage…"}
          </p>
        ) : report.rows.length === 0 ? (
          <p role="status" className="text-xs text-muted-foreground">
            {ru
              ? "За этот период расхода нет."
              : "No usage recorded for this period."}
          </p>
        ) : (
          <ReportTable report={report} />
        )}
      </div>
      {report !== null && <ReportNotes report={report} />}
    </section>
  );
}

function UsageReport() {
  const sdk = useSdk();
  const [days, setDays] = useState<ReportDays>(7);
  const [by, setBy] = useState<ReportGrouping>("model");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<UsageReportState>({
    status: "loading",
    report: null,
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState((previous) => ({
      status: "loading",
      report: previous.status === "failed" ? null : previous.report,
    }));
    void sdk.system.experimental_usageReport({ days, by, signal }).then(
      (report) => {
        if (!signal.aborted) setState({ status: "ready", report });
      },
      () => {
        if (!signal.aborted) setState({ status: "failed" });
      },
    );
    return () => controller.abort();
  }, [sdk, days, by, attempt]);
  return (
    <UsageReportContent
      days={days}
      by={by}
      state={state}
      onDaysChange={setDays}
      onGroupingChange={setBy}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}

export function UsageReportSettings() {
  return (
    <UsageLanguage>
      <UsageReport />
    </UsageLanguage>
  );
}
