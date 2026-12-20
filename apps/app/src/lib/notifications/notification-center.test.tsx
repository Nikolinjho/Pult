// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppToasterView } from "@/components/AppToasterView";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { appToast } from "@/components/ui/app-toast";
import { LanguageContext } from "@/lib/i18n";
import {
  getNotificationCenterState,
  getNotifications,
  openNotificationCenter,
  recordNotification,
  resetNotificationStore,
  toggleNotificationRead,
} from "./notification-store";

vi.mock("@/components/commands/AppCommandProvider", () => ({
  useAppCommandHandler: vi.fn(),
}));

afterEach(() => {
  cleanup();
  resetNotificationStore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function addNotice(title: string, toastId: string | null = null) {
  return recordNotification({
    title,
    toastId,
    description: null,
    createdAt: Date.now(),
    tone: "message",
  });
}

it("фильтрует историю и очищает только прочитанные записи, в том числе скрытые", () => {
  const first = addNotice("First");
  const second = addNotice("Second", "result");
  openNotificationCenter(first);
  render(<NotificationCenter />);

  const clear = screen.getByRole<HTMLButtonElement>("button", {
    name: "Clear read",
  });
  expect(clear.disabled).toBe(true);
  fireEvent.click(screen.getByText("Second"));
  expect(clear.disabled).toBe(false);
  fireEvent.click(screen.getByRole("radio", { name: "Unread · 1" }));
  expect(screen.queryByText("Second")).toBeNull();
  expect(screen.getByText("First")).toBeDefined();
  act(() => {
    addNotice("Second", "result");
  });
  expect(screen.queryByText("Second")).toBeNull();
  act(() => {
    addNotice("Updated", "result");
  });
  expect(screen.getByText("Updated")).toBeDefined();
  expect(
    screen.getByRole("radio", { name: "Unread · 2", checked: true }),
  ).toBeDefined();
  expect(clear.disabled).toBe(true);
  fireEvent.click(screen.getByText("Updated"));
  fireEvent.click(clear);
  expect(getNotifications().map((item) => item.id)).toEqual([first]);
  expect(getNotificationCenterState().focusedId).toBe(first);
  expect(clear.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Mark read" }));
  expect(getNotificationCenterState().focusedId).toBeNull();
  expect(screen.getByText("No unread notifications.")).toBeDefined();
  expect(screen.getByRole("radio", { name: "Unread · 0" })).toBeDefined();
  fireEvent.click(screen.getByRole("radio", { name: "All · 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Mark unread" }));
  expect(getNotifications()[0]?.read).toBe(false);
  act(() => toggleNotificationRead(second));
  expect(clear.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
  expect(screen.getByText("No notifications yet.")).toBeDefined();
});

it("переносит фокус на следующую строку, а после последней на фильтр", () => {
  addNotice("First");
  addNotice("Second");
  openNotificationCenter();
  render(<NotificationCenter />);
  const filter = screen.getByRole("radio", { name: "Unread · 2" });
  fireEvent.click(filter);
  const [first, second] = screen.getAllByRole("button", { name: "Mark read" });
  act(() => first.focus());
  fireEvent.click(first);
  expect(document.activeElement).toBe(second);
  fireEvent.click(second);
  expect(document.activeElement).toBe(filter);
});

it("прерывает отклик при быстрых отметках и показывает обновление события на той же строке", () => {
  const id = addNotice("Draft", "export");
  openNotificationCenter();
  render(<NotificationCenter />);
  const row = screen.getByTestId("notification-row");
  const button = screen.getByRole("button", { name: "Mark read" });
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  Object.defineProperty(row, "animate", { value: animate });
  act(() => button.focus());

  for (const read of [true, false, true]) {
    fireEvent.click(button);
    expect(row.dataset.read).toBe(String(read));
    expect(document.activeElement).toBe(button);
    expect(getNotifications()).toMatchObject([{ id, read }]);
  }
  expect(animate).toHaveBeenCalledTimes(3);
  expect(cancel).toHaveBeenCalledTimes(2);
  act(() => {
    addNotice("Draft", "export");
  });
  expect(animate).toHaveBeenCalledTimes(3);
  expect(row.dataset.read).toBe("true");
  act(() => {
    addNotice("Ready", "export");
  });
  expect(screen.getByTestId("notification-row")).toBe(row);
  expect(row.textContent).toContain("Ready");
  expect(row.dataset.read).toBe("false");
  expect(animate).toHaveBeenCalledTimes(4);
  act(() => {
    recordNotification({ ...getNotifications()[0], tone: "success" });
  });
  expect(row.querySelector('[data-icon="CircleCheck"]')).not.toBeNull();
  expect(animate).toHaveBeenCalledTimes(5);
  expect(document.activeElement).toBe(button);
});

it("перемещает один индикатор между кнопками разной ширины и оставляет фокус на фильтре", () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.textContent?.startsWith("Непрочитанные") ? 144 : 62;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.textContent?.startsWith("Непрочитанные") ? 66 : 2;
    },
  );
  addNotice("Заметки");
  openNotificationCenter();
  render(
    <LanguageContext.Provider value="ru">
      <NotificationCenter />
    </LanguageContext.Provider>,
  );
  const group = screen.getByRole("radiogroup", { name: "Фильтр уведомлений" });
  const indicator = group.querySelector<HTMLElement>(
    ':scope > [aria-hidden="true"]',
  )!;
  const all = screen.getByRole("radio", { name: "Все · 1" });
  const unread = screen.getByRole("radio", { name: "Непрочитанные · 1" });
  for (const button of [all, unread, all, unread]) {
    act(() => button.focus());
    fireEvent.click(button);
    expect(indicator.isConnected).toBe(true);
    expect(indicator.style.width).toBe(`${button.offsetWidth}px`);
    expect(indicator.style.transform).toBe(
      `translateX(${button.offsetLeft}px)`,
    );
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-checked")).toBe("true");
  }
});

it("при смене фильтра сохраняет прокрутку обоих списков и сразу возвращает обновлённое событие", () => {
  const id = addNotice("Draft", "export");
  addNotice("Notes");
  toggleNotificationRead(id);
  openNotificationCenter();
  render(<NotificationCenter />);
  const list = screen.getByRole("list");
  const all = screen.getByRole("radio", { name: "All · 2" });
  const unread = screen.getByRole("radio", { name: "Unread · 1" });
  list.scrollTop = 90;
  act(() => unread.focus());
  fireEvent.click(unread);
  expect(screen.queryByText("Draft")).toBeNull();
  expect(list.scrollTop).toBe(90);
  list.scrollTop = 35;
  fireEvent.click(all);
  expect(list.scrollTop).toBe(90);
  fireEvent.click(unread);
  expect(list.scrollTop).toBe(35);
  expect(document.activeElement).toBe(unread);
  act(() => {
    addNotice("Ready", "export");
  });
  expect(screen.getAllByTestId("notification-row")).toHaveLength(2);
  expect(screen.getByText("Ready")).toBeDefined();
  expect(screen.queryByText("Draft")).toBeNull();
  expect(list.scrollTop).toBe(35);
  expect(document.activeElement).toBe(unread);
});

it("сразу удаляет строки, отменяет прошлый переход и сохраняет фокус после очистки", () => {
  const id = addNotice("Archive");
  addNotice("Notes");
  addNotice("Draft");
  toggleNotificationRead(id);
  openNotificationCenter();
  render(<NotificationCenter />);
  const list = screen.getByRole("list");
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  Object.defineProperty(list, "animate", { value: animate });
  vi.spyOn(list, "offsetHeight", "get").mockImplementation(
    () => list.childElementCount * 80,
  );
  const move = vi.fn(() => ({ cancel: vi.fn() }));
  vi.spyOn(list, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, 320, list.offsetHeight),
  );
  for (const row of screen.getAllByTestId("notification-row")) {
    vi.spyOn(row, "getBoundingClientRect").mockImplementation(
      () =>
        new DOMRect(0, Array.from(list.children).indexOf(row) * 80, 320, 80),
    );
    Object.defineProperty(row, "animate", { value: move });
  }
  const dismiss = screen.getAllByRole("button", {
    name: "Dismiss notification",
  })[0];
  const next = screen.getAllByRole("button", { name: "Mark read" })[1];
  act(() => dismiss.focus());
  fireEvent.click(dismiss);
  expect(screen.queryByText("Draft")).toBeNull();
  expect(document.activeElement).toBe(next);
  expect(animate).toHaveBeenCalledOnce();
  expect(move).toHaveBeenCalledTimes(2);
  expect(move).toHaveBeenCalledWith(
    [
      expect.objectContaining({ transform: "translate(0px, 80px)" }),
      expect.objectContaining({ transform: "none" }),
    ],
    expect.anything(),
  );
  const clear = screen.getByRole("button", { name: "Clear read" });
  act(() => clear.focus());
  fireEvent.click(clear);
  expect(getNotifications().map((item) => item.title)).toEqual(["Notes"]);
  expect(screen.queryByText("Archive")).toBeNull();
  expect(cancel).toHaveBeenCalledOnce();
  for (const animation of move.mock.results) {
    expect(animation.value.cancel).toHaveBeenCalledOnce();
  }
  expect(animate).toHaveBeenCalledTimes(2);
  const filter = screen.getByRole("radio", { name: "All · 1", checked: true });
  expect(document.activeElement).toBe(filter);
  const clearAll = screen.getByRole("button", { name: "Clear all" });
  act(() => clearAll.focus());
  fireEvent.click(clearAll);
  expect(screen.getByText("No notifications yet.")).toBeDefined();
  expect(document.activeElement).toBe(filter);
});

it("без движения меняет статус и фильтр, удаляет последнюю строку и сохраняет фокус", () => {
  const matchMedia = window.matchMedia;
  vi.stubGlobal("matchMedia", (query: string) => ({
    ...matchMedia(query),
    matches: query === "(prefers-reduced-motion: reduce)",
  }));
  addNotice("Заметки");
  openNotificationCenter();
  render(
    <LanguageContext.Provider value="ru">
      <NotificationCenter />
    </LanguageContext.Provider>,
  );
  const row = screen.getByTestId("notification-row");
  const list = screen.getByRole("list");
  const animate = vi.fn();
  vi.spyOn(list, "offsetHeight", "get").mockImplementation(() =>
    row.isConnected ? 80 : 64,
  );
  for (const node of [row, list]) {
    vi.spyOn(node, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 320, 80),
    );
    Object.defineProperty(node, "animate", { value: animate });
  }
  const button = screen.getByRole("button", { name: "Отметить прочитанным" });
  fireEvent.click(button);
  expect(row.dataset.read).toBe("true");
  fireEvent.click(button);
  const filter = screen.getByRole("radio", { name: "Непрочитанные · 1" });
  fireEvent.click(filter);
  act(() => button.focus());
  fireEvent.click(button);
  expect(screen.getByText("Непрочитанных уведомлений нет.")).toBeDefined();
  expect(document.activeElement).toBe(filter);
  expect(animate).not.toHaveBeenCalled();
});

it("не меняет статус при переходе по ссылке или копировании и сохраняет удаление по одной записи", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const click = vi.fn((event: React.MouseEvent) => event.preventDefault());
  recordNotification({
    title: "Report",
    toastId: null,
    description: (
      <a href="#report" onClick={click}>
        Open
      </a>
    ),
    createdAt: Date.now(),
    tone: "message",
  });
  openNotificationCenter();
  render(<NotificationCenter />);
  fireEvent.click(screen.getByRole("link"));
  expect(click).toHaveBeenCalledOnce();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Copy notification" }));
  });
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Report"));
  expect(writeText).not.toHaveBeenCalledWith(
    expect.stringContaining("Mark as read"),
  );
  expect(getNotifications()[0]?.read).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
  expect(getNotifications()).toHaveLength(0);
});

it("показывает прочитанную запись из уведомления независимо от фильтра и сбрасывает фокус после очистки", async () => {
  const id = addNotice("Отчёт");
  toggleNotificationRead(id);
  openNotificationCenter();
  render(
    <LanguageContext.Provider value="ru">
      <CompactViewportOverrideProvider isCompactViewport>
        <NotificationCenter />
      </CompactViewportOverrideProvider>
    </LanguageContext.Provider>,
  );

  fireEvent.click(
    await screen.findByRole("radio", { name: "Непрочитанные · 0" }),
  );
  expect(screen.getByText("Непрочитанных уведомлений нет.")).toBeDefined();
  act(() => openNotificationCenter(id));
  expect(
    screen.getByRole("radio", { name: "Все · 1", checked: true }),
  ).toBeDefined();
  expect(screen.getByText("Прочитано")).toBeDefined();
  expect(screen.getByText("только что")).toBeDefined();
  expect(screen.getByTestId("notification-row").dataset.focused).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Очистить прочитанные" }));
  expect(screen.getByText("Уведомлений пока нет.")).toBeDefined();
  expect(getNotificationCenterState().focusedId).toBeNull();
});

it("keeps notification details open when dismissing the toast restores composer focus", async () => {
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
  render(
    <>
      <textarea aria-label="Composer" />
      <AppToasterView />
      <NotificationCenter />
    </>,
  );
  const composer = screen.getByRole("textbox", { name: "Composer" });
  act(() => {
    composer.focus();
    appToast.error(
      "Cannot submit the thread because the workspace is occupied",
    );
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(50);
  });
  const showMore = screen.getByRole("button", { name: "Show more" });
  act(() => {
    showMore.focus();
  });
  fireEvent.click(showMore);
  expect(getNotificationCenterState().open).toBe(true);
  expect(getNotificationCenterState().focusedId).toBe(
    getNotifications()[0]?.id,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  expect(document.querySelector("[data-sonner-toast]")).toBeNull();
  expect(document.activeElement).toBe(composer);
  expect(getNotificationCenterState().open).toBe(true);
  expect(screen.getByTestId("notification-center").textContent).toContain(
    "Cannot submit the thread",
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  fireEvent.keyDown(document, { key: "Escape" });
  expect(getNotificationCenterState().open).toBe(false);
});

it.each([false, true])(
  "requires manual close or Escape (compact: %s)",
  async (compact) => {
    vi.useFakeTimers();
    render(
      <CompactViewportOverrideProvider isCompactViewport={compact}>
        <button type="button">Outside</button>
        <NotificationCenter />
      </CompactViewportOverrideProvider>,
    );
    act(() => {
      openNotificationCenter();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    const outside = screen.getByRole("button", { name: "Outside" });
    const close = screen.getByRole("button", { name: "Hide notifications" });
    act(() => {
      close.focus();
    });
    act(() => {
      outside.focus();
    });
    expect(getNotificationCenterState().open).toBe(true);
    fireEvent(
      outside,
      new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
    );
    fireEvent.click(outside);
    if (compact) {
      const backdrop = document.querySelector(
        "[data-persistent-drawer-backdrop]",
      );
      if (!backdrop) throw new Error("Missing drawer backdrop");
      fireEvent.click(backdrop);
    }
    expect(getNotificationCenterState().open).toBe(true);
    fireEvent.click(close);
    expect(getNotificationCenterState().open).toBe(false);
    act(() => {
      openNotificationCenter();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(getNotificationCenterState().open).toBe(false);
  },
);
