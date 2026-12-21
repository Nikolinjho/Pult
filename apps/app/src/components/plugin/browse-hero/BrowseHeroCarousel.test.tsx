// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { CREATE_PLUGIN_PROMPT } from "@pult/client-core";
import {
  BROWSE_ARCHETYPES,
  UTILITY_EXAMPLES,
  briefPrompt,
} from "./browse-hero-archetypes";
import { BrowseArchetypeCards } from "./BrowseArchetypeCards";
import { BrowseHeroCarousel } from "./BrowseHeroCarousel";
import { TooltipProvider } from "@pult/shared-ui/tooltip";

const openComposer = vi.fn<(seed: string | undefined) => void>();

vi.mock("@/components/plugin/PluginNewThreadComposer", () => ({
  PluginNewThreadComposer: ({ initialPrompt }: { initialPrompt?: string }) => {
    openComposer(initialPrompt);
    return <div data-testid="real-composer">{initialPrompt}</div>;
  },
}));
vi.mock("@/hooks/mutations/thread-runtime-mutations", () => ({
  useCreateThread: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));

afterEach(() => {
  cleanup();
  openComposer.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function expectMotion(state: "running" | "paused") {
  const chips = document.querySelectorAll<HTMLElement>(".pult-hero-chip");
  expect(chips).toHaveLength(BROWSE_ARCHETYPES.length);
  for (const chip of chips) expect(chip.style.animationPlayState).toBe(state);
}

describe("Управление показом примеров", () => {
  it("останавливает все значки и продолжает показ с оставшегося времени", () => {
    vi.useFakeTimers();
    render(<BrowseHeroCarousel />);
    expectMotion("running");
    advance(2000);
    const pause = screen.getByRole("button", { name: "Pause slideshow" });
    fireEvent.pointerOver(pause);
    fireEvent.focus(pause);
    fireEvent.click(pause);
    fireEvent.pointerOut(pause);
    fireEvent.blur(pause);
    advance(10000);
    expectMotion("paused");
    expect(screen.getByRole("tabpanel", { name: "Kanban board" })).toBeTruthy();
    const resume = screen.getByRole("button", { name: "Resume slideshow" });
    fireEvent.pointerOver(resume);
    fireEvent.focus(resume);
    fireEvent.click(resume);
    expectMotion("running");
    advance(2999);
    expect(
      screen.getByRole("tab", { name: "Kanban board", selected: true }),
    ).toBeTruthy();
    advance(1);
    expect(
      screen.getByRole("tab", { name: "Live dashboard", selected: true }),
    ).toBeTruthy();
    advance(5000);
    expect(
      screen.getByRole("tab", { name: "Chief of staff", selected: true }),
    ).toBeTruthy();
  });

  it("сохраняет паузу при ручном выборе, смене языка и открытии редактора", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <LanguageContext.Provider value="en">
        <BrowseHeroCarousel />
      </LanguageContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pause slideshow" }));
    const last = screen.getByRole("tab", { name: "Support inbox" });
    fireEvent.keyDown(screen.getByRole("tab", { selected: true }), {
      key: "End",
    });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Home" });
    expect(document.activeElement).toBe(
      screen.getByRole("tab", { name: "Kanban board" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Video editor" }));
    expect(screen.getByRole("tabpanel", { name: "Video editor" })).toBeTruthy();
    rerender(
      <LanguageContext.Provider value="ru">
        <BrowseHeroCarousel openRequest={{ nonce: 1 }} />
      </LanguageContext.Provider>,
    );
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expectMotion("paused");
    rerender(
      <LanguageContext.Provider value="ru">
        <BrowseHeroCarousel openRequest={{ nonce: 2, close: true }} />
      </LanguageContext.Provider>,
    );
    advance(11000);
    expect(
      screen.getByRole("button", { name: "Продолжить показ слайдов" }),
    ).toBeTruthy();
    const current = screen.getByRole("tab", {
      name: "Видеоредактор",
      selected: true,
    });
    const panel = screen.getByRole("tabpanel", { name: "Видеоредактор" });
    expect(current.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(current.id);
    expect(panel.textContent).toContain("Титры");
    fireEvent.click(
      screen.getByRole("button", { name: "Продолжить показ слайдов" }),
    );
    expect(
      screen.getByRole("button", { name: "Приостановить показ слайдов" }),
    ).toBeTruthy();
    advance(5000);
    expect(screen.getByRole("tabpanel", { name: "Прототипы" })).toBeTruthy();
  });

  it("учитывает фокус и наведение независимо", () => {
    vi.useFakeTimers();
    render(<BrowseHeroCarousel />);
    const tab = screen.getByRole("tab", { selected: true });
    fireEvent.pointerOver(tab);
    fireEvent.focus(tab);
    fireEvent.pointerOut(tab);
    advance(5000);
    expectMotion("paused");
    fireEvent.pointerOver(tab);
    fireEvent.blur(tab);
    advance(5000);
    expectMotion("paused");
    expect(screen.getByRole("tab", { selected: true })).toBe(tab);
    fireEvent.pointerOut(tab);
    advance(5000);
    expect(screen.getByRole("tab", { selected: true })).not.toBe(tab);
    expectMotion("running");
  });

  it("при скрытии документа приостанавливает показ и движение значков", () => {
    vi.useFakeTimers();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    render(<BrowseHeroCarousel />);
    advance(1000);
    hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    advance(12000);
    expectMotion("paused");
    expect(screen.getByRole("tabpanel", { name: "Kanban board" })).toBeTruthy();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    expectMotion("running");
    advance(4000);
    expect(
      screen.getByRole("tabpanel", { name: "Live dashboard" }),
    ).toBeTruthy();
  });

  it("при уменьшении движения останавливает автопоказ и оставляет ручной выбор", () => {
    vi.useFakeTimers();
    const media = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", () => media);
    render(<BrowseHeroCarousel />);
    expectMotion("running");
    act(() => {
      media.matches = true;
      media.dispatchEvent(new Event("change"));
    });
    expectMotion("paused");
    expect(
      screen.queryByRole("button", { name: "Pause slideshow" }),
    ).toBeNull();
    const chosen = screen.getByRole("tab", { name: "Live dashboard" });
    fireEvent.click(chosen);
    advance(10000);
    expect(screen.getByRole("tab", { selected: true })).toBe(chosen);
    expect(document.querySelector(".pult-hero-progress-fill")).toBeNull();
  });

  it("при отключённом автопоказе не запускает движение и не рисует вложенные рамки", () => {
    render(<BrowseHeroCarousel autoplay={false} />);
    expectMotion("paused");
    expect(
      screen.queryByRole("button", { name: "Pause slideshow" }),
    ).toBeNull();
    for (const tab of screen.getAllByRole("tab")) {
      fireEvent.click(tab);
      const panel = screen.getByRole("tabpanel");
      expect(tab.getAttribute("aria-controls")).toBe(panel.id);
      const frame = panel.closest(".border");
      expect(frame).not.toBeNull();
      expect(frame?.querySelector(".border, .border-dashed")).toBeNull();
    }
  });
});

describe("BrowseHeroCarousel", () => {
  it("moves between slides from the tablist and wraps at both ends", () => {
    render(<BrowseHeroCarousel autoplay={false} />);

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(BROWSE_ARCHETYPES.length);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowRight" });
    expect(screen.getAllByRole("tab")[1]?.getAttribute("aria-selected")).toBe(
      "true",
    );

    fireEvent.keyDown(screen.getAllByRole("tab")[1] as HTMLElement, {
      key: "ArrowLeft",
    });
    fireEvent.keyDown(screen.getAllByRole("tab")[0] as HTMLElement, {
      key: "ArrowLeft",
    });
    const last = BROWSE_ARCHETYPES.length - 1;
    expect(
      screen.getAllByRole("tab")[last]?.getAttribute("aria-selected"),
    ).toBe("true");

    fireEvent.keyDown(screen.getAllByRole("tab")[last] as HTMLElement, {
      key: "ArrowRight",
    });
    expect(screen.getAllByRole("tab")[0]?.getAttribute("aria-selected")).toBe(
      "true",
    );
  });

  it("opens blank-seeded and closes through the openRequest channel", () => {
    const { rerender } = render(
      <BrowseHeroCarousel autoplay={false} openRequest={null} />,
    );
    expect(screen.queryByTestId("real-composer")).toBeNull();

    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 1, seed: CREATE_PLUGIN_PROMPT }}
      />,
    );
    expect(screen.getByTestId("real-composer")).toBeTruthy();
    expect(openComposer).toHaveBeenCalledWith(CREATE_PLUGIN_PROMPT);
    expect(screen.queryByRole("tab")).toBeNull();

    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 2, close: true }}
      />,
    );
    expect(screen.queryByTestId("real-composer")).toBeNull();
    expect(screen.getAllByRole("tab")).toHaveLength(BROWSE_ARCHETYPES.length);
  });

  it("reports composing transitions exactly once each", () => {
    const onComposingChange = vi.fn();
    const { rerender } = render(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={null}
        onComposingChange={onComposingChange}
      />,
    );

    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 1, seed: CREATE_PLUGIN_PROMPT }}
        onComposingChange={onComposingChange}
      />,
    );
    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 2, seed: briefPrompt(BROWSE_ARCHETYPES[0]!) }}
        onComposingChange={onComposingChange}
      />,
    );
    expect(onComposingChange).toHaveBeenCalledTimes(1);
    expect(onComposingChange).toHaveBeenLastCalledWith(true);

    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 3, close: true }}
        onComposingChange={onComposingChange}
      />,
    );
    expect(onComposingChange).toHaveBeenCalledTimes(2);
    expect(onComposingChange).toHaveBeenLastCalledWith(false);
  });

  it("opens and re-seeds from external requests, ignoring stale nonces", () => {
    const first = BROWSE_ARCHETYPES[0]!;
    const second = BROWSE_ARCHETYPES[1]!;
    const { rerender } = render(
      <BrowseHeroCarousel autoplay={false} openRequest={null} />,
    );
    expect(screen.queryByTestId("real-composer")).toBeNull();

    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 1, seed: briefPrompt(first) }}
      />,
    );
    expect(openComposer).toHaveBeenLastCalledWith(briefPrompt(first));

    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 2, seed: briefPrompt(second) }}
      />,
    );
    expect(openComposer).toHaveBeenLastCalledWith(briefPrompt(second));

    rerender(
      <BrowseHeroCarousel
        autoplay={false}
        openRequest={{ nonce: 2, seed: briefPrompt(first) }}
      />,
    );
    expect(openComposer).toHaveBeenLastCalledWith(briefPrompt(second));
    expect(screen.getByTestId("real-composer").textContent).toBe(
      briefPrompt(second),
    );
  });

  it("ignores open requests while the composer is disabled for stories", () => {
    render(
      <BrowseHeroCarousel
        autoplay={false}
        composerDisabled
        openRequest={{ nonce: 1, seed: CREATE_PLUGIN_PROMPT }}
      />,
    );
    expect(screen.queryByTestId("real-composer")).toBeNull();
  });
});

describe("BrowseArchetypeCards", () => {
  it("показывает русские подписи и сохраняет исходные запросы обоих типов", () => {
    const onCreate = vi.fn();
    render(
      <LanguageContext.Provider value="ru">
        <BrowseArchetypeCards onCreate={onCreate} />
      </LanguageContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Канбан-доска/ }));
    expect(onCreate).toHaveBeenLastCalledWith(
      briefPrompt(BROWSE_ARCHETYPES[0]!),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Панель Сохраняй/ }));
    expect(onCreate).toHaveBeenLastCalledWith(
      briefPrompt(UTILITY_EXAMPLES[0]!),
    );
  });

  it("seeds a use-case card's full prompt through onCreate", () => {
    const onCreate = vi.fn();
    render(
      <TooltipProvider>
        <BrowseArchetypeCards onCreate={onCreate} />
      </TooltipProvider>,
    );

    const target = BROWSE_ARCHETYPES[2]!;
    fireEvent.click(screen.getByText(target.title));

    expect(onCreate).toHaveBeenCalledWith(briefPrompt(target));
  });

  it("seeds a utility example's prompt and shows both tiers", () => {
    const onCreate = vi.fn();
    render(
      <TooltipProvider>
        <BrowseArchetypeCards onCreate={onCreate} />
      </TooltipProvider>,
    );

    for (const archetype of BROWSE_ARCHETYPES) {
      expect(screen.getByText(archetype.title)).toBeTruthy();
    }
    for (const example of UTILITY_EXAMPLES) {
      expect(screen.getByText(example.label)).toBeTruthy();
    }

    const utility = UTILITY_EXAMPLES[3]!;
    fireEvent.click(screen.getByText(utility.label));
    expect(onCreate).toHaveBeenCalledWith(
      `${CREATE_PLUGIN_PROMPT}${utility.brief}.`,
    );
  });
});
