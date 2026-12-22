// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Icon, ICON_NAMES } from "../components/ui/icon";
import "../components/ui/icon-extended";
import { installIconMotion } from "./icon-motion";

const animate = vi.fn(function (
  this: Element,
  frames: Keyframe[],
  opts: KeyframeAnimationOptions,
) {
  return { cancel: vi.fn(), element: this, frames, opts };
});
const media = Object.assign(new EventTarget(), { matches: false });
let dispose: () => void;
const descriptor = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "animate",
);

beforeEach(() => {
  media.matches = false;
  vi.stubGlobal("matchMedia", () => media);
  Object.defineProperty(Element.prototype, "animate", {
    value: animate,
    configurable: true,
  });
  dispose = installIconMotion(document);
});

afterEach(() => {
  dispose();
  cleanup();
  if (descriptor)
    Object.defineProperty(Element.prototype, "animate", descriptor);
  else Reflect.deleteProperty(Element.prototype, "animate");
  animate.mockClear();
  vi.unstubAllGlobals();
});

describe("Движение деталей значков", () => {
  it("для каждого значка запускает конечное движение без изменения разметки и размера кнопок", () => {
    const view = render(
      <>
        {ICON_NAMES.map((name) => (
          <button key={name}>
            <Icon name={name} />
          </button>
        ))}
      </>,
    );
    const rows = view.container.querySelectorAll("button");
    expect(rows.length).toBe(ICON_NAMES.length);
    for (const button of rows) {
      const initial = button.innerHTML;
      const name = button.firstElementChild?.getAttribute("data-icon");
      animate.mockClear();
      fireEvent.pointerOver(button, { pointerType: "mouse" });
      expect(animate.mock.calls.length > 0, name ?? "").toBe(
        name !== "Spinner" && name !== "Loading",
      );
      for (const call of animate.mock.results) {
        expect(call.value.element).not.toBe(button);
        expect(button.contains(call.value.element)).toBe(true);
        expect(call.value.opts.duration).toBeGreaterThanOrEqual(750);
        expect(call.value.opts.duration).toBeLessThanOrEqual(1625);
      }
      expect(button.innerHTML).toBe(initial);
    }
  });

  it("двигает только плюс, затем линзу и ручку поиска и две галочки по очереди", () => {
    const view = render(
      <>
        <button>
          <Icon name="MessageSquarePlus" />
        </button>
        <button>
          <Icon name="Search" />
        </button>
        <button>
          <Icon name="ListTodo" />
        </button>
      </>,
    );
    const [plus, search, tasks] = view.container.querySelectorAll("button");
    fireEvent.pointerOver(plus!);
    expect(animate.mock.results[0]?.value.element).toBe(
      plus!.querySelector("path:last-child"),
    );
    fireEvent.pointerOver(search!);
    expect(animate).toHaveBeenCalledTimes(3);
    fireEvent.pointerOver(tasks!);
    expect(animate).toHaveBeenCalledTimes(5);
    expect(animate.mock.calls.at(-1)?.[1].delay).toBe(275);
    expect(animate.mock.results.slice(-2).map((c) => c.value.element)).toEqual(
      [...tasks!.querySelectorAll("path")].slice(-2),
    );
  });

  it("поддерживает фокус, плагины и касание без повторов внутри кнопки", () => {
    const view = render(
      <>
        <button>
          <Icon name="Settings" />
          <span>Настройки</span>
        </button>
        <button>
          <span data-icon-root="" data-plugin-icon-asset="plugin" />
        </button>
      </>,
    );
    const [settings, plugin] = view.getAllByRole("button");
    settings.focus();
    expect(animate.mock.calls[0]?.[1].duration).toBe(1175);
    expect(animate.mock.calls[0]?.[0][0]?.transform).toBe("rotate(-45deg)");
    fireEvent.pointerOver(settings.querySelector("span")!, {
      relatedTarget: settings,
    });
    expect(animate).toHaveBeenCalledTimes(1);
    fireEvent.pointerOver(plugin, { pointerType: "touch" });
    expect(animate).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(plugin, { pointerType: "touch", button: 0 });
    expect(animate).toHaveBeenCalledTimes(2);
  });

  it("не двигает отключённые элементы, метки, графики и значки при переносе", () => {
    const view = render(
      <>
        <button disabled>
          <Icon name="Plus" />
        </button>
        <button aria-disabled="true">
          <Icon name="Zap" />
        </button>
        <button>
          <span data-nav-rail-badge="">
            <Icon name="Check" />
          </span>
        </button>
        <button>
          <Icon name="Plug02" />
        </button>
        <svg viewBox="0 0 24 24">
          <path />
        </svg>
      </>,
    );
    const rows = view.getAllByRole("button");
    for (const row of rows.slice(0, 3)) fireEvent.pointerOver(row);
    fireEvent.pointerOver(rows[3]!, { buttons: 1 });
    fireEvent.pointerOver(view.container.lastElementChild!);
    expect(animate).not.toHaveBeenCalled();
  });

  it("не двигает значок, который вращается с учётом prefers-reduced-motion", () => {
    const button = render(
      <button>
        <Icon name="RotateCw" className="motion-safe:animate-spin" />
      </button>,
    ).getByRole("button");
    fireEvent.pointerOver(button);
    expect(animate).not.toHaveBeenCalled();
  });

  it("прерывает собственные эффекты при уменьшении движения и отключении обработчиков", () => {
    const button = render(
      <button>
        <Icon name="Repeat" />
      </button>,
    ).getByRole("button");
    fireEvent.pointerOver(button);
    expect(animate.mock.calls[0]?.[0].at(-1)?.transform).toBe("rotate(180deg)");
    expect(animate.mock.calls[0]?.[1].duration).toBe(1525);
    media.matches = true;
    media.dispatchEvent(new Event("change"));
    expect(animate.mock.results[0]?.value.cancel).toHaveBeenCalledOnce();
    fireEvent.pointerOver(button);
    expect(animate).toHaveBeenCalledTimes(1);
    media.matches = false;
    media.dispatchEvent(new Event("change"));
    fireEvent.pointerOver(button);
    dispose();
    fireEvent.pointerOver(button);
    expect(animate).toHaveBeenCalledTimes(2);
  });
});
