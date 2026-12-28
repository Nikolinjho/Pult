// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContextSnapshot } from "@pult/domain";
import type { ThreadContextWindowUsage } from "@pult/server-contract";
import { LanguageContext } from "@/lib/i18n";
import type { ThreadContextCompaction } from "./ThreadContextCompactionControl";
import {
  ThreadContextWindowCard,
  ThreadContextWindowIndicator,
} from "./ThreadContextWindowIndicator";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const snapshot: ContextSnapshot = {
  capturedAt: "2026-09-11T12:00:00.000Z",
  providerSessionId: "session-1",
  providerTurnId: null,
  model: "model-1",
  contextWindowTokens: 258_000,
  usedTokens: 80_000,
  estimated: true,
  autoCompactAtTokens: 218_000,
  categories: [
    {
      id: "messages",
      label: "Messages",
      kind: "used",
      tokens: 52_700,
      entries: [{ id: "results", label: "Tool results", tokens: 32_000 }],
    },
    {
      id: "deferred",
      label: "System tools (deferred)",
      kind: "deferred",
      tokens: 4_000,
      entries: [{ id: "tool", label: "Explore", tokens: 4_000 }],
    },
    {
      id: "tools",
      label: "Built-in tools",
      kind: "used",
      tokens: 27_300,
      entries: [],
    },
    {
      id: "free",
      label: "Free space",
      kind: "free",
      tokens: 138_000,
      entries: [],
    },
    {
      id: "reserve",
      label: "Compaction reserve",
      kind: "reserved",
      tokens: 40_000,
      entries: [],
    },
  ],
};

const usage: ThreadContextWindowUsage = {
  snapshot,
  usedTokens: snapshot.usedTokens,
  modelContextWindow: snapshot.contextWindowTokens,
  estimated: true,
};

const marker = () =>
  document.querySelector<HTMLElement>("[data-context-threshold]");

const cells = (id: string) =>
  Array.from(
    document.querySelectorAll<HTMLElement>(
      `[data-context-meter] [data-context-category="${id}"]`,
    ),
  );
const isDimmed = (id: string) =>
  cells(id).every((cell) =>
    cell.firstElementChild!.classList.contains("opacity-20"),
  );
const row = (id: string) =>
  document.querySelector<HTMLElement>(`[data-context-row="${id}"]`)!;
const isHighlighted = (id: string) =>
  row(id).classList.contains("bg-state-hover");
const plain = (element: Element | null) =>
  element?.textContent?.replaceAll("\u00a0", " ");

describe("Карточка контекста", () => {
  it("показывает процент, расход и остаток до автосжатия в обеих локалях", () => {
    const view = render(<ThreadContextWindowCard usage={usage} />);
    expect(screen.getByText("31%")).toBeTruthy();
    expect(screen.getByText("≈ 80k of 258k tokens")).toBeTruthy();
    expect(screen.getByText("Until auto-compaction ≈ 138k")).toBeTruthy();
    expect(parseFloat(marker()!.style.width)).toBeCloseTo(84.496);
    view.rerender(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowCard usage={usage} />
      </LanguageContext.Provider>,
    );
    expect(screen.getByText("≈ 80 тыс. из 258 тыс. токенов")).toBeTruthy();
    expect(screen.getByText("До auto-compaction ≈ 138 тыс.")).toBeTruthy();
    expect(marker()!.textContent).toBe("auto-compaction");
  });

  it("сортирует категории по размеру и раскрашивает шкалу только в раскрытой карточке", () => {
    const categories = [...snapshot.categories].reverse();
    render(
      <ThreadContextWindowCard
        usage={{ ...usage, snapshot: { ...snapshot, categories } }}
      />,
    );
    expect(document.querySelector("[data-context-category]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(
      Array.from(document.querySelectorAll("[data-context-row]")).map((item) =>
        item.getAttribute("data-context-row"),
      ),
    ).toEqual(["messages", "tools"]);
    expect(cells("messages")).toHaveLength(11);
    expect(cells("tools")).toHaveLength(5);
    expect(
      document.querySelectorAll("[data-context-meter] [data-context-reserve]"),
    ).toHaveLength(8);
    expect(screen.queryByText("Free space")).toBeNull();
    expect(screen.queryByText("Compaction reserve")).toBeNull();
  });

  it("показывает токены, доли, вложенные записи и данные по запросу", () => {
    render(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowCard usage={usage} pinned />
      </LanguageContext.Provider>,
    );
    expect(plain(row("messages"))).toBe("Сообщения52,7 тыс.20%");
    fireEvent.click(row("messages"));
    expect(row("messages").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Tool results")).toBeTruthy();
    const deferred = screen.getByRole("button", {
      name: /По запросу, не занимают место/,
    });
    expect(plain(deferred)).toContain("4 тыс.");
    fireEvent.click(deferred);
    expect(deferred.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("System tools")).toBeTruthy();
    expect(screen.getByText("Explore")).toBeTruthy();
  });

  it("связывает подсветку строк и шкалы и возвращает категорию в фокусе после наведения", () => {
    render(<ThreadContextWindowCard usage={usage} pinned />);
    fireEvent.focus(row("tools"));
    expect(isHighlighted("tools")).toBe(true);
    expect(isDimmed("messages")).toBe(true);
    fireEvent.pointerEnter(cells("messages")[0]!);
    expect(isHighlighted("messages")).toBe(true);
    expect(isDimmed("tools")).toBe(true);
    fireEvent.pointerLeave(cells("messages")[0]!);
    expect(isHighlighted("tools")).toBe(true);
    fireEvent.blur(row("tools"));
    expect(isDimmed("messages")).toBe(false);
    expect(isDimmed("tools")).toBe(false);
  });

  it("касание штриха переводит фокус на строку категории", () => {
    render(<ThreadContextWindowCard usage={usage} pinned />);
    const cell = cells("messages")[0]!;
    fireEvent.pointerEnter(cell, { pointerType: "touch" });
    expect(isHighlighted("messages")).toBe(false);
    fireEvent.click(cell);
    expect(document.activeElement).toBe(row("messages"));
    expect(isHighlighted("messages")).toBe(true);
    expect(row("messages").getAttribute("aria-expanded")).toBe("false");
  });

  it("снимает подсветку, когда категория исчезает или становится пустой", () => {
    const view = render(<ThreadContextWindowCard usage={usage} pinned />);
    fireEvent.pointerEnter(row("messages"));
    expect(isDimmed("tools")).toBe(true);
    const categories = snapshot.categories.map((category) =>
      category.id === "messages" ? { ...category, tokens: 0 } : category,
    );
    view.rerender(
      <ThreadContextWindowCard
        usage={{ ...usage, snapshot: { ...snapshot, categories } }}
        pinned
      />,
    );
    expect(cells("messages")).toHaveLength(0);
    expect(isHighlighted("messages")).toBe(false);
    expect(isDimmed("tools")).toBe(false);
  });

  it("предупреждает о скором автосжатии", () => {
    render(
      <ThreadContextWindowCard
        usage={{
          ...usage,
          usedTokens: 200_000,
          snapshot: { ...snapshot, usedTokens: 200_000 },
        }}
      />,
    );
    const warning = screen.getByText("Auto-compaction soon: ≈ 18k left");
    expect(warning.classList.contains("text-warning-text")).toBe(true);
  });

  it("локализует доступное имя кнопки индикатора и отмечает на кружке порог", () => {
    render(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowIndicator usage={usage} />
      </LanguageContext.Provider>,
    );
    const button = screen.getByRole("button", {
      name: "Context window заполнено на 31%",
    });
    expect(button.querySelector("[data-context-ring-threshold]")).toBeTruthy();
  });

  it("показывает число и время последнего compaction только после первого", () => {
    const compacted = {
      ...usage,
      compactions: {
        count: 17,
        lastCompactedAt: new Date(2020, 11, 26, 21, 40).toISOString(),
      },
    };
    const count = () =>
      document.querySelector("[data-context-ring-compactions]")?.textContent;
    const view = render(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowIndicator usage={usage} defaultOpen />
      </LanguageContext.Provider>,
    );
    expect(count()).toBeUndefined();
    expect(screen.queryByText("Compaction")).toBeNull();
    view.rerender(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowIndicator usage={compacted} defaultOpen />
      </LanguageContext.Provider>,
    );
    expect(count()).toBe("17");
    expect(
      screen.getByRole("button", {
        name: "Context window заполнено на 31%, compaction: 17",
        hidden: true,
      }),
    ).toBeTruthy();
    expect(plain(screen.getByText("Compaction").parentElement)).toBe(
      "Compaction17, последний: 26 дек. 2020 г., 21:40",
    );
  });

  it.each([null, 0, 259_000])(
    "скрывает метку при пороге %s и сохраняет категории и свободную долю окна",
    (autoCompactAtTokens) => {
      render(
        <ThreadContextWindowCard
          usage={{ ...usage, snapshot: { ...snapshot, autoCompactAtTokens } }}
          pinned
        />,
      );
      expect(marker()).toBeNull();
      expect(document.querySelector("[data-context-reserve]")).toBeNull();
      expect(screen.queryByText(/auto-compaction/i)).toBeNull();
      expect(screen.getByText("69% left")).toBeTruthy();
      expect(row("messages")).toBeTruthy();
    },
  );

  it("удаляет порог и категории при обновлении без снимка", () => {
    const view = render(<ThreadContextWindowCard usage={usage} pinned />);
    view.rerender(
      <ThreadContextWindowCard
        usage={{ ...usage, snapshot: undefined }}
        pinned
      />,
    );
    expect(marker()).toBeNull();
    expect(screen.queryByText(/auto-compaction/i)).toBeNull();
    expect(screen.queryByText("Messages")).toBeNull();
  });

  it.each([218_000, 220_000])(
    "показывает нулевой остаток при расходе %s даже без категорий",
    (usedTokens) => {
      render(
        <ThreadContextWindowCard
          usage={{
            ...usage,
            usedTokens,
            snapshot: { ...snapshot, usedTokens, categories: [] },
          }}
        />,
      );
      expect(screen.getByText("Auto-compaction soon: ≈ 0 left")).toBeTruthy();
      expect(marker()).toBeTruthy();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );
});

const ring = () =>
  screen.getByRole("button", { name: "Context window 31% used" });
const card = () => screen.queryByRole("dialog");
const composition = () => document.querySelector("[data-context-category]");
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 300)));

const hover = (element: Element) => fireEvent.pointerEnter(element);
const unhover = (element: Element) => fireEvent.pointerLeave(element);
const click = (element: HTMLElement) => fireEvent.click(element, { detail: 1 });
const pressKey = (element: HTMLElement) => {
  act(() => element.focus());
  fireEvent.click(element, { detail: 0 });
};

describe("Закрепление карточки контекста", () => {
  it("нажатие после наведения закрепляет карточку, раскрывает состав и переживает уход указателя", async () => {
    render(<ThreadContextWindowIndicator usage={usage} />);
    hover(ring());
    await settle();
    expect(card()).toBeTruthy();
    expect(composition()).toBeNull();
    click(ring());
    expect(composition()).toBeTruthy();
    unhover(ring());
    await settle();
    expect(card()).toBeTruthy();
    expect(composition()).toBeTruthy();
    click(ring());
    await settle();
    expect(card()).toBeNull();
  });

  it("без нажатия карточка закрывается после ухода указателя", async () => {
    render(<ThreadContextWindowIndicator usage={usage} />);
    hover(ring());
    await settle();
    unhover(ring());
    await settle();
    expect(card()).toBeNull();
  });

  it("нажатие с клавиатуры переводит фокус в карточку, а Escape возвращает его на кружок", async () => {
    render(<ThreadContextWindowIndicator usage={usage} />);
    expect(ring().tagName).toBe("BUTTON");
    pressKey(ring());
    await settle();
    expect(composition()).toBeTruthy();
    expect(card()!.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await settle();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(ring());
  });

  it("нажатие снаружи закрывает закреплённую карточку, а следующее наведение снова краткое", async () => {
    render(
      <>
        <button type="button">outside</button>
        <ThreadContextWindowIndicator usage={usage} />
      </>,
    );
    click(ring());
    await settle();
    const outside = screen.getByRole("button", { name: "outside" });
    fireEvent.pointerDown(outside);
    fireEvent.click(outside);
    await settle();
    expect(card()).toBeNull();
    hover(ring());
    await settle();
    expect(card()).toBeTruthy();
    expect(composition()).toBeNull();
  });

  it("закреплённая карточка остаётся открытой, когда фокус забирает поле ввода", async () => {
    render(
      <>
        <textarea aria-label="composer" />
        <ThreadContextWindowIndicator usage={usage} />
      </>,
    );
    click(ring());
    await settle();
    act(() => screen.getByRole("textbox", { name: "composer" }).focus());
    await settle();
    expect(composition()).toBeTruthy();
  });

  it("одно касание открывает карточку с раскрытым составом", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(pointer: coarse)",
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
    render(<ThreadContextWindowIndicator usage={usage} />);
    fireEvent.pointerEnter(ring(), { pointerType: "touch" });
    act(() => ring().focus());
    click(ring());
    await settle();
    expect(composition()).toBeTruthy();
  });

  it.each([
    ["без снимка", undefined],
    ["с пустыми категориями", { ...snapshot, categories: [] }],
  ])("сообщает после нажатия, что состава пока нет (%s)", async (_, next) => {
    render(
      <ThreadContextWindowIndicator usage={{ ...usage, snapshot: next }} />,
    );
    const message = "No context breakdown yet. Not every provider reports it.";
    hover(ring());
    await settle();
    expect(screen.queryByText(message)).toBeNull();
    click(ring());
    expect(screen.getByText(message)).toBeTruthy();
    expect(card()!.textContent).toContain("80k");
  });
});

describe("Устаревший снимок", () => {
  const stale: ThreadContextWindowUsage = {
    ...usage,
    usedTokens: 90_000,
    modelContextWindow: 300_000,
  };

  it("показывает состав с временем измерения и долями от окна снимка без порога", () => {
    render(<ThreadContextWindowCard usage={stale} pinned />);
    expect(screen.getByText("30%")).toBeTruthy();
    expect(screen.getByText("≈ 90k of 300k tokens")).toBeTruthy();
    expect(row("messages").textContent).toBe("Messages52.7k20%");
    expect(
      screen.getByText(/^Breakdown measured .*Shares of 258k\.$/),
    ).toBeTruthy();
    expect(marker()).toBeNull();
    expect(screen.queryByText(/auto-compaction/i)).toBeNull();
  });

  it("не подписывает точный снимок временем измерения", () => {
    render(<ThreadContextWindowCard usage={usage} pinned />);
    expect(screen.queryByText(/Breakdown measured/)).toBeNull();
  });
});

describe("Сжатие истории из карточки", () => {
  const compaction = (
    overrides: Partial<ThreadContextCompaction> = {},
  ): ThreadContextCompaction => ({
    status: "ready",
    error: null,
    onCompact: vi.fn(),
    ...overrides,
  });
  const totals: ThreadContextWindowUsage = { ...usage, snapshot: undefined };
  const compactButton = (name = "Compact") =>
    screen.getByRole("button", { name });
  const descriptionOf = (element: HTMLElement) =>
    document.getElementById(element.getAttribute("aria-describedby")!)
      ?.textContent;

  it("до нажатия объясняет, что сводка заменит старую историю", () => {
    const state = compaction();
    render(<ThreadContextWindowCard usage={usage} compaction={state} />);
    expect(compactButton().getAttribute("aria-disabled")).toBe("false");
    expect(descriptionOf(compactButton())).toBe(
      "Replaces the older history with a summary to free up context. Messages stay in the thread.",
    );
    fireEvent.click(compactButton());
    expect(state.onCompact).toHaveBeenCalledOnce();
  });

  it("не показывает кнопку, если provider не умеет сжимать историю", () => {
    render(<ThreadContextWindowCard usage={usage} />);
    expect(screen.queryByRole("button", { name: "Compact" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([
    ["busy", "Compact", "You can compact the history when the agent finishes."],
    [
      "waiting-for-machine",
      "Compact",
      "You can compact the history when the machine reconnects.",
    ],
    [
      "compacting",
      "Compacting…",
      "Compacting the history. New messages wait in the queue until it finishes.",
    ],
  ] as const)(
    "в состоянии %s кнопка не срабатывает, но остаётся в фокусе и называет причину",
    (status, name, reason) => {
      const state = compaction({ status });
      render(<ThreadContextWindowCard usage={usage} compaction={state} />);
      const button = compactButton(name);
      act(() => button.focus());
      fireEvent.click(button);
      expect(state.onCompact).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(button);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(descriptionOf(button)).toBe(reason);
    },
  );

  it("не теряет фокус, когда нажатие запускает сжатие", () => {
    const view = render(
      <ThreadContextWindowCard usage={usage} compaction={compaction()} />,
    );
    const button = compactButton();
    act(() => button.focus());
    view.rerender(
      <ThreadContextWindowCard
        usage={usage}
        compaction={compaction({ status: "compacting" })}
      />,
    );
    expect(document.activeElement).toBe(compactButton("Compacting…"));
  });

  it("объявляет ошибку с подсказкой и разрешает повторить", () => {
    const state = compaction({
      error: "Couldn't compact the history. Wait a few seconds and try again.",
    });
    render(<ThreadContextWindowCard usage={usage} compaction={state} />);
    expect(screen.getByRole("status").textContent).toBe(state.error);
    fireEvent.click(compactButton());
    expect(state.onCompact).toHaveBeenCalledOnce();
  });

  it("прячет прошлую ошибку, пока идёт новая попытка", () => {
    render(
      <ThreadContextWindowCard
        usage={usage}
        compaction={compaction({ status: "compacting", error: "Failed" })}
      />,
    );
    expect(screen.getByRole("status").textContent).not.toBe("Failed");
  });

  it("после отказа provider оставляет объяснение без кнопки", () => {
    render(
      <ThreadContextWindowCard
        usage={usage}
        compaction={compaction({ status: "unsupported" })}
      />,
    );
    expect(screen.queryByRole("button", { name: "Compact" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(
      "This provider can't compact the history on request.",
    );
  });

  it("называет кнопку и причину по-русски", () => {
    render(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowCard
          usage={usage}
          compaction={compaction({ status: "busy" })}
        />
      </LanguageContext.Provider>,
    );
    expect(descriptionOf(compactButton("Сжать"))).toMatch(/агент/);
  });

  it("сообщает об открытии карточки один раз и не закрывает её, пока указатель идёт к кнопке", async () => {
    const onOpen = vi.fn();
    const state = compaction();
    render(
      <ThreadContextWindowIndicator
        usage={totals}
        compaction={state}
        onOpen={onOpen}
      />,
    );
    expect(onOpen).not.toHaveBeenCalled();
    hover(ring());
    await settle();
    expect(onOpen).toHaveBeenCalledOnce();
    unhover(ring());
    hover(card()!);
    await settle();
    fireEvent.click(compactButton());
    expect(state.onCompact).toHaveBeenCalledOnce();
    expect(card()).toBeTruthy();
  });
});
