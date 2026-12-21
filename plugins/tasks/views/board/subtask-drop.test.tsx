// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import { REDUCED_MOTION_QUERY } from "@/components/ui/hooks/use-media-query";
import { makeTask, rpcInput } from "../../test-fixtures.js";
import type { Task } from "../../shared/contract.js";
import { projectTasksTag } from "../../shared/tags.js";
import { BoardView } from "./index.js";

const app = await loadPluginApp(() => import("../../app"));
const parent = makeTask({ title: "Оплата" });
const source = makeTask({
  id: "01HZZZZZZZZZZZZZZZZZZZZZT2",
  number: 2,
  key: "TSK-2",
  title: "Проверить чек",
  status: "in_progress",
});
const sibling = makeTask({
  id: "01HZZZZZZZZZZZZZZZZZZZZZT3",
  number: 3,
  key: "TSK-3",
  title: "Добавить форму",
  status: "done",
  parentTaskId: parent.id,
});
const start = { pointerId: 7, clientX: 310, clientY: 100, button: 0 };
const over = { ...start, clientX: 60 };
const near = { ...over, clientX: 148 };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderBoard({
  tasks = [sibling, source, parent],
  language = "ru",
  update,
}: {
  tasks?: Task[];
  language?: "en" | "ru";
  update?: () => unknown;
} = {}) {
  const slot = renderSlot(
    {
      ...app.navPanels[0]!,
      component: () => <BoardView projectId={source.projectId} />,
    },
    { subPath: "" },
    {
      uiPreferences: { "appearance.language": language },
      rpc: {
        listProjects: () => ({ projects: [] }),
        listLabels: () => ({ labels: [] }),
        listAllTasks: () => ({ tasks: [...tasks] }),
        listTaskCardMeta: () => ({ cards: [] }),
        updateTask: (raw) => {
          if (update) return update();
          const input = rpcInput(raw);
          const index = tasks.findIndex((task) => task.id === input.taskId);
          const moved = {
            ...tasks[index]!,
            parentTaskId: String(input.parentTaskId),
          };
          tasks[index] = moved;
          return { ok: true, task: moved };
        },
        boardMove: () => ({
          ok: true,
          task: { ...source, status: parent.status },
        }),
      },
    },
  );
  const handle = await slot.findByRole("button", {
    name: /(?:Сделать подзадачей|Make a subtask).*TSK-2/,
  });
  const card = (task: Task) =>
    slot.container.querySelector<HTMLElement>(`[data-task-key="${task.key}"]`)!;
  const target = card(parent);
  const column = target.parentElement!;
  const board = column.parentElement!.parentElement!;
  vi.spyOn(board, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 800, 600),
  );
  vi.spyOn(column, "getBoundingClientRect").mockReturnValue(
    new DOMRect(30, 50, 230, 420),
  );
  vi.spyOn(target, "getBoundingClientRect").mockReturnValue(
    new DOMRect(34, 76, 222, 90),
  );
  vi.spyOn(card(source), "getBoundingClientRect").mockReturnValue(
    new DOMRect(284, 76, 222, 90),
  );
  const anchor = target.querySelector("[data-subtask-anchor]")!;
  vi.spyOn(anchor, "getBoundingClientRect").mockReturnValue(
    new DOMRect(46, 86, 28, 28),
  );
  const preview = () =>
    slot.container.querySelector<HTMLElement>("[data-subtask-preview]");
  const ghost = () =>
    slot.container.querySelector<HTMLElement>(
      '[aria-hidden="true"] > [data-task-key]',
    )?.parentElement;
  const writes = () =>
    slot.inspection.rpcCalls.filter(
      ({ method }) => method === "updateTask" || method === "boardMove",
    );
  return { slot, handle, target, card, preview, ghost, writes };
}

describe("Открытие карточки с доски", () => {
  it("отсекает клик после перетаскивания и сохраняет клавиатурное открытие", async () => {
    const { slot, card, ghost } = await renderBoard();
    const open = within(card(source)).getByRole("button", {
      name: /^Открыть TSK-2/,
    });
    fireEvent.pointerDown(open, start);
    fireEvent.pointerMove(window, over);
    expect(ghost()?.querySelector("button")).toBeNull();
    fireEvent.keyDown(open, { key: "Enter" });
    fireEvent.pointerCancel(window, over);
    fireEvent.click(open, { detail: 1 });
    expect(slot.inspection.navigateCalls).toEqual([]);
    fireEvent.keyDown(open, { key: "Enter" });
    expect(slot.inspection.navigateCalls).toHaveLength(1);
  });

  it.each([
    ["ru", "Открыть", "К выполнению"],
    ["en", "Open", "Todo"],
  ] as const)(
    "открывает задачу по Enter и по клику в интерфейсе %s",
    async (language, action, status) => {
      const { slot, target, card, writes } = await renderBoard({ language });
      expect(slot.getByText(status)).toBeDefined();
      const open = within(target).getByRole("button", {
        name: `${action} ${parent.key}: ${parent.title}`,
      });
      expect(open.tabIndex).toBe(0);
      act(() => open.focus());
      fireEvent.keyDown(open, { key: "Enter", keyCode: 229 });
      fireEvent.keyDown(open, { key: "Enter", repeat: true });
      expect(slot.inspection.navigateCalls).toEqual([]);
      fireEvent.keyDown(open, { key: "Enter" });
      fireEvent.click(
        within(card(source)).getByRole("button", {
          name: `${action} ${source.key}: ${source.title}`,
        }),
      );
      expect(slot.inspection.navigateCalls).toEqual(
        [parent, source].map((task) => ({
          method: "toPluginPanel",
          path: "tasks",
          options: { subPath: `task/${task.key}` },
        })),
      );
      expect(writes()).toEqual([]);
    },
  );
});

describe("Перенос карточки в подзадачи", () => {
  it("уменьшает карточку у ветки, показывает будущий прогресс и возвращает исходный вид при отдалении", async () => {
    const { handle, target, preview, ghost, writes } = await renderBoard();
    expect(
      within(target).queryByRole("button", { name: /Сделать подзадачей/ }),
    ).toBeNull();
    fireEvent.pointerDown(handle, start);
    fireEvent.pointerMove(window, near);
    const partial = ghost()?.style.transform;
    expect(preview()?.dataset.subtaskPreview).toBe("near");
    expect(within(target).getByText("1/1")).toBeDefined();
    fireEvent.pointerMove(window, over);
    expect(ghost()?.style.transform).toContain("scale(0.54)");
    expect(partial).not.toBe(ghost()?.style.transform);
    expect(preview()?.dataset.subtaskPreview).toBe("ready");
    expect(within(target).getByText("1/2")).toBeDefined();
    expect(within(target).getByText("В работе")).toBeDefined();
    expect(
      within(target)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([sibling.title, source.title + "В работе"]);
    expect(writes()).toEqual([]);
    fireEvent.pointerMove(window, near);
    expect(ghost()?.style.transform).toBe(partial);
    expect(within(target).getByText("1/1")).toBeDefined();
    fireEvent.pointerMove(window, start);
    expect(preview()).toBeNull();
    expect(ghost()?.style.transform).toContain("scale(1)");
    fireEvent.pointerUp(window, start);
    expect(ghost()).toBeUndefined();
    expect(writes()).toEqual([]);
  });

  it("определяет допустимую цель по последней точке при отпускании", async () => {
    const { handle, preview, writes } = await renderBoard();
    fireEvent.pointerDown(handle, start);
    fireEvent.pointerMove(window, near);
    expect(preview()?.dataset.subtaskPreview).toBe("near");
    fireEvent.pointerUp(window, over);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      method: "updateTask",
      input: { taskId: source.id, parentTaskId: parent.id },
    });
  });

  it("при отпускании меняет только родителя и получает новый счётчик с доски", async () => {
    const { handle, card, target, writes, slot } = await renderBoard();
    fireEvent.pointerDown(handle, start);
    fireEvent.pointerMove(window, over);
    fireEvent.pointerUp(window, over);
    await waitFor(() => expect(card(source)).toBeNull());
    expect(writes()).toEqual([
      {
        method: "updateTask",
        input: { taskId: source.id, parentTaskId: parent.id },
      },
    ]);
    expect(within(target).getByText("1/2")).toBeDefined();
    expect(slot.inspection.navigateCalls).toEqual([]);
  });

  it("учитывает завершённую задачу, даёт отменить выбор и перенести её с клавиатуры", async () => {
    const { handle, target, preview, writes, card, slot } = await renderBoard({
      tasks: [{ ...source, status: "done" }, parent],
      language: "en",
    });
    expect(handle.getAttribute("aria-label")).toContain("Make a subtask");
    act(() => handle.focus());
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(within(target).getByText("Done")).toBeDefined();
    expect(within(target).getByText("1/1")).toBeDefined();
    fireEvent.keyDown(handle, { key: "Escape" });
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(handle);
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    fireEvent.keyDown(handle, { key: "Enter", keyCode: 229 });
    expect(writes()).toEqual([]);
    fireEvent.keyDown(handle, { key: "Enter" });
    await waitFor(() => expect(card(source)).toBeNull());
    expect(document.activeElement).toBe(
      within(target).getByRole("button", { name: /^Open TSK-1/ }),
    );
    expect(slot.inspection.navigateCalls).toEqual([]);
    expect(writes()).toHaveLength(1);
  });

  it("в режиме уменьшенного движения открывает список сразу при выборе цели", async () => {
    const match = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...match(query),
      matches: query === REDUCED_MOTION_QUERY,
    }));
    const { handle, preview, ghost } = await renderBoard();
    fireEvent.pointerDown(handle, start);
    fireEvent.pointerMove(window, near);
    expect(preview()).toBeNull();
    const transform = ghost()?.style.transform;
    fireEvent.pointerMove(window, over);
    expect(preview()?.dataset.subtaskPreview).toBe("ready");
    expect(ghost()?.style.transform).toBe(transform);
    fireEvent.pointerCancel(window, over);
  });

  it("игнорирует чужой указатель, отпускание вне ветки, Escape, потерю фокуса и отмену жеста", async () => {
    const { handle, preview, writes, slot } = await renderBoard();
    fireEvent.click(handle);
    expect(slot.inspection.navigateCalls).toEqual([]);
    for (const cancel of [
      () => fireEvent.pointerUp(window, near),
      () => fireEvent.keyDown(window, { key: "Escape" }),
      () => fireEvent.blur(window),
      () => fireEvent.pointerCancel(window, over),
    ]) {
      fireEvent.pointerDown(handle, start);
      fireEvent.pointerMove(window, over);
      fireEvent.pointerUp(window, { ...over, pointerId: 9 });
      expect(preview()?.dataset.subtaskPreview).toBe("ready");
      cancel();
      expect(preview()).toBeNull();
      fireEvent.pointerUp(window, over);
    }
    expect(writes()).toEqual([]);
  });

  it("не выбирает задачу другого проекта, себя и уже вложенную задачу", async () => {
    const { handle, card, preview, writes } = await renderBoard({
      tasks: [
        source,
        { ...parent, projectId: "01HZZZZZZZZZZZZZZZZZZZZZP2" },
        sibling,
      ],
    });
    expect(card(sibling)).toBeNull();
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(preview()).toBeNull();
    fireEvent.pointerDown(handle, start);
    fireEvent.pointerMove(window, over);
    fireEvent.pointerUp(window, over);
    expect(writes()).toEqual([]);
  });

  it("отменяет перенос, если у исходной задачи появилась подзадача", async () => {
    const tasks = [source, parent];
    const { handle, slot, writes } = await renderBoard({ tasks });
    fireEvent.pointerDown(handle, start);
    fireEvent.pointerMove(window, over);
    tasks.push({ ...sibling, parentTaskId: source.id });
    await slot.behavior.experimental_invalidateRpc([
      projectTasksTag(source.projectId),
    ]);
    await waitFor(() => expect(handle.isConnected).toBe(false));
    fireEvent.pointerUp(window, over);
    expect(writes()).toEqual([]);
  });

  it("снимает выбор с клавиатуры, когда цель перестала быть доступна", async () => {
    const tasks = [source, parent];
    const { handle, slot, writes, preview } = await renderBoard({ tasks });
    act(() => handle.focus());
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(preview()).not.toBeNull();
    tasks.push({ ...sibling, parentTaskId: source.id });
    await slot.behavior.experimental_invalidateRpc([
      projectTasksTag(source.projectId),
    ]);
    await waitFor(() => expect(handle.isConnected).toBe(false));
    expect(preview()).toBeNull();
    expect(
      await slot.findByRole("button", { name: /Сделать подзадачей.*TSK-1/ }),
    ).toBeDefined();
    expect(writes()).toEqual([]);
  });

  it("не отправляет повторный запрос во время сохранения", async () => {
    let finish!: () => void;
    const saved = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { handle, writes } = await renderBoard({
      update: async () => {
        await saved;
        return { ok: true, task: { ...source, parentTaskId: parent.id } };
      },
    });
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    fireEvent.keyDown(handle, { key: "Enter" });
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(writes()).toHaveLength(1);
    await act(async () => finish());
  });

  it.each(["отказ сервера", "обрыв связи"])(
    "сохраняет карточку и показывает ошибку, если произошёл %s",
    async (reason) => {
      const { handle, slot, target, preview, writes } = await renderBoard({
        update: () => {
          if (reason === "обрыв связи") throw new Error("offline");
          return {
            ok: false,
            error: { code: "task_parent_invalid", message: "Invalid parent" },
          };
        },
      });
      fireEvent.keyDown(handle, { key: "ArrowUp" });
      fireEvent.keyDown(handle, { key: "Enter" });
      expect((await slot.findByRole("alert")).textContent).toContain(
        "Не удалось",
      );
      expect(preview()).toBeNull();
      expect(handle.isConnected).toBe(true);
      expect(within(target).getByText("1/1")).toBeDefined();
      expect(writes()).toHaveLength(1);
    },
  );

  it("сохраняет обычный перенос между колонками даже над значком ветки", async () => {
    const { card, preview, writes } = await renderBoard();
    fireEvent.pointerDown(card(source), start);
    fireEvent.pointerMove(window, over);
    expect(preview()).toBeNull();
    fireEvent.pointerUp(window, over);
    await waitFor(() =>
      expect(writes()).toMatchObject([
        {
          method: "boardMove",
          input: { taskId: source.id, status: parent.status },
        },
      ]),
    );
  });
});
