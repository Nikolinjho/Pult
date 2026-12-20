// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThreadQueuedMessage } from "@pult/domain";
import { createDeferredPromise } from "@pult/test-helpers";
import { makeThreadQueuedMessage } from "@pult/test-helpers/domain-fixtures";
import { LanguageContext } from "@/lib/i18n";
import { QueuedMessageSendTimeDialog } from "./QueuedMessageSendTimeDialog";

vi.mock("@/components/ui/app-toast", () => ({
  appToast: { success: vi.fn() },
}));

const at = (hours: number, minutes = 0) =>
  new Date(2030, 3, 10, hours, minutes).getTime();

function message(id: string, sendAt: number, groupWithNext = false) {
  return makeThreadQueuedMessage({
    id,
    content: [{ type: "text", text: id, mentions: [] }],
    groupWithNext,
    state: "scheduled",
    sendAt,
    waitingOn: { kind: "time" },
    updatedAt: 42,
  });
}

const first = message("Собери отчёт", at(10), true);
const second = message("Проверь цифры", at(10, 30));

function open(
  queue: ThreadQueuedMessage[] = [first, second],
  language: "en" | "ru" = "ru",
) {
  const onChangeSendTime = vi.fn(async () => {});
  const onOpenChange = vi.fn();
  const dialog = (messages: ThreadQueuedMessage[]) => (
    <LanguageContext.Provider value={language}>
      <QueuedMessageSendTimeDialog
        queuedMessages={messages}
        queuedMessage={messages.find((row) => row.id === second.id) ?? null}
        onOpenChange={onOpenChange}
        onChangeSendTime={onChangeSendTime}
      />
    </LanguageContext.Provider>
  );
  const view = render(dialog(queue));
  return {
    onChangeSendTime,
    onOpenChange,
    update: (messages: ThreadQueuedMessage[]) =>
      view.rerender(dialog(messages)),
  };
}

const pointer = { pointerId: 7, isPrimary: true, clientX: 185, button: 0 };

function startDrag() {
  const handle = screen.getByRole("slider", { name: /Проверь цифры/ });
  const track = handle.parentElement;
  if (!track) throw new Error("У метки нет дорожки");
  vi.spyOn(track, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 240, 40),
  );
  handle.setPointerCapture = vi.fn();
  fireEvent.pointerDown(handle, pointer);
  return handle;
}

function waitBar(label: string) {
  const row = screen.getByText(label).closest("li");
  const bar = row?.querySelector<HTMLElement>('[aria-hidden="true"] span');
  if (!bar) throw new Error("У сообщения нет полосы ожидания");
  return bar.style;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(8));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Общее время отправки сообщений в очереди", () => {
  it("переносит ожидание между сообщениями, сохраняя центр ручки при захвате и отпускании", async () => {
    const { onChangeSendTime, onOpenChange } = open();
    const handle = startDrag();
    expect(handle.classList.contains("w-20")).toBe(true);
    expect(handle.classList.contains("motion-safe:transition-[width]")).toBe(
      true,
    );
    expect(handle.style.left).toBe("75%");
    expect(waitBar(first.id).width).toBe("25%");
    expect(screen.getByText(/Вместе не раньше .*10:30/)).toBeTruthy();

    fireEvent.pointerMove(handle, { ...pointer, clientX: 125 });
    expect(screen.queryByText(/^Ожидание/)).toBeNull();
    expect(handle.style.left).toBe("50%");
    fireEvent.pointerMove(handle, { ...pointer, clientX: 65 });
    expect(screen.getByDisplayValue("09:30")).toBeTruthy();
    expect(screen.getByText(/Вместе не раньше .*10:00/)).toBeTruthy();
    expect(waitBar(first.id).width).toBe("0%");
    expect(waitBar(second.id).width).toBe("25%");
    fireEvent.pointerMove(handle, { ...pointer, clientX: 35 });
    expect(waitBar(second.id).width).toBe("37.5%");
    expect(screen.getByText("Ожидание 45 мин")).toBeTruthy();

    fireEvent.pointerUp(handle, { ...pointer, clientX: 155 });
    expect(handle.style.left).toBe("62.5%");
    expect(handle.classList.contains("w-14")).toBe(true);
    expect(waitBar(first.id).width).toBe("12.5%");
    expect(screen.getByText(/Вместе не раньше .*10:15/)).toBeTruthy();
    expect(onChangeSendTime).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(onChangeSendTime).toHaveBeenCalledExactlyOnceWith({
      expectedUpdatedAt: 42,
      queuedMessageId: second.id,
      sendAt: at(10, 15),
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("сохраняет секунды исходного времени группы до изменения и не записывает прежнее значение", () => {
    const { onChangeSendTime } = open([
      first,
      { ...second, sendAt: at(10, 30) + 35_000 },
    ]);
    const handle = screen.getByRole("slider");
    const save = screen.getByRole("button", { name: "Сохранить" });
    expect(screen.getByText(/Вместе не раньше .*10:30:35/)).toBeTruthy();
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(save.hasAttribute("disabled")).toBe(false);
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(screen.getByText(/Вместе не раньше .*10:30:35/)).toBeTruthy();
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.click(save);
    expect(onChangeSendTime).not.toHaveBeenCalled();
  });

  it.each(["pointercancel", "lostpointercapture", "Escape", "blur"])(
    "отменяет захват по событию %s и игнорирует запоздалое отпускание",
    (reason) => {
      const { onChangeSendTime, onOpenChange } = open();
      const handle = startDrag();
      fireEvent.pointerMove(handle, { ...pointer, clientX: 85 });
      expect(handle.textContent).toBe("09:40");
      if (reason === "Escape") fireEvent.keyDown(handle, { key: reason });
      else if (reason === "blur") fireEvent.blur(window);
      else
        fireEvent(
          handle,
          new PointerEvent(reason, { ...pointer, bubbles: true }),
        );
      fireEvent.pointerUp(handle, { ...pointer, clientX: 65 });
      expect(handle.textContent).toBe("10:30");
      expect(handle.classList.contains("w-14")).toBe(true);
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(onChangeSendTime).not.toHaveBeenCalled();
    },
  );

  it("меняет время стрелками с шагом в пять минут и оставляет подтверждение кнопке", () => {
    const { onChangeSendTime, onOpenChange } = open(undefined, "en");
    const handle = screen.getByRole("slider", {
      name: "Send time for Проверь цифры",
    });
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(screen.getByDisplayValue("10:25")).toBeTruthy();
    expect(screen.getByText("Wait 25m")).toBeTruthy();
    fireEvent.keyDown(handle, { key: "Escape" });
    expect(screen.getByDisplayValue("10:30")).toBeTruthy();
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(screen.getByText(/Together no earlier than .*10:35/)).toBeTruthy();
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Save" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    expect(onChangeSendTime).not.toHaveBeenCalled();
  });

  it("учитывает всю цепочку и обновляет её при смене границы, не смешивая соседние группы", () => {
    const before = message("До группы", at(18));
    const after = message("После группы", at(20));
    const plain = makeThreadQueuedMessage({
      id: "Без таймера",
      groupWithNext: true,
    });
    const tail = message("Сверь итог", at(11, 45));
    const linked = { ...second, groupWithNext: true };
    const { update } = open([before, first, linked, plain, tail, after]);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByText("Без времени отправки")).toBeTruthy();
    expect(screen.getByText(/Вместе не раньше .*11:45/)).toBeTruthy();
    expect(screen.getByText("Ожидание 1 ч 15 мин")).toBeTruthy();
    expect(screen.queryByText(after.id)).toBeNull();
    expect(screen.queryByText(before.id)).toBeNull();
    update([first, linked, { ...tail, model: "other" }]);
    expect(screen.getByText(/Вместе не раньше .*10:30/)).toBeTruthy();
    expect(screen.queryByText(tail.id)).toBeNull();
    update([before, second, after]);
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByLabelText("Время")).toBeTruthy();
  });

  it("пересчитывает шкалу после ручного ввода на другую дату и проверяет время ещё раз при сохранении", () => {
    const { onChangeSendTime } = open();
    const date = screen.getByLabelText("Дата");
    const time = screen.getByLabelText("Время");
    fireEvent.change(date, { target: { value: "2030-04-11" } });
    fireEvent.change(time, { target: { value: "00:15" } });
    expect(screen.getByRole("slider").getAttribute("aria-valuenow")).toBe(
      String(at(24, 15)),
    );
    expect(screen.getByText("Ожидание 14 ч 15 мин")).toBeTruthy();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(screen.getByText(/^Местное время/).textContent).toContain(zone);
    fireEvent.change(date, { target: { value: "2030-04-10" } });
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(
      "Выбери время в будущем.",
    );
    const save = screen.getByRole("button", { name: "Сохранить" });
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.change(time, { target: { value: "08:01" } });
    vi.setSystemTime(at(8, 2));
    fireEvent.click(save);
    expect(onChangeSendTime).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      "Выбери время в будущем.",
    );
  });

  it("при конфликте сохраняет выбор в форме и не подменяет исходную версию сообщения", async () => {
    const { update, onChangeSendTime, onOpenChange } = open();
    const handle = screen.getByRole("slider");
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    update([first, { ...second, updatedAt: 55 }]);
    const request = createDeferredPromise<void>();
    onChangeSendTime.mockReturnValueOnce(request.promise);
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(handle.hasAttribute("disabled")).toBe(true);
    expect(onChangeSendTime).toHaveBeenCalledWith(
      expect.objectContaining({ expectedUpdatedAt: 42 }),
    );
    await act(async () =>
      request.reject(new Error("Queued message changed since editing began")),
    );
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("alert").textContent).toMatch(
      /Сообщение изменилось/,
    );
    expect(dialog.getByDisplayValue("10:25")).toBeTruthy();
    expect(handle.hasAttribute("disabled")).toBe(false);
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
