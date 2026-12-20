// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { sdk } from "@/lib/sdk";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import {
  commandRow,
  conversationRow,
  delegationRow,
  turnRow,
} from "@/test/fixtures/thread-timeline-rows";
import { DelegationReplyRuler } from "./DelegationReplyRuler";
import { ThreadTimelineRows } from "./ThreadTimelineRows";

vi.mock("@/lib/sdk", () => ({
  sdk: { threads: { timelineTurnSummaryDetails: vi.fn() } },
}));

const load = vi.mocked(sdk.threads.timelineTurnSummaryDetails);
const replies = Array.from({ length: 11 }, (_, i) => ({
  id: `reply-${i}`,
  text: `Реплика ${i}`,
}));
const pointer = {
  pointerId: 7,
  isPrimary: true,
  clientX: 20,
  clientY: 60,
  button: 0,
};

function prepareDrag(handle: HTMLElement) {
  const track = handle.parentElement;
  if (!track) throw new Error("Нет шкалы");
  track.getBoundingClientRect = () => new DOMRect(0, 0, 56, 200);
  handle.setPointerCapture = vi.fn();
  handle.hasPointerCapture = vi.fn(() => true);
  handle.releasePointerCapture = vi.fn();
}

function ruler(items = replies, onSelect = vi.fn()) {
  return (
    <LanguageContext.Provider value="ru">
      <DelegationReplyRuler
        replies={items}
        selectedId="reply-2"
        onSelect={onSelect}
      />
    </LanguageContext.Provider>
  );
}

function startDrag() {
  const onSelect = vi.fn();
  const view = render(ruler(replies, onSelect));
  const handle = screen.getByRole("slider", {
    name: "Выбрать ответ субагента",
  });
  prepareDrag(handle);
  fireEvent.pointerDown(handle, pointer);
  return { handle, onSelect, view };
}

afterEach(() => {
  cleanup();
  load.mockReset();
  vi.restoreAllMocks();
});

describe("Лупа на полях вложенной ленты", () => {
  it("раздвигает засечки, расширяет метку и меняет точность в обе стороны", () => {
    const { handle, onSelect } = startDrag();
    expect(handle.classList.contains("w-14")).toBe(true);
    expect(handle.classList.contains("motion-reduce:transition-none")).toBe(
      true,
    );
    fireEvent.pointerMove(handle, { ...pointer, clientY: 65 });
    expect(handle.style.top).toBe("22.5%");
    expect(handle.getAttribute("aria-valuenow")).toBe("3");
    fireEvent.pointerMove(handle, { ...pointer, clientY: 100 });
    expect(screen.getByText("Реплика 4")).toBeTruthy();
    const tick = handle.parentElement?.querySelectorAll<HTMLElement>("span")[6];
    const before = tick?.style.top;
    fireEvent.pointerMove(handle, { ...pointer, clientX: 120, clientY: 100 });
    expect(tick?.style.top).not.toBe(before);
    expect(screen.getByText(/Ответ 5 из 11 · Точность ×4/)).toBeTruthy();
    fireEvent.pointerMove(handle, { ...pointer, clientX: 120, clientY: 180 });
    expect(screen.getByText("Реплика 5")).toBeTruthy();
    fireEvent.pointerMove(handle, { ...pointer, clientY: 140 });
    expect(screen.getByText("Реплика 3")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { ...pointer, clientY: 120 });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("reply-2");
    expect(handle.classList.contains("w-10")).toBe(true);
    expect(screen.queryByText(/Точность/)).toBeNull();
  });

  it.each(["Escape", "pointercancel", "lostpointercapture", "blur"])(
    "отменяет выбор при %s и игнорирует запоздалое отпускание",
    (reason) => {
      const { handle, onSelect } = startDrag();
      fireEvent.pointerMove(handle, { ...pointer, clientY: 160 });
      expect(handle.getAttribute("aria-valuenow")).toBe("8");
      if (reason === "Escape") fireEvent.keyDown(handle, { key: reason });
      else if (reason === "blur") fireEvent.blur(window);
      else
        fireEvent(
          handle,
          new PointerEvent(reason, { ...pointer, bubbles: true }),
        );
      fireEvent.pointerUp(handle, { ...pointer, clientY: 160 });
      expect(onSelect).not.toHaveBeenCalled();
      expect(handle.getAttribute("aria-valuenow")).toBe("3");
      expect(screen.queryByText(/Точность/)).toBeNull();
    },
  );

  it("сохраняет выбранный ответ при вставках с обеих сторон и смене текста", () => {
    const { handle, onSelect, view } = startDrag();
    fireEvent.pointerMove(handle, { ...pointer, clientY: 100 });
    const updated = [
      { id: "older", text: "Раньше" },
      ...replies.map((item) =>
        item.id === "reply-4" ? { ...item, text: "Проверка завершена" } : item,
      ),
      { id: "new", text: "Позже" },
    ];
    view.rerender(ruler(updated, onSelect));
    expect(screen.getByText("Проверка завершена")).toBeTruthy();
    expect(handle.getAttribute("aria-valuenow")).toBe("6");
    fireEvent.pointerUp(handle, { ...pointer, clientY: 100 });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("reply-4");
  });

  it("не подтверждает исчезнувшую реплику или жест другого указателя", () => {
    const { handle, onSelect, view } = startDrag();
    fireEvent.pointerUp(handle, { ...pointer, pointerId: 8, clientY: 120 });
    expect(screen.getByText("Реплика 2")).toBeTruthy();
    fireEvent.pointerMove(handle, { ...pointer, clientY: 100 });
    view.rerender(
      ruler(
        replies.filter((item) => item.id !== "reply-4"),
        onSelect,
      ),
    );
    fireEvent.pointerUp(handle, { ...pointer, clientY: 100 });
    expect(onSelect).not.toHaveBeenCalled();
    expect(handle.getAttribute("aria-valuenow")).toBe("3");
    expect(screen.queryByText(/Точность/)).toBeNull();
  });

  it("выбирает стрелками, учитывает границы, Esc и ввод через IME", () => {
    const onSelect = vi.fn();
    render(ruler(replies, onSelect));
    const handle = screen.getByRole("slider");
    const key = (key: string) => fireEvent.keyDown(handle, { key });
    key("End");
    key("ArrowDown");
    expect(handle.getAttribute("aria-valuenow")).toBe("11");
    key("Escape");
    expect(handle.getAttribute("aria-valuenow")).toBe("3");
    key("Home");
    key("ArrowLeft");
    key("ArrowRight");
    key("ArrowDown");
    key("ArrowUp");
    fireEvent.keyDown(handle, { key: "Enter", keyCode: 229 });
    expect(onSelect).not.toHaveBeenCalled();
    key("Enter");
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("reply-1");
  });

  it("не начинает жест при отказе захвата указателя", () => {
    const onSelect = vi.fn();
    render(ruler(replies, onSelect));
    const handle = screen.getByRole("slider");
    prepareDrag(handle);
    handle.setPointerCapture = () => {
      throw new DOMException("Нет указателя", "NotFoundError");
    };
    fireEvent.pointerDown(handle, pointer);
    fireEvent.pointerUp(handle, { ...pointer, clientY: 150 });
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByText(/Точность/)).toBeNull();
  });

  it("скрывает шкалу, если выбирать не из чего", () => {
    const view = render(ruler([]));
    expect(screen.queryByRole("slider")).toBeNull();
    view.rerender(ruler(replies.slice(0, 1)));
    expect(screen.queryByRole("slider")).toBeNull();
  });
});

function renderDelegation(row: ReturnType<typeof delegationRow>) {
  const { wrapper: Wrapper } = createQueryClientTestHarness();
  return render(
    <LanguageContext.Provider value="en">
      <MemoryRouter>
        <Wrapper>
          <ThreadTimelineRows
            initialExpanded={new Set([row.id])}
            threadId={row.threadId}
            timelineRows={[row]}
            threadRuntimeDisplayStatus="idle"
          />
        </Wrapper>
      </MemoryRouter>
    </LanguageContext.Provider>,
  );
}

describe("Переход к загруженному ответу субагента", () => {
  it("после отпускания открывает виртуализированную реплику только во вложенной ленте", async () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(
      6_000,
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const index = this.dataset.timelineRowId?.match(/^reply-(\d+)$/)?.[1];
        const scrollTop =
          this.closest("[data-detail-scroll-area]")?.scrollTop ?? 0;
        const y = index
          ? Number(index) * 100 - scrollTop
          : this.hasAttribute("data-timeline-items")
            ? -scrollTop
            : 0;
        return new DOMRect(0, y, 600, 100);
      },
    );
    const reveal = vi.spyOn(Element.prototype, "scrollIntoView");
    const rows = Array.from({ length: 51 }, (_, index) =>
      conversationRow({
        id: `reply-${index}`,
        text: `Ответ ${index}`,
        seq: index + 2,
      }),
    );
    const view = renderDelegation(
      delegationRow({ childRows: rows, output: "" }),
    );
    const handle = screen.getByRole("slider", {
      name: "Choose a subagent reply",
    });
    prepareDrag(handle);
    const scroll = view.container.querySelector<HTMLElement>(
      '[data-detail-scroll-area="delegation"]',
    );
    if (!scroll) throw new Error("Нет вложенной ленты");
    view.container.scrollTop = 73;
    const target = () =>
      scroll.querySelector('[data-timeline-row-id="reply-30"]');
    await waitFor(() => expect(target()).toBeNull());
    fireEvent.pointerDown(handle, pointer);
    fireEvent.pointerMove(handle, { ...pointer, clientY: 180 });
    expect(handle.getAttribute("aria-valuetext")).toContain("Reply 31 of 51");
    expect(target()).toBeNull();
    expect(scroll.scrollTop).toBe(0);
    fireEvent.pointerUp(handle, { ...pointer, clientY: 180 });
    expect(target()?.classList.contains("pult-search-flash")).toBe(true);
    expect(scroll.scrollTop).toBe(2_976);
    expect(target()?.getBoundingClientRect().top).toBe(24);
    fireEvent.keyDown(handle, { key: "Home" });
    fireEvent.keyDown(handle, { key: "Escape" });
    expect(scroll.scrollTop).toBe(2_976);
    expect(view.container.scrollTop).toBe(73);
    expect(reveal).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it("раскрывает выбранный шаг после подтверждения и пропускает соседнего субагента", async () => {
    const view = renderDelegation(
      delegationRow({
        output: "Итог",
        childRows: [
          turnRow({
            id: "step",
            children: [conversationRow({ id: "inside", text: "Внутри шага" })],
          }),
          delegationRow({
            id: "other",
            childRows: [
              conversationRow({ id: "nested", text: "Другая лента" }),
            ],
          }),
        ],
      }),
    );
    const handle = screen.getByRole("slider");
    expect(handle.getAttribute("aria-valuemax")).toBe("2");
    fireEvent.keyDown(handle, { key: "Home" });
    const target = () =>
      view.container.querySelector('[data-timeline-row-id="inside"]');
    expect(target()).toBeNull();
    fireEvent.keyDown(handle, { key: "Enter" });
    await waitFor(() =>
      expect(target()?.classList.contains("pult-search-flash")).toBe(true),
    );
    expect(screen.queryByText("Другая лента")).toBeNull();
    const toggle = view.container.querySelector(
      '[data-timeline-row-id="step"] button[aria-expanded="true"]',
    );
    if (!toggle) throw new Error("Нет кнопки открытого шага");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(handle.getAttribute("aria-valuetext")).toContain("Внутри шага");
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(load).not.toHaveBeenCalled();
  });

  it("учитывает только ответы и итог, сохраняет выбор при загрузке ранней страницы", async () => {
    const row = delegationRow({
      callId: "call-a",
      childRows: null,
      output: "Итог",
      turnId: "turn-a",
    });
    load
      .mockResolvedValueOnce({
        olderCursor: "earlier",
        rows: [
          {
            ...row,
            childRows: [
              commandRow({ id: "command", command: "pwd" }),
              conversationRow({ id: "question", text: "Вопрос", role: "user" }),
              conversationRow({ id: "first", text: "Начало" }),
              conversationRow({ id: "second", text: "Продолжение" }),
            ],
          },
        ],
      })
      .mockResolvedValueOnce({
        olderCursor: null,
        rows: [
          {
            ...row,
            childRows: [
              conversationRow({ id: "earlier", text: "Предыстория" }),
            ],
          },
        ],
      });
    const view = renderDelegation(row);
    const handle = await screen.findByRole("slider");
    expect(handle.getAttribute("aria-valuemax")).toBe("3");
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(handle.getAttribute("aria-valuetext")).toContain("Продолжение");
    expect(load).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Load earlier activity"));
    await waitFor(() => expect(handle.getAttribute("aria-valuemax")).toBe("4"));
    expect(handle.getAttribute("aria-valuetext")).toBe(
      "Reply 3 of 4 · Продолжение",
    );
    fireEvent.keyDown(handle, { key: "End" });
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(
      view.container.querySelector(
        "[data-scroll-landmark-id].pult-search-flash",
      )?.textContent,
    ).toContain("Итог");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("оставляет повторную загрузку доступной после ошибки и не показывает пустую шкалу", async () => {
    load.mockRejectedValueOnce(new Error("Нет связи"));
    renderDelegation(
      delegationRow({ childRows: null, output: "", turnId: "turn-a" }),
    );
    expect(
      await screen.findByText("Failed to load subagent activity."),
    ).toBeTruthy();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
