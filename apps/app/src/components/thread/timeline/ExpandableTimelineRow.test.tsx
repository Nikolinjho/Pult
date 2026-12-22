// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExpandableTimelineRow } from "./ExpandableTimelineRow";

const title = {
  phrase: { kind: "segments", segments: [] } as const,
  segments: [],
  decorations: [],
  tone: "default" as const,
  action: null,
  plain: "Commands",
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each(["Enter", " "])(
  "возвращает фокус на заголовок без прокрутки при раскрытии предпросмотра клавишей %j",
  (key) => {
    render(
      <ExpandableTimelineRow
        title={title}
        titleContent="Команда"
        collapsedPreview="Итог"
        renderBody={() => <button type="button">Переносить строки</button>}
      />,
    );
    const header = screen.getByRole("button", { name: "Команда" });
    const preview = screen.getByRole("button", { name: "Итог" });
    const focus = vi.spyOn(header, "focus");
    act(() => preview.focus());

    fireEvent.keyDown(preview, { key });

    expect(screen.queryByText("Итог")).toBeNull();
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(header);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  },
);

it("при автоматическом раскрытии не забирает фокус с другого элемента", () => {
  const row = (autoExpanded: boolean) => (
    <>
      <input />
      <ExpandableTimelineRow
        title={title}
        titleContent="Команда"
        autoExpanded={autoExpanded}
        collapsedPreview="Итог"
        renderBody={() => "Вывод команды"}
      />
    </>
  );
  const view = render(row(false));
  const input = screen.getByRole("textbox");
  input.focus();

  view.rerender(row(true));

  expect(screen.getByText("Вывод команды")).toBeTruthy();
  expect(document.activeElement).toBe(input);
});

it("settles a refreshed automatic group without retaining or animating its stale body", () => {
  vi.useFakeTimers();
  const row = (autoExpanded: boolean, text: string) => (
    <ExpandableTimelineRow
      autoExpanded={autoExpanded}
      title={title}
      titleContent="Commands"
      renderBody={() => <span>{text}</span>}
    />
  );
  const view = render(row(true, "Two running commands"));
  const body = screen.getByText("Two running commands");
  const region = body.closest<HTMLElement>("[aria-hidden]")!;

  view.rerender(row(false, "Three completed commands"));

  expect(body.isConnected).toBe(false);
  expect(screen.queryByText("Three completed commands")).toBeNull();
  expect(region.style.transitionDuration).toBe("0s");

  fireEvent.click(screen.getByRole("button", { name: "Commands" }));
  expect(screen.getByText("Three completed commands")).toBeTruthy();
  expect(region.style.transitionDuration).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Commands" }));
  expect(screen.getByText("Three completed commands")).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(200);
  });
  expect(screen.queryByText("Three completed commands")).toBeNull();
});
