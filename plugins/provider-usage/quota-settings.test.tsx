// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import { afterEach, expect, it, vi } from "vitest";
import type {
  UsageProvider,
  UsageWindow,
  UsageSample,
} from "./usage-schema.js";
import { formatMeasurementTime } from "./usage-format.js";

afterEach(cleanup);

const now = Date.now();

function account(
  name: string,
  fiveHour: number | null,
  weekly: number,
  minutes: number | null,
): UsageProvider {
  function window(
    kind: "five-hour" | "weekly",
    usedPercent: number,
    model: string | null = null,
  ): UsageWindow {
    return {
      id: kind,
      historyId: [name, kind, model].join("-"),
      kind,
      model,
      label: kind === "weekly" ? "Weekly limit" : "Five-hour limit",
      usedPercent,
      resetsAt:
        minutes === null
          ? null
          : new Date(now + minutes * 60_000).toISOString(),
      cost: null,
    };
  }
  return {
    id: name,
    providerId: "agent",
    accountLabel: name,
    displayName: "Agent",
    logoUrl: null,
    icon: null,
    strings: { iconTint: null },
    signInHint: "Sign in.",
    expiredHint: "Expired.",
    usage: {
      status: "ok",
      accountEmail: null,
      planLabel: null,
      observedAt: now,
      windows: [
        ...(fiveHour === null ? [] : [window("five-hour", fiveHour)]),
        window("weekly", 99, "small"),
        window("weekly", weekly),
      ],
    },
  };
}

async function settings(
  providers: UsageProvider[],
  language: "en" | "ru",
  getUsageHistory = vi.fn(
    async (_input: unknown): Promise<{ samples: UsageSample[] }> => ({
      samples: [],
    }),
  ),
) {
  const app = await loadPluginApp(() => import("./app"));
  const slot = renderSlot(
    app.settingsSections[0]!,
    {},
    {
      uiPreferences: { "appearance.language": language },
      rpc: {
        getUsage: () => ({
          machines: [
            {
              id: "source:pool",
              displayName: "Pool",
              status: "connected",
              providers,
              error: null,
            },
          ],
        }),
        getUsageHistory,
      },
    },
  );
  await waitFor(() => expect(slot.getByText(providers[0]!.id)).toBeTruthy());
  return slot;
}

it("сочетает период, сортировку и порог без подмены пропуска нулём", async () => {
  const slot = await settings(
    [
      account("North", 95, 4, 45),
      account("South", 80, 57, 10),
      account("East", null, 76, 2),
      account("West", 0, 20, null),
    ],
    "ru",
  );
  const names = () =>
    slot.queryAllByRole("rowheader").map((row) => row.textContent);
  expect(names()).toEqual(["North", "South", "West", "East"]);
  expect(slot.getByText("0%")).toBeTruthy();
  expect(slot.getByText("Нет данных")).toBeTruthy();
  fireEvent.click(slot.getByText("По сбросу"));
  expect(names()).toEqual(["South", "North", "West", "East"]);
  fireEvent.click(slot.getByText("От 80%"));
  expect(names()).toEqual(["South", "North"]);
  fireEvent.click(slot.getByText("Неделя"));
  expect(slot.getByText("Ни один аккаунт не достиг порога.")).toBeTruthy();
  fireEvent.click(slot.getByText("От 80%"));
  expect(names()).toEqual(["East", "South", "North", "West"]);
  fireEvent.click(slot.getByText("По расходу"));
  expect(names()).toEqual(["East", "South", "West", "North"]);
  fireEvent.click(slot.getByText("Все лимиты"));
  expect(slot.getAllByText("Лимит за неделю · small")).toHaveLength(4);
});

it("загружает выбранное окно по запросу и показывает разрыв и сброс отдельно от прироста", async () => {
  const history = vi.fn(async (_input: unknown) => ({
    samples: [12, 25, 62, 3].map((usedPercent, i) => ({
      usedPercent,
      observedAt: now + i * 60_000,
      resetsAt: now + 3 * 60_000,
      gapBefore: i === 2,
      resetBefore: i === 3,
    })),
  }));
  const slot = await settings(
    [account("North", 3, 15, 20), account("West", 50, 42, 25)],
    "en",
    history,
  );
  expect(history).not.toHaveBeenCalled();
  fireEvent.click(slot.getByRole("button", { name: "Usage history · North" }));
  const chart = await slot.findByRole("slider");
  expect(history.mock.calls[0]?.[0]).toEqual({ historyId: "North-five-hour-" });
  expect(chart.getAttribute("aria-valuetext")).toContain("Reset ·");
  expect(slot.getByText("No data")).toBeTruthy();
  fireEvent.keyDown(chart, { key: "ArrowLeft" });
  expect(slot.getByText("First measurement after a gap")).toBeTruthy();
  fireEvent.click(slot.getByRole("button", { name: "Previous measurement" }));
  expect(slot.getByText("+13 pp")).toBeTruthy();
  fireEvent.keyDown(chart, { key: "Home" });
  expect(slot.getByText("First measurement")).toBeTruthy();
  fireEvent.click(slot.getByText("Week"));
  expect(slot.queryByRole("slider")).toBeNull();
  fireEvent.click(slot.getByRole("button", { name: "Usage history · West" }));
  await slot.findByRole("slider");
  expect(history.mock.calls[1]?.[0]).toEqual({ historyId: "West-weekly-" });
});

it("различает ошибку, повторную загрузку и пустую историю для одного окна", async () => {
  const history = vi
    .fn(async (_input: unknown): Promise<{ samples: UsageSample[] }> => ({
      samples: [],
    }))
    .mockRejectedValueOnce(new Error("Internal error"));
  const slot = await settings([account("North", 64, 42, null)], "ru", history);
  const toggle = slot.getByRole("button", {
    name: "История расхода · Лимит за 5 часов",
  });
  expect(toggle.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe(
    "ChartColumn",
  );
  fireEvent.click(toggle);
  fireEvent.click(await slot.findByRole("button", { name: "Повторить" }));
  expect(await slot.findByText("Пока нет замеров.")).toBeTruthy();
  expect(slot.queryByText("Internal error")).toBeNull();
});

it("убирает штриховку и предупреждение только после успешного обновления квоты", async () => {
  const stale = account("North", 61, 42, 10);
  stale.refreshError = "Usage could not be refreshed.";
  const providers = [stale];
  const slot = await settings(providers, "ru");
  expect(slot.getByText("Устаревший замер")).toBeTruthy();
  expect(
    slot.getByText("Последний замер · " + formatMeasurementTime(now, true)),
  ).toBeTruthy();
  expect(slot.getByText("Использовано 61%")).toBeTruthy();
  const stripes = () =>
    slot.container.querySelectorAll('[style*="repeating-linear-gradient"]');
  expect(stripes()).toHaveLength(3);
  providers[0] = account("North", 68, 42, 10);
  fireEvent.click(slot.getByRole("button", { name: "Обновить квоты" }));
  expect(await slot.findByText("Использовано 68%")).toBeTruthy();
  expect(stripes()).toHaveLength(0);
  expect(slot.queryByText("Устаревший замер")).toBeNull();
});

it("согласует проценты в сравнении и истории, оставляет одну рамку и реагирует на End", async () => {
  const history = vi.fn(async () => ({
    samples: [45, 81.5].map((usedPercent, i) => ({
      usedPercent,
      observedAt: now + i * 60_000,
      resetsAt: null,
      gapBefore: false,
      resetBefore: false,
    })),
  }));
  const slot = await settings(
    [account("North", 81.5, 50, 5), account("West", 81, 50, 10)],
    "ru",
    history,
  );
  expect(slot.getByText("81,5%")).toBeTruthy();
  fireEvent.click(
    slot.getByRole("button", { name: "История расхода · North" }),
  );
  const chart = await slot.findByRole("slider");
  chart.focus();
  fireEvent.keyDown(chart, { key: "Home" });
  expect(chart.getAttribute("aria-valuenow")).toBe("1");
  fireEvent.keyDown(chart, { key: "End" });
  expect(chart.getAttribute("aria-valuetext")).toContain("81,5%");
  expect(document.activeElement).toBe(chart);
  expect(
    chart.closest(".border")?.parentElement?.closest(".border"),
  ).toBeNull();
});

it("показывает только доступный период и все лимиты", async () => {
  const slot = await settings(
    [account("North", null, 37, 5), account("West", null, 15, 12)],
    "en",
  );
  expect(slot.queryByText("5 hours")).toBeNull();
  expect(slot.getByText("37%")).toBeTruthy();
  expect(slot.getByText("All limits")).toBeTruthy();
});

it("показывает повторную загрузку после ошибки источника без вымышленных замеров", async () => {
  const failed = account("North", null, 15, 12);
  failed.usage = { status: "error", message: "Usage could not be refreshed." };
  const providers = [failed];
  const slot = await settings(providers, "ru");
  expect(
    slot.getByText("Не удалось получить данные. Обнови квоты."),
  ).toBeTruthy();
  expect(slot.queryByText("Устаревший замер")).toBeNull();
  const refresh = slot.getByRole("button", { name: "Обновить квоты" });
  expect(refresh.textContent).toContain("Обновить");
  providers[0] = account("North", 14, 15, 12);
  fireEvent.click(refresh);
  expect(await slot.findByText("Использовано 14%")).toBeTruthy();
  expect(
    slot.queryByText("Не удалось получить данные. Обнови квоты."),
  ).toBeNull();
});
