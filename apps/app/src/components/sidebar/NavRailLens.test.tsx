// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NavRailLens } from "./NavRailLens";

function setup() {
  const view = render(
    <div>
      <NavRailLens />
      <nav data-sidebar-navigation-placement="rail">
        <button data-nav-rail-control="">
          <svg data-icon-root="" />
        </button>
        <button data-nav-rail-control="" disabled />
      </nav>
      <button data-nav-rail-control="">Настройки</button>
      <button>Строка списка</button>
    </div>,
  );
  const [first, disabled, settings, row] = view.getAllByRole("button");
  const lens = view.container.querySelector<HTMLElement>(".pult-nav-rail-lens");
  return { first, disabled, settings, row, lens, unmount: view.unmount };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Линза на узкой панели", () => {
  it("перемещается от значка к настройкам, сохраняет размеры кнопок и гаснет при выходе", async () => {
    vi.useFakeTimers();
    const { first, settings, lens } = setup();
    vi.spyOn(settings, "getBoundingClientRect").mockReturnValue(
      new DOMRect(8, 320, 24, 24),
    );
    fireEvent.pointerOver(first.querySelector("svg")!);
    expect(lens?.hasAttribute("data-visible")).toBe(true);
    expect(lens?.hasAttribute("data-travel")).toBe(false);
    fireEvent.pointerOut(first);
    fireEvent.pointerOver(settings);
    await act(() => vi.advanceTimersByTime(110));
    expect(first.hasAttribute("data-lens-active")).toBe(false);
    expect(settings.hasAttribute("data-lens-active")).toBe(true);
    expect(settings.style.transform).toBe("");
    expect(lens?.hasAttribute("data-travel")).toBe(true);
    expect(lens?.style.translate).toBe("8px 320px");
    expect(lens?.style.width).toBe("24px");
    fireEvent.pointerOut(settings);
    await act(() => vi.advanceTimersByTime(110));
    expect(lens?.hasAttribute("data-visible")).toBe(false);
    expect(settings.hasAttribute("data-lens-active")).toBe(false);
  });

  it("следует за фокусом с клавиатуры только по кнопкам панели", () => {
    const { first, settings, row, lens } = setup();
    first.focus();
    expect(first.hasAttribute("data-lens-active")).toBe(true);
    settings.focus();
    expect(settings.hasAttribute("data-lens-active")).toBe(true);
    expect(lens?.hasAttribute("data-travel")).toBe(true);
    row.focus();
    expect(lens?.hasAttribute("data-visible")).toBe(false);
  });

  it("пропускает нажатый указатель, касание, неактивную кнопку и строки списка", () => {
    const { first, disabled, row, lens } = setup();
    fireEvent.pointerOver(first, { pointerType: "touch" });
    fireEvent.pointerOver(first, { buttons: 1 });
    fireEvent.pointerOver(disabled);
    fireEvent.pointerOver(row);
    expect(lens?.hasAttribute("data-visible")).toBe(false);
  });

  it("снимает подсветку при перетаскивании, прокрутке и размонтировании", () => {
    const { first, lens, unmount } = setup();
    for (const reset of [
      () => fireEvent.pointerMove(first, { buttons: 1 }),
      () => fireEvent.scroll(first),
      () => fireEvent.dragStart(first),
      () => fireEvent.pointerCancel(first),
      () => fireEvent.blur(window),
      unmount,
    ]) {
      fireEvent.pointerOver(first);
      expect(first.hasAttribute("data-lens-active")).toBe(true);
      reset();
      expect(lens?.hasAttribute("data-visible")).toBe(false);
      expect(first.hasAttribute("data-lens-active")).toBe(false);
    }
  });

  it("убирает линзу, когда пункт становится недоступен", async () => {
    const { first, lens } = setup();
    fireEvent.pointerOver(first);
    first.setAttribute("disabled", "");
    await waitFor(() => expect(lens?.hasAttribute("data-visible")).toBe(false));
  });

  it("при уменьшении движения оставляет исходные кнопки без линзы", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const { first, lens } = setup();
    expect(lens).toBeNull();
    fireEvent.pointerOver(first);
    expect(first.hasAttribute("data-lens-active")).toBe(false);
  });
});
