// @vitest-environment jsdom
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderSlot } from "@pult/plugin-sdk/testing/app";
import { UsageReportSettings, type UsageReportData } from "./UsageReport.js";

type ReportRow = UsageReportData["rows"][number];
interface ReportRequest {
  days?: UsageReportData["days"];
  by?: UsageReportData["by"];
  signal?: AbortSignal;
}

const EMPTY = {
  inputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  estimatedCostUsd: null,
  unpricedTokens: 0,
};

function row(fields: Partial<ReportRow>): ReportRow {
  return { ...EMPTY, id: "model-a", name: "model-a", ...fields };
}

function report(fields: Partial<UsageReportData> = {}): UsageReportData {
  const rows = fields.rows ?? [];
  return {
    days: 7,
    by: "model",
    trackedSince: new Date(2026, 11, 30, 12).getTime(),
    pricesCheckedAt: "2026-12-30",
    totals: {
      ...EMPTY,
      totalTokens: rows.reduce((sum, { totalTokens }) => sum + totalTokens, 0),
    },
    rows,
    ...fields,
  };
}

function render(
  read: (request?: ReportRequest) => Promise<UsageReportData>,
  language: "en" | "ru" = "ru",
) {
  return renderSlot(
    { component: UsageReportSettings },
    {},
    {
      pluginId: "pult--provider-usage",
      uiPreferences: { "appearance.language": language },
      sdk: { system: { experimental_usageReport: read } },
    },
  );
}

afterEach(cleanup);

describe("расход токенов в настройках", () => {
  it.each([
    [
      "ru" as const,
      [
        "Расход токенов",
        "нет цены",
        "Неизвестная модель",
        "Итого",
        "Оценка по ценам API на 30 декабря 2026 г., а не счёт за подписку.",
        "Учёт ведётся с 30 декабря 2026 г.",
      ],
    ],
    [
      "en" as const,
      [
        "Token usage",
        "no price",
        "Unknown model",
        "Total",
        "Estimated at API prices as of December 30, 2026, not a subscription bill.",
        "Recorded since December 30, 2026",
      ],
    ],
  ])(
    "показывает таблицу, итог и пояснение на языке %s",
    async (language, texts) => {
      const slot = render(
        async () =>
          report({
            rows: [
              row({ totalTokens: 3_000_000, estimatedCostUsd: 12.5 }),
              row({
                id: null,
                name: null,
                totalTokens: 1_000_000,
                unpricedTokens: 1_000_000,
              }),
            ],
            totals: {
              ...EMPTY,
              totalTokens: 4_000_000,
              estimatedCostUsd: 12.5,
              unpricedTokens: 1_000_000,
            },
          }),
        language,
      );

      await waitFor(() => expect(slot.getByText("model-a")).toBeTruthy());
      for (const text of texts)
        expect(slot.getByText(text, { exact: false })).toBeTruthy();
      expect(slot.getAllByText("12", { exact: false }).length).toBeGreaterThan(
        0,
      );
      expect(
        slot.getByText(language === "ru" ? "без цены: " : "unpriced: ", {
          exact: false,
        }),
      ).toBeTruthy();
    },
  );

  it("подписывает удалённый проект и запрашивает выбранный разрез", async () => {
    const read = vi.fn(async (request?: ReportRequest) =>
      report({
        by: request?.by ?? "model",
        rows: [
          request?.by === "project"
            ? row({ id: "proj_removed", name: null, totalTokens: 5 })
            : row({ totalTokens: 5 }),
        ],
      }),
    );
    const slot = render(read);
    await waitFor(() => expect(slot.getByText("model-a")).toBeTruthy());

    fireEvent.click(slot.getByRole("radio", { name: "По проектам" }));

    await waitFor(() =>
      expect(slot.getByText("Удалённый проект")).toBeTruthy(),
    );
    expect(read).toHaveBeenLastCalledWith(
      expect.objectContaining({ days: 7, by: "project" }),
    );
  });

  it("отменяет прежний запрос и не показывает его поздний ответ", async () => {
    const pending = new Map<
      number,
      { signal: AbortSignal; resolve: (data: UsageReportData) => void }
    >();
    const slot = render(
      ({ days = 7, signal }: ReportRequest = {}) =>
        new Promise((resolve) => {
          if (signal === undefined) throw new Error("Expected a signal");
          pending.set(days, { signal, resolve });
        }),
    );
    fireEvent.click(slot.getByRole("radio", { name: "30 дней" }));
    await waitFor(() => expect(pending.has(30)).toBe(true));
    expect(pending.get(7)?.signal.aborted).toBe(true);
    expect(pending.get(30)?.signal.aborted).toBe(false);

    await act(async () => {
      pending
        .get(30)
        ?.resolve(
          report({ days: 30, rows: [row({ name: "new", totalTokens: 1 })] }),
        );
    });
    await act(async () => {
      pending
        .get(7)
        ?.resolve(report({ rows: [row({ name: "old", totalTokens: 1 })] }));
    });

    expect(slot.getByText("new")).toBeTruthy();
    expect(slot.queryByText("old")).toBeNull();
  });

  it.each([
    ["ru" as const, "Считаю расход…", "За этот период расхода нет."],
    [
      "en" as const,
      "Reading token usage…",
      "No usage recorded for this period.",
    ],
  ])(
    "показывает загрузку и пустой период на языке %s",
    async (language, loading, empty) => {
      const slot = render(async () => report({ trackedSince: null }), language);

      expect(slot.getByText(loading)).toBeTruthy();
      await waitFor(() => expect(slot.getByText(empty)).toBeTruthy());
    },
  );

  it.each([
    ["ru" as const, "Не удалось прочитать расход.", "Повторить"],
    ["en" as const, "Couldn’t read token usage.", "Retry"],
  ])(
    "повторяет запрос после ошибки на языке %s",
    async (language, message, retry) => {
      const read = vi
        .fn<(request?: ReportRequest) => Promise<UsageReportData>>()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(report({ rows: [row({ totalTokens: 1 })] }));
      const slot = render(read, language);
      await waitFor(() =>
        expect(slot.getByText(message, { exact: false })).toBeTruthy(),
      );

      fireEvent.click(slot.getByRole("button", { name: retry }));

      await waitFor(() => expect(slot.getByText("model-a")).toBeTruthy());
      expect(read).toHaveBeenCalledTimes(2);
    },
  );
});
