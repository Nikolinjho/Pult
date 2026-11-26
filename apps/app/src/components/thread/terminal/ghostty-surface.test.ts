// @vitest-environment jsdom
import { UrlRegexProvider, type ILink } from "ghostty-web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { settleLazyModules } from "@/test/lazy-modules";
import { openGhosttySurface } from "./ghostty-terminal";
import { writeTerminalOutput, forwardTerminalData } from "./ThreadTerminalView";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("панель Ghostty", () => {
  it("игнорирует загрузку, завершившуюся после закрытия панели", async () => {
    const container = document.createElement("div");
    const controller = new AbortController();
    const result = openGhosttySurface({
      container,
      signal: controller.signal,
      theme: {},
      fontFamily: "monospace",
      onInput: vi.fn(),
      onLink: vi.fn(),
    });
    controller.abort();
    expect(await settleLazyModules(result)).toBeNull();
    expect(container.childNodes).toHaveLength(0);
  });

  it("сохраняет фокус, подавляет ответы при replay и подтверждает разбор до отрисовки", async () => {
    const ctx = new Proxy(
      { measureText: () => ({ width: 8 }) },
      {
        get: (target, prop) => Reflect.get(target, prop) ?? (() => undefined),
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    const container = document.createElement("div");
    const input = document.createElement("input");
    document.body.append(container, input);
    input.focus();
    const controller = new AbortController();
    const replayWriteState = { suppressedWriteCount: 0 };
    const received: string[] = [];
    const onLink = vi.fn();
    const onKey = (event: KeyboardEvent) =>
      !(event.metaKey && event.code === "KeyF");
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const openWindow = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      const surface = await settleLazyModules(
        openGhosttySurface({
          container,
          signal: controller.signal,
          fontFamily: "monospace",
          theme: {},
          onKey,
          onLink,
          onInput: (data) =>
            forwardTerminalData({
              data,
              replayWriteState,
              sessionStatus: "running",
              onInput: (bytes) =>
                received.push(Buffer.from(bytes, "base64").toString("utf8")),
            }),
        }),
      );
      if (!surface) throw new Error("Панель не открылась");
      expect(document.activeElement).toBe(input);
      const terminal = surface.terminal;
      const data = new TextEncoder().encode("Цена\x1b[6n");
      const order: number[] = [];
      for (const [seq, chunk] of [
        data.subarray(0, 1),
        data.subarray(1),
      ].entries()) {
        writeTerminalOutput({
          data: chunk,
          terminal: surface,
          isReplay: true,
          replayWriteState,
          onParsed: () => order.push(seq + 1),
        });
      }
      expect(received).toEqual([]);
      expect(order).toEqual([1, 2]);
      expect(terminal.buffer.active.getLine(0)?.translateToString(true)).toBe(
        "Цена",
      );
      surface.write("\x1b[6n");
      expect(received).toEqual(["\x1b[1;5R"]);
      const host = terminal.element!;
      host.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "f",
          code: "KeyF",
          metaKey: true,
          bubbles: true,
        }),
      );
      host.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "c",
          code: "KeyC",
          ctrlKey: true,
          bubbles: true,
        }),
      );
      expect(received.slice(1)).toEqual(["\x03"]);
      host.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      host.dispatchEvent(
        new CompositionEvent("compositionend", { data: "я", bubbles: true }),
      );
      expect(received.at(-1)).toBe("я");
      surface.write("\r\nhttps://pult.invalid/test\r\n");
      const provider = new UrlRegexProvider(terminal);
      const links = await new Promise<ILink[] | undefined>((resolve) =>
        provider.provideLinks(1, resolve),
      );
      const click = new MouseEvent("click", { metaKey: true, button: 0 });
      links?.[0]?.activate(click);
      expect(onLink).toHaveBeenCalledExactlyOnceWith({
        source: "detected-url",
        uri: "https://pult.invalid/test",
      });
      expect(openWindow).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(input);
    } finally {
      controller.abort();
      expect(container.children).toHaveLength(0);
      const documentListeners = added.mock.calls.filter(([type]) =>
        ["mouseup", "mousedown", "mousemove"].includes(type),
      );
      expect(documentListeners.length).toBeGreaterThan(0);
      for (const [type, handler] of documentListeners) {
        expect(removed).toHaveBeenCalledWith(type, handler);
      }
      input.remove();
      container.remove();
    }
  });
});
