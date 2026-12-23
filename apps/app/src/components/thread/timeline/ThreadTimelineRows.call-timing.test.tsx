// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  defaultToolTimelineDetail,
  type ToolTimelineDetail,
} from "@pult/domain";
import type { TimelineRow } from "@pult/server-contract";
import { LanguageContext } from "@/lib/i18n";
import {
  commandRow,
  conversationRow,
  fileChangeRow,
  toolRow,
} from "@/test/fixtures/thread-timeline-rows";
import { ThreadTimelineRows } from "./ThreadTimelineRows";

const client = new QueryClient();
function timeline(
  rows: TimelineRow[],
  language: "en" | "ru",
  toolTimelineDetail?: ToolTimelineDetail,
) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <LanguageContext.Provider value={language}>
          <ThreadTimelineRows
            threadRuntimeDisplayStatus="idle"
            timelineRows={rows}
            toolTimelineDetail={toolTimelineDetail}
          />
        </LanguageContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

const checks = commandRow({
  id: "checks",
  seq: 1,
  command: "checks",
  output: "All checks passed",
  startedAt: 13_000,
  durationMs: 18_000,
});
const analysis = commandRow({
  id: "analysis",
  seq: 2,
  command: "analysis",
  startedAt: 13_000,
  durationMs: 12_000,
});

describe("Шкала вызовов в ленте", () => {
  it("показывает общую шкалу в завершённой группе, выбор полосы не раскрывает команду", async () => {
    const rows = [
      commandRow({
        id: "scan",
        command: "scan",
        startedAt: 1_000,
        durationMs: 4_000,
      }),
      commandRow({
        id: "read",
        command: "read",
        startedAt: 5_000,
        durationMs: 8_000,
      }),
      checks,
      analysis,
      commandRow({
        id: "report",
        command: "report",
        startedAt: 31_000,
        durationMs: 6_000,
      }),
      conversationRow({ text: "Done" }),
    ];
    const view = render(timeline(rows, "ru"));
    const header = screen.getByRole("button", {
      name: /36\sс · Дольше всего · checks 18\sс/,
    });
    expect(screen.queryByRole("group", { name: "Время вызовов" })).toBeNull();
    fireEvent.click(header);
    const group = within(screen.getByRole("group", { name: "Время вызовов" }));
    expect(group.getByText("5 операций за 36 с")).toBeTruthy();
    const selected = group.getByRole("button", {
      name: /^checks · 12\sс–30\sс\s\(18\sс\)$/,
      pressed: true,
    });
    const bar = selected.querySelector<HTMLElement>("[style]");
    expect(bar?.style.width).toBe("50%");
    expect(parseFloat(bar?.style.left ?? "")).toBeCloseTo(100 / 3);
    expect(group.getByRole("status").textContent).toMatch(
      /Параллельно с «analysis» 12\sс\. Вместе 18\sс\.$/,
    );
    fireEvent.click(group.getByRole("button", { name: /analysis ·/ }));
    expect(group.getByRole("status").textContent).toContain(
      "Параллельно с «checks»",
    );
    expect(screen.queryByText("All checks passed")).toBeNull();
    view.rerender(timeline(rows, "en"));
    expect(
      screen.getByRole("button", { name: /36s · Longest · checks 18s/ }),
    ).toBeTruthy();
    expect(group.getByText("5 calls in 36s")).toBeTruthy();
    expect(group.getByRole("status").textContent).toContain(
      "Overlapped with “checks” for 12s. Together they took 18s.",
    );
    fireEvent.click(group.getByRole("button", { name: /report ·/ }));
    expect(group.getByRole("status").textContent).toMatch(
      /^report · 30s–36s\s\(6s\)$/,
    );
    fireEvent.click(group.getByRole("button", { name: /^Ran checks/ }));
    expect(await screen.findByText("All checks passed")).toBeTruthy();
  });

  it("оставляет в заголовке группы только общее время, а самый долгий вызов показывает в подсказке", () => {
    const view = render(timeline([checks, analysis], "ru"));
    const header = screen.getByRole("button", { expanded: false });
    const tooltip = header.querySelector<HTMLElement>("[title]");
    expect(tooltip?.title).toMatch(
      /^Выполнено 2 команды\n18\sс\nДольше всего · checks 18\sс$/,
    );
    expect(screen.getByText(/Дольше всего/).classList.contains("sr-only")).toBe(
      true,
    );

    view.rerender(timeline([checks, { ...analysis, completedAt: null }], "ru"));
    expect(screen.getByText("· по известным отметкам")).toBeTruthy();
    expect(header.querySelector<HTMLElement>("[title]")?.title).toMatch(
      /18\sс · по известным отметкам\nДольше всего · checks 18\sс$/,
    );
  });

  it("называет самым долгим вызов с ошибкой и сохраняет цвет ошибки", () => {
    render(
      timeline([analysis, { ...checks, status: "error", exitCode: 1 }], "en"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /18s · Longest · checks 18s/ }),
    );
    const bar = screen.getByRole("button", {
      name: /^checks ·/,
      pressed: true,
    });
    expect(bar.querySelector(".bg-destructive-text")).toBeTruthy();
    expect(
      screen.getByRole("status").querySelector(".text-destructive-text")
        ?.textContent,
    ).toMatch(/^checks · 0–18s/);
  });

  it("пересчитывает заголовок и полосы открытой группы по мере завершения вызовов", () => {
    const pending = {
      ...checks,
      status: "pending" as const,
      completedAt: null,
    };
    const view = render(timeline([pending, analysis], "en"));
    fireEvent.click(
      screen.getByRole("button", {
        name: /12s · timed calls only · Longest · analysis 12s/,
      }),
    );
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(1);
    expect(screen.queryByRole("button", { pressed: false })).toBeNull();
    view.rerender(timeline([checks, analysis], "en"));
    expect(
      screen.getByRole("button", { name: /18s · Longest · checks 18s/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /checks ·/, pressed: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /analysis ·/, pressed: false }),
    ).toBeTruthy();
  });

  it("сохраняет раскрытый вывод при появлении первой полосы", async () => {
    const untimed = { ...checks, completedAt: null };
    const pending = {
      ...analysis,
      status: "pending" as const,
      completedAt: null,
    };
    const view = render(timeline([untimed, pending], "en"));
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(screen.getByRole("button", { name: "Ran checks" }));
    const output = await screen.findByText("All checks passed");
    view.rerender(timeline([untimed, analysis], "en"));
    expect(screen.getByText("All checks passed")).toBe(output);
    expect(screen.getByText("1 call in 12s")).toBeTruthy();
  });

  it("оставляет список без шкалы и работающего таймера, если нет интервалов", () => {
    render(
      timeline(
        [
          { ...checks, completedAt: null, createdAt: 900_000 },
          fileChangeRow({ id: "file", seq: 2 }),
          conversationRow({ text: "Done" }),
        ],
        "en",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /Ran 1 command/ }));
    expect(screen.queryByRole("group", { name: "Call timings" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ran checks" })).toBeTruthy();
  });
});

const failed = commandRow({
  id: "failed",
  command: "validate",
  output: "Missing input",
  status: "error",
  startedAt: 14_000,
  durationMs: 2_000,
});
const stopped = commandRow({
  id: "stopped",
  command: "index",
  status: "interrupted",
  startedAt: 13_000,
  durationMs: 4_000,
});

describe("Фильтр ошибок инструментов", () => {
  it("открывает только ошибки по счётчику и сохраняет детали при возврате ко всем вызовам", async () => {
    const rows = [checks, failed, stopped, conversationRow({ text: "Done" })];
    const view = render(timeline(rows, "ru"));
    const header = screen.getByRole("button", {
      name: /Прервано 1/,
      expanded: false,
    });
    const badge = screen.getByRole("button", {
      name: "Показать только ошибки инструментов · 1 ошибка",
    });
    expect(header.contains(badge)).toBe(false);
    fireEvent.click(badge);
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("radio", { name: "Ошибки 1", checked: true }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /^Выполнено (checks|index)/ }),
    ).toBeNull();
    expect(screen.getByText("1 операция за 2 с")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(
      /^validate · 0–2\sс\s\(2\sс\)$/,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Выполнено validate ошибка/ }),
    );
    const output = await screen.findByText("Missing input");
    expect(
      view.container.querySelector("button button, [role=button] button"),
    ).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Все 3" }));
    expect(screen.getByText("Missing input")).toBe(output);
    expect(
      screen.getByRole("button", { name: /^Выполнено index прервано/ }),
    ).toBeTruthy();
    expect(screen.getByText("3 операции за 18 с")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Выполнено checks" }));
    expect(await screen.findByText("All checks passed")).toBeTruthy();
    fireEvent.click(badge);
    expect(screen.queryByText("All checks passed")).toBeNull();
    expect(screen.getByText("Missing input")).toBe(output);
    fireEvent.click(screen.getByRole("radio", { name: "Все 3" }));
    expect(await screen.findByText("All checks passed")).toBeTruthy();
  });

  it("обновляет отфильтрованную группу без замеров и сбрасывает фильтр с исчезновением последней ошибки", () => {
    const pending = {
      ...analysis,
      completedAt: null,
      status: "pending" as const,
    };
    const untimed = { ...failed, completedAt: null };
    const view = render(timeline([untimed, pending], "en"));
    fireEvent.click(
      screen.getByRole("button", { name: /Show only tool errors · 1 error/ }),
    );
    expect(screen.queryByRole("group", { name: "Call timings" })).toBeNull();
    expect(screen.queryByText("analysis")).toBeNull();
    expect(
      screen.getByRole("radio", { name: "All 2", checked: false }),
    ).toBeTruthy();

    view.rerender(
      timeline([untimed, { ...analysis, status: "error" }, stopped], "en"),
    );
    expect(
      screen.getByRole("radio", { name: "Errors 2", checked: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Show only tool errors · 2 errors/ }),
    ).toBeTruthy();
    expect(screen.getByText("1 call in 12s")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /^Ran analysis error/ }),
    ).toBeTruthy();
    expect(screen.queryByText("index")).toBeNull();

    act(() => screen.getByRole("radio", { name: "Errors 2" }).focus());
    view.rerender(
      timeline([{ ...untimed, status: "completed" }, analysis, stopped], "en"),
    );
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Show only tool errors/ }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /1 interrupted/, expanded: true }),
    );
    expect(
      screen.getByRole("button", { name: /^Ran index interrupted/ }),
    ).toBeTruthy();
    view.rerender(timeline([failed, analysis, stopped], "en"));
    expect(
      screen.getByRole("radio", { name: "All 3", checked: true }),
    ).toBeTruthy();
  });

  it("переключает фильтр стрелками, сохраняет фокус и раскрывает полную группу после сворачивания", async () => {
    render(timeline([checks, failed, stopped], "en"));
    const badge = screen.getByRole("button", { name: /Show only tool errors/ });
    badge.focus();
    expect(badge.tabIndex).toBe(0);
    fireEvent.click(badge);
    expect(document.activeElement).toBe(badge);
    const errors = screen.getByRole("radio", { name: "Errors 1" });
    const all = screen.getByRole("radio", { name: "All 3" });
    act(() => errors.focus());
    fireEvent.keyDown(errors, { key: "ArrowLeft" });
    await waitFor(() => expect(document.activeElement).toBe(all));
    expect(all.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("button", { name: "Ran checks" })).toBeTruthy();
    fireEvent.keyDown(all, { key: "ArrowRight" });
    await waitFor(() => expect(document.activeElement).toBe(errors));
    expect(errors.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("button", { name: "Ran checks" })).toBeNull();
    const header = screen.getByRole("button", {
      name: /1 interrupted/,
      expanded: true,
    });
    fireEvent.click(header);
    expect(errors.closest("[inert]")).toBeTruthy();
    fireEvent.click(header);
    expect(
      screen.getByRole("radio", { name: "All 3", checked: true }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ran checks" })).toBeTruthy();
  });

  it("оставляет доступ к аргументам и результату инструмента после обновления открытой группы", () => {
    const call = toolRow({
      id: "lookup",
      status: "error",
      toolName: "lookup",
      toolArgs: { path: "entry.txt" },
      output: "Not found",
      durationMs: null,
    });
    const another = toolRow({ id: "list", toolName: "list" });
    const view = render(timeline([another, call], "en"));
    fireEvent.click(
      screen.getByRole("button", { name: /Show only tool errors/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Ran tool lookup/ }));
    expect(screen.getByText("Not found")).toBeTruthy();
    expect(screen.getByText("entry.txt")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Call timings" })).toBeNull();

    view.rerender(
      timeline(
        [
          another,
          {
            ...call,
            completedAt: call.startedAt + 500,
            output: "Path missing",
          },
          conversationRow({ text: "Done" }),
        ],
        "ru",
      ),
    );
    expect(
      screen.getByRole("radio", { name: "Ошибки 1", checked: true }),
    ).toBeTruthy();
    expect(screen.getByText("Path missing")).toBeTruthy();
    expect(screen.getByText("1 операция за 500 мс")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Вызван list/ })).toBeNull();
  });

  it("разделяет фильтры соседних групп и сохраняет настройку скрытых инструментов", () => {
    const second = toolRow({ id: "fetch", toolName: "fetch", status: "error" });
    const first = toolRow({ id: "read", toolName: "read" });
    render(
      timeline([checks, failed, stopped, first, second], "ru", {
        ...defaultToolTimelineDetail,
        shell: "hidden",
      }),
    );
    const hidden = screen.getByRole("button", { name: /Скрыто 3 вызова/ });
    const visible = screen.getByRole("button", { name: /Дольше всего/ });
    fireEvent.click(visible);
    fireEvent.click(
      screen.getAllByRole("button", { name: /Показать только ошибки/ })[1]!,
    );
    expect(hidden.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("radio", { name: "Все 2", checked: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole("radio", { name: "Все 3", checked: false }),
    ).toBeTruthy();
    expect(screen.getByText("validate")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Выполнено validate/ }),
    ).toBeNull();
    expect(screen.queryByText("index")).toBeNull();
    expect(screen.getByRole("button", { name: /^Вызван read/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Все 3" }));
    expect(screen.getByText("index")).toBeTruthy();
    expect(screen.queryByText("Missing input")).toBeNull();
  });

  it("отменяет переход результатов при уменьшении движения и применяет следующий фильтр сразу", () => {
    const motion = Object.assign(new EventTarget(), { matches: false });
    const matchMedia = window.matchMedia;
    vi.stubGlobal("matchMedia", (query: string) =>
      query === "(prefers-reduced-motion: reduce)" ? motion : matchMedia(query),
    );
    render(timeline([checks, failed], "en"));
    fireEvent.click(screen.getByRole("button", { name: /Longest/ }));
    const results = screen.getByRole("radiogroup").nextElementSibling;
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel }));
    Object.defineProperty(results, "animate", { value: animate });
    fireEvent.click(screen.getByRole("radio", { name: "Errors 1" }));
    expect(animate).toHaveBeenCalledOnce();
    act(() => {
      motion.matches = true;
      motion.dispatchEvent(new Event("change"));
    });
    expect(cancel).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("radio", { name: "All 2" }));
    expect(animate).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Ran checks" })).toBeTruthy();
  });

  it("сохраняет место под строку о параллельном вызове при наведении на вызов без пересечений", () => {
    const report = commandRow({
      id: "report",
      seq: 3,
      command: "report",
      startedAt: 31_000,
      durationMs: 6_000,
    });
    const view = render(timeline([checks, analysis, report], "en"));
    fireEvent.click(screen.getByRole("button", { name: /Longest/ }));
    const status = screen.getByRole("status");
    const overlap = () => status.querySelector("[data-call-overlap]");
    expect(overlap()?.textContent).toContain("Overlapped with “analysis”");
    fireEvent.mouseEnter(screen.getByRole("button", { name: /report ·/ }));
    expect(status.textContent).toMatch(/^report ·/);
    expect(overlap()).not.toBeNull();
    expect(overlap()?.textContent).toBe("");
    view.rerender(timeline([checks, report], "en"));
    expect(overlap()).toBeNull();
  });

  it("связывает подсветку и время с наведением и фокусом, а после их снятия возвращает выбранный вызов", () => {
    render(timeline([checks, analysis, failed], "en"));
    fireEvent.click(screen.getByRole("button", { name: /Longest/ }));
    const bar = screen.getByRole("button", { name: /validate ·/ });
    const row = bar.closest("[data-timeline-row-id]");
    const title = screen.getByRole("button", { name: /^Ran validate/ });
    const status = screen.getByRole("status");
    fireEvent.click(screen.getByRole("button", { name: /analysis ·/ }));
    fireEvent.mouseEnter(bar);
    expect(row?.hasAttribute("data-call-active")).toBe(true);
    expect(status.textContent).toMatch(/^validate ·/);
    fireEvent.mouseLeave(bar);
    expect(status.textContent).toMatch(/^analysis ·/);
    act(() => bar.focus());
    expect(row?.hasAttribute("data-call-active")).toBe(true);
    expect(title.getAttribute("aria-expanded")).toBe("false");
    act(() => bar.blur());
    expect(row?.hasAttribute("data-call-active")).toBe(false);
    expect(status.textContent).toMatch(/^analysis ·/);
    act(() => title.focus());
    expect(status.textContent).toMatch(/^validate ·/);
    act(() => title.blur());
    fireEvent.click(bar);
    expect(bar.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Missing input")).toBeNull();
  });
});
