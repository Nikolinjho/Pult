// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContextSnapshot } from "@pult/domain";
import type { ThreadContextWindowUsage } from "@pult/server-contract";
import { LanguageContext } from "@/lib/i18n";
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

const preview = () =>
  document.querySelector<HTMLElement>("[data-context-preview]");

describe("Индикатор контекста", () => {
  it("подсвечивает строку по сегменту и после наведения возвращает категорию в фокусе", () => {
    render(<ThreadContextWindowCard usage={usage} />);
    expect(screen.queryByRole("group", { name: "In context" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    const scale = within(screen.getByRole("group", { name: "In context" }));
    const messages = scale.getByRole("button", { name: "Messages" });
    const tools = scale.getByRole("button", { name: "Built-in tools" });
    const row = screen.getByRole("button", {
      name: /Messages/,
      expanded: false,
    });
    expect(parseFloat(messages.style.width)).toBeCloseTo(20.43);
    expect(messages.getAttribute("aria-description")).toBe(
      "Tokens 52,700 · 20.4%",
    );

    expect(
      tools.firstElementChild?.classList.contains(
        "motion-reduce:transition-none",
      ),
    ).toBe(true);
    fireEvent.focus(tools);
    expect(preview()?.textContent).toContain("Built-in tools");
    fireEvent.pointerEnter(messages);
    expect(row.classList.contains("bg-state-hover")).toBe(true);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(preview()?.textContent).toContain("Messages");
    expect(preview()?.textContent).toContain("52,700 · 20.4%");
    expect(tools.classList.contains("opacity-20")).toBe(true);
    fireEvent.pointerLeave(messages);
    expect(row.classList.contains("bg-state-hover")).toBe(false);
    expect(preview()?.textContent).toContain("27,300 · 10.6%");
    fireEvent.blur(tools);
    expect(preview()).toBeNull();
  });

  it("сохраняет выбор после касания и убирает сегменты из навигации при сворачивании", () => {
    render(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowCard usage={usage} />
      </LanguageContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Подробнее" }));
    const segment = screen.getByRole("button", { name: "Сообщения" });
    fireEvent.pointerEnter(segment, { pointerType: "touch" });
    fireEvent.click(segment);
    fireEvent.pointerLeave(segment, { pointerType: "touch" });
    expect(document.activeElement).toBe(segment);
    expect(preview()?.textContent).toContain("Сообщения");
    expect(preview()?.textContent?.replaceAll("\u00a0", " ")).toContain(
      "52 700 · 20,4%",
    );
    fireEvent.click(screen.getByRole("button", { name: "Скрыть подробности" }));
    expect(segment).toHaveProperty("disabled", true);
    expect(screen.queryByRole("button", { name: "Сообщения" })).toBeNull();
    expect(preview()).toBeNull();
  });

  it("не даёт выбрать пустую категорию и обновляет данные по новому замеру", () => {
    const view = render(<ThreadContextWindowCard usage={usage} />);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    const messages = screen.getByRole("button", { name: "Messages" });
    fireEvent.focus(messages);
    fireEvent.pointerEnter(
      screen.getByRole("button", { name: "Built-in tools" }),
    );
    expect(preview()?.textContent).toContain("Built-in tools");
    const categories = snapshot.categories.map((category) => {
      if (category.id === "tools") return { ...category, tokens: 0 };
      if (category.id === "messages")
        return { ...category, tokens: usage.usedTokens };
      return category;
    });
    view.rerender(
      <ThreadContextWindowCard
        usage={{ ...usage, snapshot: { ...snapshot, categories } }}
      />,
    );
    const scale = within(screen.getByRole("group", { name: "In context" }));
    expect(scale.getAllByRole("button")).toHaveLength(1);
    expect(preview()?.textContent).toContain("80,000 · 31.0%");
    expect(screen.getByText("Built-in tools")).toBeTruthy();
  });

  it("отмечает порог в долях окна и показывает остаток до него в обеих локалях", () => {
    const view = render(<ThreadContextWindowCard usage={usage} />);
    expect(screen.getByText("Until auto-compaction ≈ 138k")).toBeTruthy();
    expect(screen.getByText("Threshold 218k")).toBeTruthy();
    expect(screen.getByText("31% used")).toBeTruthy();
    expect(parseFloat(marker()!.style.left)).toBeCloseTo(84.496);
    view.rerender(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowCard usage={usage} />
      </LanguageContext.Provider>,
    );
    expect(screen.getByText("До автосжатия ≈ 138 тыс.")).toBeTruthy();
    expect(screen.getByText("Порог 218 тыс.")).toBeTruthy();
    expect(screen.getByText("Занято 31%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Подробнее" }));
    expect(screen.getByText("Оценка на момент последнего замера")).toBeTruthy();
    expect(screen.getByText("Доступно по запросу")).toBeTruthy();
    expect(screen.getByText("Системные инструменты")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Сообщения/, expanded: false }),
    );
    expect(screen.getByText("Результаты инструментов")).toBeTruthy();
    expect(screen.getByText("52 700")).toBeTruthy();
    expect(screen.getByText("20,4%")).toBeTruthy();
  });

  it("локализует доступное имя кнопки индикатора", () => {
    render(
      <LanguageContext.Provider value="ru">
        <ThreadContextWindowIndicator usage={usage} />
      </LanguageContext.Provider>,
    );
    expect(
      screen.getByRole("button", { name: "Окно контекста заполнено на 31%" }),
    ).toBeTruthy();
  });

  it.each([null, 0, 259_000])(
    "скрывает метку при пороге %s и сохраняет категории и свободную долю окна",
    (autoCompactAtTokens) => {
      render(
        <ThreadContextWindowCard
          usage={{ ...usage, snapshot: { ...snapshot, autoCompactAtTokens } }}
        />,
      );
      expect(marker()).toBeNull();
      expect(screen.queryByText(/auto-compaction/)).toBeNull();
      expect(screen.getByText("69% left")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Show details" }));
      expect(
        screen.getByRole("button", { name: /Messages/, expanded: false }),
      ).toBeTruthy();
    },
  );

  it("удаляет порог и категории при обновлении без снимка или с чужими итогами", () => {
    const view = render(<ThreadContextWindowCard usage={usage} />);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    for (const update of [{ snapshot: undefined }]) {
      view.rerender(
        <ThreadContextWindowCard usage={{ ...usage, ...update }} />,
      );
      expect(marker()).toBeNull();
      expect(screen.queryByText(/auto-compaction/)).toBeNull();
      expect(screen.queryByText("Messages")).toBeNull();
    }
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
      expect(screen.getByText("Until auto-compaction ≈ 0")).toBeTruthy();
      expect(marker()).toBeTruthy();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("снимает подсветку, когда в новом замере исчезает выбранная категория", () => {
    const view = render(<ThreadContextWindowCard usage={usage} />);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    fireEvent.pointerEnter(
      screen.getByRole("button", { name: /Messages/, expanded: false }),
    );
    const next = {
      ...snapshot,
      categories: snapshot.categories.filter(
        (category) => category.id !== "messages",
      ),
    };
    view.rerender(
      <ThreadContextWindowCard usage={{ ...usage, snapshot: next }} />,
    );
    const segment = document.querySelector('[data-context-category="tools"]')!;
    expect(segment.classList.contains("opacity-20")).toBe(false);
    expect(preview()).toBeNull();
  });

  it("связывает фокус и наведение только с занятыми сегментами и сохраняет раскрытие", () => {
    render(<ThreadContextWindowCard usage={usage} />);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    const messages = screen.getByRole("button", {
      name: /Messages/,
      expanded: false,
    });
    const tools = screen.getByText("Built-in tools").closest("[tabindex]")!;
    expect(tools.getAttribute("tabindex")).toBe("0");
    const segments = document.querySelectorAll("[data-context-category]");
    const dimmed = () =>
      Array.from(segments)
        .filter((segment) => segment.classList.contains("opacity-20"))
        .map((segment) => segment.getAttribute("data-context-category"));
    expect(segments).toHaveLength(2);
    fireEvent.click(tools);
    expect(document.activeElement).toBe(tools);
    expect(dimmed()).toEqual(["messages"]);
    fireEvent.pointerEnter(messages);
    expect(dimmed()).toEqual(["tools"]);
    fireEvent.pointerLeave(messages);
    expect(dimmed()).toEqual(["messages"]);
    fireEvent.blur(tools);
    expect(dimmed()).toEqual([]);
    fireEvent.focus(messages);
    fireEvent.click(messages);
    expect(messages.getAttribute("aria-expanded")).toBe("true");
    expect(dimmed()).toEqual(["tools"]);
    fireEvent.blur(messages);
    fireEvent.focus(screen.getByRole("button", { name: /System tools/ }));
    expect(dimmed()).toEqual([]);
    fireEvent.pointerEnter(tools);
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(dimmed()).toEqual([]);
  });
});

const ring = () =>
  screen.getByRole("button", { name: "Context window 31% used" });
const card = () => screen.queryByRole("dialog");
const composition = () => screen.queryByRole("group", { name: "In context" });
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
    expect(screen.getByText("30% used")).toBeTruthy();
    expect(screen.getByText("90k")).toBeTruthy();
    expect(screen.getByText("20.4%")).toBeTruthy();
    expect(
      screen.getByText(/^Breakdown measured .*Shares of 258k\.$/),
    ).toBeTruthy();
    expect(marker()).toBeNull();
    expect(screen.queryByText(/auto-compaction/)).toBeNull();
  });

  it("не подписывает точный снимок временем измерения", () => {
    render(<ThreadContextWindowCard usage={usage} pinned />);
    expect(screen.queryByText(/Breakdown measured/)).toBeNull();
  });
});
