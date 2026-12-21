// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { AppToastContent } from "./app-toast";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AppToastContent", () => {
  it("wraps titles and descriptions while keeping actions available", () => {
    render(
      <AppToastContent
        action={{ label: "View log", onClick: vi.fn() }}
        cancel={{ label: "Dismiss", onClick: vi.fn() }}
        description="A deliberately long detail that can wrap"
        title="A deliberately long visual bell title that can wrap"
        tone="error"
      />,
    );

    expect(
      screen
        .getByText("A deliberately long visual bell title that can wrap")
        .classList.contains("line-clamp-4"),
    ).toBe(true);
    expect(
      screen
        .getByText("A deliberately long detail that can wrap")
        .classList.contains("line-clamp-4"),
    ).toBe(true);
    expect(
      screen
        .getByRole("button", { name: "View log" })
        .parentElement?.classList.contains("flex-wrap"),
    ).toBe(true);
    expect(
      screen
        .getByRole("button", { name: "View log" })
        .classList.contains("underline"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Dismiss notification" }),
    ).toBeDefined();
  });

  it.each([
    ["success", "CircleCheck"],
    ["error", "AlertCircle"],
  ] as const)(
    "меняет индикатор на %s без перемещения текста и фокуса",
    (tone, icon) => {
      const toast = (state: "loading" | typeof tone) => (
        <AppToastContent id="job" title="Notes" tone={state} />
      );
      const view = render(toast("loading"));
      const title = screen.getByTestId("app-toast-title");
      const dismiss = screen.getByRole("button");
      dismiss.focus();
      const slot = view.container.querySelector(
        '[data-icon="Loading"]',
      )!.parentElement!;
      const cancel = vi.fn();
      const animate = vi.fn(() => ({ cancel }));
      Object.defineProperty(slot, "animate", { value: animate });

      view.rerender(toast(tone));
      expect(slot.querySelector(`[data-icon="${icon}"]`)).not.toBeNull();
      expect(slot.querySelector('[data-icon="Loading"]')).toBeNull();
      expect(screen.getByTestId("app-toast-title")).toBe(title);
      expect(document.activeElement).toBe(dismiss);
      expect(animate).toHaveBeenCalledWith(
        expect.any(Array),
        expect.objectContaining({ duration: 180 }),
      );
      view.rerender(toast(tone));
      expect(animate).toHaveBeenCalledOnce();
      view.unmount();
      expect(cancel).toHaveBeenCalledOnce();
    },
  );

  it("сразу показывает результат при уменьшении движения", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const toast = (tone: "loading" | "error") => (
      <LanguageContext.Provider value="ru">
        <AppToastContent id="job" title="Заметки" tone={tone} />
      </LanguageContext.Provider>
    );
    const view = render(toast("loading"));
    const slot = view.container.querySelector(
      '[data-icon="Loading"]',
    )!.parentElement!;
    const animate = vi.fn();
    Object.defineProperty(slot, "animate", { value: animate });
    view.rerender(toast("error"));
    expect(slot.querySelector('[data-icon="AlertCircle"]')).not.toBeNull();
    expect(animate).not.toHaveBeenCalled();
    screen.getByRole("button", { name: "Закрыть уведомление" });
  });

  it("neutralizes Sonner margins on custom toast icons", () => {
    const { container } = render(
      <AppToastContent title="Thread archived" tone="success" />,
    );

    expect(
      container.querySelector<SVGElement>('[data-icon="CircleCheck"]')?.style
        .margin,
    ).toBe("0px");
    expect(
      container.querySelector<SVGElement>('[data-icon="X"]')?.style.margin,
    ).toBe("0px");
  });

  it("показывает время для Undo и приостанавливает отсчёт при фокусе", async () => {
    vi.useFakeTimers();
    try {
      const onDismiss = vi.fn();
      const { container } = render(
        <AppToastContent
          countdownMs={7_000}
          cancel={{ label: "Undo", onClick: vi.fn() }}
          onDismiss={onDismiss}
          title="Thread archived"
          tone="success"
        />,
      );
      const line = container.querySelector("[data-toast-countdown]");
      expect(line).not.toBeNull();
      const undo = screen.getByRole("button", { name: "Undo" });
      await act(() => vi.advanceTimersByTime(5_000));
      act(() => undo.focus());
      await act(() => vi.advanceTimersByTime(7_000));
      expect(onDismiss).not.toHaveBeenCalled();
      await act(async () => undo.blur());
      await act(() => vi.advanceTimersByTime(1_999));
      expect(onDismiss).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTime(1));
      expect(onDismiss).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("закрывает отмену удаления по серверному сроку даже при фокусе в браузере", async () => {
    vi.useFakeTimers();
    try {
      const onDismiss = vi.fn();
      const { container } = render(
        <AppToastContent
          countdownMs={7000}
          countdownUntil={Date.now() + 2500}
          action={{ label: "Undo", onClick: vi.fn() }}
          onDismiss={onDismiss}
          title="Deletion scheduled"
          tone="success"
        />,
      );
      expect(container.querySelector("[data-toast-countdown]")).not.toBeNull();
      const undo = screen.getByRole("button", { name: "Undo" });
      act(() => undo.focus());
      expect(undo.textContent).toContain("3s");
      await act(() => vi.advanceTimersByTime(1500));
      expect(undo.textContent).toContain("1s");
      await act(() => vi.advanceTimersByTime(1000));
      expect(onDismiss).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("dismisses from the visible close control", () => {
    const onDismiss = vi.fn();
    render(
      <AppToastContent
        onDismiss={onDismiss}
        title="Plugin settings saved"
        tone="success"
      />,
    );

    screen.getByRole("button", { name: "Dismiss notification" }).click();

    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
