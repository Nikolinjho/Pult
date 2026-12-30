// @vitest-environment jsdom

import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EVENT_SKIP_REASONS } from "./event-skip-reasons.js";
import type {
  AutomationDetailResponse,
  AutomationRunListResponse,
  AutomationRunResponse,
} from "./rpc-types.js";

const app = await loadPluginApp(() => import("../app"));
const time = new Date(2027, 1, 15, 9).getTime();
const automation: AutomationDetailResponse = {
  id: "summary",
  projectId: "archive",
  name: "Daily summary",
  enabled: true,
  trigger: { triggerType: "schedule", cron: "0 9 * * *", timezone: "UTC" },
  eventCheck: null,
  execution: {
    mode: "script",
    script: "echo summary",
    workingDirectory: { type: "project" },
    resolvedWorkingDirectory: null,
    timeoutMs: 60000,
  },
  origin: "human",
  createdByThreadId: null,
  nextRunAt: null,
  lastRunAt: time,
  runCount: 2,
  lastRunStatus: "succeeded",
  lastRunThreadId: null,
  lastError: null,
  createdAt: time,
  updatedAt: time,
};

function run(
  id: string,
  fields: Partial<AutomationRunResponse> = {},
): AutomationRunResponse {
  return {
    id,
    automationId: automation.id,
    runMode: "agent",
    trigger: "schedule",
    event: null,
    threadId: "thread_" + id,
    status: "succeeded",
    error: null,
    exitCode: null,
    output: null,
    skipReason: null,
    scheduledFor: time,
    startedAt: time + 35000,
    finishedAt: time + 59000,
    ...fields,
  };
}

function history(
  runs: () => AutomationRunListResponse | Promise<AutomationRunListResponse>,
  language: "en" | "ru" = "en",
  shown: AutomationDetailResponse = automation,
) {
  return renderSlot(
    app.navPanels[0]!,
    { subPath: `${shown.projectId}/${shown.id}` },
    {
      uiPreferences: { "appearance.language": language },
      rpc: {
        automations_get: () => shown,
        automations_overview: () => ({ automations: [] }),
        automations_runs: runs,
      },
    },
  );
}

afterEach(cleanup);

const eventAutomation: AutomationDetailResponse = {
  ...automation,
  id: "requests",
  name: "Review requests",
  trigger: {
    triggerType: "event",
    cron: "*/10 * * * *",
    timezone: "UTC",
    maxRunsPerDay: 10,
    check: {
      mode: "script",
      script: "list-requests --json",
      workingDirectory: { type: "project" },
      resolvedWorkingDirectory: null,
      timeoutMs: 60000,
    },
  },
  eventCheck: {
    ready: true,
    checkedAt: time,
    error: null,
    waitingCount: 2,
    limitReached: false,
  },
};

describe("Проверка событий", () => {
  it("показывает скрипт, очередь и событие в истории", async () => {
    history(
      () => ({
        runs: [
          run("event", {
            trigger: "event",
            event: { id: "a/1", title: "Add date filter" },
          }),
          run("empty", {
            trigger: "manual",
            status: "skipped",
            threadId: null,
            skipReason: EVENT_SKIP_REASONS.none,
          }),
        ],
        nextCursor: null,
      }),
      "ru",
      eventAutomation,
    );
    expect(
      await screen.findByRole("heading", { name: "Проверка событий" }),
    ).toBeTruthy();
    expect(screen.getByText("list-requests --json")).toBeTruthy();
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("ждут события: 2");
    expect(status.textContent).toContain("запусков в сутки: до 10");
    expect(
      await screen.findByRole("button", { name: /^Add date filter, / }),
    ).toBeTruthy();
    expect(screen.getByText(/новых событий нет/)).toBeTruthy();
  });

  it.each([
    {
      eventCheck: { checkedAt: null, ready: false },
      text: "Not checked yet. The first check only remembers current events.",
    },
    {
      eventCheck: { error: "Script exited with code 1" },
      text: /^The check on .+ failed$/,
    },
    {
      eventCheck: { limitReached: true },
      text: /daily limit reached: 10 runs/,
    },
  ])("называет состояние проверки: $text", async ({ eventCheck, text }) => {
    history(() => ({ runs: [], nextCursor: null }), "en", {
      ...eventAutomation,
      id: `requests-${Object.keys(eventCheck)[0]}`,
      eventCheck: { ...eventAutomation.eventCheck!, ...eventCheck },
    });
    const status = await screen.findByText(text);
    expect(status.getAttribute("role")).toBe("status");
    if (eventCheck.error !== undefined) {
      expect(screen.getByText(eventCheck.error)).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Check now" })).toBeTruthy();
  });

  it("не показывает раздел у обычного расписания", async () => {
    history(() => ({ runs: [], nextCursor: null }));
    await screen.findByRole("heading", { name: "Daily summary" });
    expect(screen.queryByRole("heading", { name: "Event check" })).toBeNull();
  });
});

describe("История запусков", () => {
  it("сравнивает задержку и выполнение в одной шкале и открывает выбранную запись", async () => {
    const earlier = run("early", {
      scheduledFor: time - 86400000,
      startedAt: time - 86400000 + 2000,
      finishedAt: time - 86400000 + 30000,
    });
    const slot = history(
      () => ({ runs: [run("latest"), earlier], nextCursor: null }),
      "ru",
    );
    const chart = within(
      await screen.findByRole("group", { name: "Время последних запусков" }),
    );
    expect(screen.getByRole("img", { name: "Расписание" })).toBeTruthy();
    expect(screen.getByText("В 09:00 UTC")).toBeTruthy();
    const [first, latest] = chart.getAllByRole("button");
    expect([first.textContent, latest.textContent]).toEqual(["14", "15"]);
    expect(latest.getAttribute("aria-pressed")).toBe("true");
    expect(latest.getAttribute("aria-label")).toContain(
      "Задержка +35 с, Выполнение 24 с",
    );
    expect(chart.getByText(/09:00:35 – 09:00:59/)).toBeTruthy();
    expect(chart.getByText(/По расписанию 09:00/)).toBeTruthy();
    const heights = (bar: HTMLElement) =>
      [...bar.querySelectorAll<HTMLElement>("[style]")].map((node) =>
        parseFloat(node.style.height),
      );
    expect(heights(latest)).toEqual([(100 * 24) / 59, (100 * 35) / 59]);
    expect(heights(first)).toEqual([(100 * 28) / 59, (100 * 2) / 59]);

    fireEvent.click(first);
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(chart.getByText(/09:00:02 – 09:00:30/)).toBeTruthy();
    expect(chart.getByText("+2 с")).toBeTruthy();
    expect(chart.getByText("28 с")).toBeTruthy();
    expect(slot.inspection.navigateCalls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { current: true }));
    expect(slot.inspection.navigateCalls).toEqual([
      { method: "toThread", threadId: "thread_early" },
    ]);
  });

  it("не приписывает ручному запуску задержку, а пропущенному – выполнение", async () => {
    history(() => ({
      runs: [
        run("manual", { trigger: "manual" }),
        run("skip", { status: "skipped", threadId: null, skipReason: "Busy" }),
        run("active", { status: "running", finishedAt: null }),
      ],
      nextCursor: null,
    }));
    const chart = within(
      await screen.findByRole("group", { name: "Recent run timings" }),
    );
    const manual = chart.getByRole("button", { name: /Manual/ });
    expect(manual.getAttribute("aria-label")).toContain("Execution 24s");
    expect(manual.getAttribute("aria-label")).not.toMatch(/Delay|Scheduled/);
    const skipped = chart.getByRole("button", { name: /Skipped.*Busy/ });
    expect(skipped.getAttribute("aria-label")).not.toMatch(/Delay|Execution/);
    fireEvent.click(skipped);
    expect(chart.getByText("Busy")).toBeTruthy();
    const active = chart.getByRole("button", { name: /Running.*Delay \+35s/ });
    expect(active.getAttribute("aria-label")).not.toContain("Execution");
    fireEvent.click(active);
    expect(chart.getByText(/Running/)).toBeTruthy();
  });

  it("сохраняет статус запуска при неверном времени старта и показывает причину пропуска целиком", async () => {
    const reason = "queue-" + "x".repeat(150);
    history(() => ({
      runs: [
        run("live", { status: "running", startedAt: 1e17, finishedAt: null }),
        run("skipped", {
          status: "skipped",
          skipReason: reason,
          threadId: null,
        }),
        run("finished"),
      ],
      nextCursor: null,
    }));
    const chart = within(
      await screen.findByRole("group", { name: "Recent run timings" }),
    );
    expect(
      chart.getByRole("button", {
        name: /#3, .*Running, Time unavailable/,
        pressed: true,
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(`Skipped · ${reason}`).classList.contains("truncate"),
    ).toBe(false);
  });

  it("различает смену даты, нулевую задержку и доли секунды", async () => {
    const midnight = new Date(2027, 1, 16).getTime();
    history(
      () => ({
        runs: [
          run("quick", {
            scheduledFor: midnight,
            startedAt: midnight,
            finishedAt: midnight + 125,
          }),
          run("late", {
            scheduledFor: midnight - 500,
            startedAt: midnight,
            finishedAt: midnight + 2000,
          }),
        ],
        nextCursor: null,
      }),
      "ru",
    );
    const chart = within(
      await screen.findByRole("group", { name: "Время последних запусков" }),
    );
    expect(chart.getByText("+0 с")).toBeTruthy();
    expect(chart.getByText("0,125 с")).toBeTruthy();
    fireEvent.click(chart.getByRole("button", { name: /Задержка \+0,5 с/ }));
    expect(chart.getByText(/15 .*По расписанию 23:59:59/)).toBeTruthy();
    expect(chart.getByText(/16 .*00:00:00 – 00:00:02/)).toBeTruthy();
  });

  it("оставляет список и подгрузку при неверных отметках времени", async () => {
    const page = vi
      .fn<() => AutomationRunListResponse>()
      .mockReturnValueOnce({
        runs: [
          run("bad", {
            startedAt: 1e17,
            scheduledFor: -1e17,
            finishedAt: null,
          }),
        ],
        nextCursor: "older",
      })
      .mockReturnValueOnce({
        runs: [
          run("failed", {
            runMode: "script",
            status: "failed",
            error: "Exit 2",
            threadId: null,
            scheduledFor: time + 40000,
            finishedAt: time,
          }),
        ],
        nextCursor: null,
      });
    const slot = history(page);
    const row = await screen.findByRole("button", { name: /Time unavailable/ });
    expect(
      screen.queryByRole("group", { name: "Recent run timings" }),
    ).toBeNull();
    fireEvent.click(row);
    expect(slot.inspection.navigateCalls[0]).toEqual({
      method: "toThread",
      threadId: "thread_bad",
    });
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Exit 2")).toBeTruthy();
    expect(row.isConnected).toBe(true);
    const failed = screen.getByRole("button", { name: /Failed.*Delay \+0s/ });
    expect(failed.getAttribute("aria-label")).not.toContain("Execution");
    expect(document.body.textContent).not.toMatch(/NaN|Invalid Date|Infinity/);
    expect(slot.inspection.rpcCalls.at(-1)?.input).toMatchObject({
      cursor: "older",
    });
  });

  it("показывает десять последних запусков и сохраняет выбор после ошибки и повтора", async () => {
    const runs = Array.from({ length: 11 }, (_, i) =>
      run(String(i), {
        startedAt: time - i * 1000,
        scheduledFor: time - i * 1000,
        finishedAt: time + 1000,
      }),
    );
    const page = vi
      .fn<() => Promise<AutomationRunListResponse>>()
      .mockResolvedValueOnce({ runs, nextCursor: null })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ runs: [run("new"), ...runs], nextCursor: null });
    const slot = history(page);
    const chart = within(
      await screen.findByRole("group", { name: "Recent run timings" }),
    );
    expect(chart.getAllByRole("button")).toHaveLength(10);
    expect(screen.getByText("11s").closest("button")).toBeTruthy();
    const chosen = chart.getByRole("button", { name: /Execution 2s/ });
    fireEvent.click(chosen);
    await slot.behavior.emitRealtime("automations", {
      kind: "automation-runs-changed",
      projectId: automation.projectId,
    });
    const retry = await screen.findByRole("button", { name: "Retry" });
    const warning = screen.getByRole("alert");
    expect(warning.textContent).toBe("Couldn’t refresh runs.");
    expect(warning.closest(".border")).toBe(chosen.closest(".border"));
    expect(chosen.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { current: true }).textContent).toContain(
      "2s",
    );
    fireEvent.click(retry);
    await waitFor(() =>
      expect(chart.getByRole("button", { name: /Delay \+35s/ })).toBeTruthy(),
    );
    expect(chart.getByRole("button", { pressed: true })).toBe(chosen);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});
