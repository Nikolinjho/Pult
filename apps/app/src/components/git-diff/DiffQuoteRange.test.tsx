// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGitDiffFiles } from "@pult/shared-ui/git-diff/parsing";
import { LanguageContext } from "@/lib/i18n";
import { DiffQuoteRange, type DiffQuoteRow } from "./DiffQuoteRange";
import { PierreDiffQuote } from "./PierreDiffQuote";

const rows: DiffQuoteRow[] = [
  { number: 44, top: 0, height: 20, line: { prefix: " ", text: "alpha" } },
  { number: 45, top: 20, height: 40, line: { prefix: "+", text: "beta" } },
  { number: 46, top: 60, height: 20, line: { prefix: "+", text: "gamma" } },
];

function renderRange(language: "en" | "ru" = "en") {
  const change = vi.fn();
  const view = (disabled: boolean) => (
    <LanguageContext.Provider value={language}>
      <DiffQuoteRange
        rows={rows}
        side="new"
        startLine={46}
        disabled={disabled}
        onChange={change}
      />
    </LanguageContext.Provider>
  );
  const { container, rerender } = render(view(false));
  const handle = screen.getByRole("slider", {
    name: language === "ru" ? "Начало цитаты" : "Quote start",
  });
  handle.setPointerCapture = vi.fn();
  return {
    handle,
    change,
    disable: () => rerender(view(true)),
    bracket: () => container.querySelector("svg path")?.getAttribute("d"),
    highlighted: () =>
      Array.from(
        container.querySelectorAll<HTMLElement>("[data-quoted-line]"),
        (node) => Number(node.dataset.quotedLine),
      ),
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("граница цитаты ревью", () => {
  it("растягивает и сокращает цитату с учётом переносов, сохраняет только при отпускании", () => {
    const { handle, change, highlighted, bracket } = renderRange("ru");
    expect(highlighted()).toEqual([46]);
    fireEvent.pointerDown(handle, { pointerId: 3, button: 0, clientY: 70 });
    fireEvent.pointerMove(handle, { pointerId: 3, clientY: 10 });
    expect(highlighted()).toEqual([44, 45, 46]);
    const label = screen.getByText("44–46").closest("[data-quote-label]");
    expect(label?.textContent).toBe("Строки 44–46 · 3");
    expect(label?.classList.contains("right-1")).toBe(true);
    expect(handle.contains(label)).toBe(false);
    expect(screen.getByText("· 3").classList.contains("shrink-0")).toBe(true);
    fireEvent.pointerMove(handle, { pointerId: 3, clientY: 35 });
    expect(highlighted()).toEqual([45, 46]);
    const start = bracket();
    fireEvent.pointerMove(handle, { pointerId: 3, clientY: 45 });
    expect(bracket()).not.toBe(start);
    expect(label?.textContent).toBe("Строки 45–46 · 2");
    fireEvent.pointerUp(handle, { pointerId: 5, clientY: 10 });
    expect(change).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { pointerId: 3, clientY: 45 });
    expect(change).toHaveBeenCalledExactlyOnceWith({
      side: "new",
      startLine: 45,
      endLine: 46,
      lines: [rows[1]!.line, rows[2]!.line],
    });
  });

  it.each([
    "pointercancel",
    "lostpointercapture",
    "Escape",
    "blur",
    "disabled",
  ])("возвращает исходный диапазон без записи при %s", (reason) => {
    const { handle, change, highlighted, disable } = renderRange();
    fireEvent.pointerDown(handle, { pointerId: 4, button: 0, clientY: 70 });
    fireEvent.pointerMove(handle, { pointerId: 4, clientY: -10 });
    expect(highlighted()).toEqual([44, 45, 46]);
    if (reason === "Escape") fireEvent.keyDown(handle, { key: "Escape" });
    else if (reason === "blur") fireEvent.blur(window);
    else if (reason === "disabled") disable();
    else
      fireEvent(
        handle,
        new PointerEvent(reason, { bubbles: true, pointerId: 4 }),
      );
    fireEvent.pointerUp(handle, { pointerId: 4, clientY: 40 });
    expect(highlighted()).toEqual([46]);
    expect(change).not.toHaveBeenCalled();
  });

  it("показывает статичную скобку между строками при уменьшенном движении", () => {
    const original = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...original(query),
      matches: query === "(prefers-reduced-motion: reduce)",
    }));
    const { handle, bracket, highlighted } = renderRange();
    fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientY: 70 });
    fireEvent.pointerMove(handle, { pointerId: 2, clientY: 35 });
    const path = bracket();
    fireEvent.pointerMove(handle, { pointerId: 2, clientY: 45 });
    expect(bracket()).toBe(path);
    expect(highlighted()).toEqual([45, 46]);
  });

  it("ограничивает стрелки видимыми строками, отменяет по Escape и подтверждает по Enter", () => {
    const { handle, change, highlighted } = renderRange();
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(highlighted()).toEqual([46]);
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(handle.getAttribute("aria-valuetext")).toBe("Lines 45–46 · 2");
    fireEvent.keyDown(handle, { key: "Escape" });
    expect(highlighted()).toEqual([46]);
    fireEvent.keyDown(handle, { key: "Home" });
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(highlighted()).toEqual([44, 45, 46]);
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    fireEvent.keyDown(handle, { key: "Enter", isComposing: true });
    expect(change).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(change).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ startLine: 45, endLine: 46 }),
    );
  });
});

describe("цитата в сравнении файлов", () => {
  const file = parseGitDiffFiles(
    [
      "diff --git a/sample.ts b/sample.ts",
      "--- a/sample.ts",
      "+++ b/sample.ts",
      "@@ -41,3 +44,3 @@",
      " context  ",
      "-obsolete",
      "+current",
      " footer",
      "",
    ].join("\n"),
  )[0]!;

  function renderQuote(side: "old" | "new", markup: string) {
    const onChange = vi.fn();
    const line = side === "old" ? 43 : 46;
    render(
      <div>
        {createElement("diffs-container", {
          ref: (host: HTMLElement | null) => {
            if (!host) return;
            const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
            root.innerHTML = markup;
            root.querySelectorAll("[data-line]").forEach((row, i) => {
              row.getBoundingClientRect = () =>
                new DOMRect(30, i * 20, 200, 20);
            });
          },
        })}
        <PierreDiffQuote
          file={file}
          anchor={{
            id: "note",
            side,
            line,
            experimental_quote: {
              startLine: line,
              disabled: false,
              onChange,
            },
          }}
        />
      </div>,
    );
    return onChange;
  }

  it("в общем режиме берёт старые номера контекста и текст из патча без добавленных строк", () => {
    const change = renderQuote(
      "old",
      `
      <code data-unified>
        <div data-line="44" data-alt-line="41" data-line-type="context"></div>
        <div data-line="42" data-line-type="change-deletion"></div>
        <div data-line="45" data-line-type="change-addition"></div>
        <div data-line="46" data-alt-line="43" data-line-type="context"></div>
      </code>
    `,
    );
    const handle = screen.getByRole("slider");
    fireEvent.keyDown(handle, { key: "Home" });
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(change).toHaveBeenCalledExactlyOnceWith({
      side: "old",
      startLine: 41,
      endLine: 43,
      lines: [
        { prefix: " ", text: "context  " },
        { prefix: "-", text: "obsolete" },
        { prefix: " ", text: "footer" },
      ],
    });
  });

  it("в двух колонках включает только актуальные строки выбранной стороны", () => {
    const change = renderQuote(
      "new",
      `
      <code data-deletions><div data-line="45" data-line-type="change-deletion"></div></code>
      <code data-additions>
        <div data-line="44" data-line-type="context"></div>
        <div data-line="45" data-line-type="change-addition"></div>
        <div data-line="46" data-line-type="context"></div>
      </code>
    `,
    );
    const handle = screen.getByRole("slider");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(change).toHaveBeenCalledExactlyOnceWith({
      side: "new",
      startLine: 45,
      endLine: 46,
      lines: [
        { prefix: "+", text: "current" },
        { prefix: " ", text: "footer" },
      ],
    });
  });

  it("не захватывает пропущенные строки", () => {
    const change = renderQuote(
      "new",
      `
      <code data-additions>
        <div data-line="44" data-line-type="context"></div>
        <div data-line="46" data-line-type="context"></div>
      </code>
    `,
    );
    const handle = screen.getByRole("slider");
    expect(handle.getAttribute("aria-valuemin")).toBe("46");
    fireEvent.keyDown(handle, { key: "Home" });
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(change).not.toHaveBeenCalled();
  });
});
