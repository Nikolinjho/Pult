// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import { serverContract, type LocalServer, type Stop } from "./contract.js";
import { ServerList } from "./server-list.js";

const app = await loadPluginApp(() => import("./app.js"));
const listener = (
  port: number,
  pid = 42,
  source: LocalServer["source"] = "thread",
): LocalServer => ({
  port,
  pid,
  source,
  name: "harbor",
  startedAt: null,
  command: "harbor serve",
  identity: String(port).padStart(64, "0"),
});
const first = listener(5173);
const other = listener(8080, 61);
const last = listener(9229);
const servers = [last, other, first];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mount(rows: LocalServer[] = servers, ru = true) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const onStop = vi
    .fn<(input: Stop) => Promise<void>>()
    .mockResolvedValue(undefined);
  const props = { servers: rows, ru, onOpen: vi.fn(), onStop };
  const view = renderSlot({ component: ServerList }, props);
  onTestFinished(() => view.unmount());
  const button = view.getByRole("button", { name: /harbor .*5173/ });
  button.setPointerCapture = vi.fn();
  const links = () =>
    view.container
      .querySelector("svg[aria-hidden][opacity] path")
      ?.getAttribute("d");
  return { view, props, button, links, onStop };
}

async function pointer(
  button: HTMLElement,
  type: string,
  clientX: number,
  pointerId = 1,
) {
  await act(async () => {
    button.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerId,
        clientX,
      }),
    );
  });
}
async function key(button: HTMLElement, key: string) {
  await act(async () => {
    button.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }),
    );
  });
}

it("связывает все порты одного процесса, меняет натяжение в обе стороны и отменяет короткий жест", async () => {
  const { view, button, links, onStop } = mount([...servers, listener(3100)]);
  vi.spyOn(button, "getBoundingClientRect").mockImplementation(() => {
    const shift =
      parseFloat(button.style.transform.slice("translateX(".length)) || 0;
    return new DOMRect(240 + (shift * 24) / 100, 45, 24, 24);
  });
  const shift = (port: number) =>
    view.getByText(`localhost:${port}`).closest("li")?.querySelector("div")
      ?.style.transform;
  await pointer(button, "pointerdown", 100);
  await pointer(button, "pointermove", 58);
  expect(links()?.match(/M/g)).toHaveLength(2);
  expect(shift(5173)).toContain("translateX");
  expect(shift(3100)).toBe(shift(5173));
  expect(shift(9229)).toBe(shift(5173));
  expect(shift(8080)).toBe("");
  const stretched = links();
  const moved = button.style.transform;
  const opacity = () =>
    Number(
      view.container.querySelector("svg[opacity]")?.getAttribute("opacity"),
    );
  const peak = opacity();
  await pointer(button, "pointermove", 88);
  expect(opacity()).toBeGreaterThan(0);
  expect(opacity()).toBeLessThan(peak);
  expect(button.style.transform).not.toBe(moved);
  expect(links()).not.toBe(stretched);
  await pointer(button, "pointerup", 88);
  await act(async () => button.click());
  expect(links()).toBeUndefined();
  expect(shift(5173)).toBe("");
  expect(view.queryByRole("group")).toBeNull();
  expect(onStop).not.toHaveBeenCalled();
});

it("после жеста фокусирует отмену и отправляет одно подтверждение для всех портов процесса", async () => {
  const { view, props, button, onStop } = mount();
  await pointer(button, "pointerdown", 100);
  await pointer(button, "pointermove", 42);
  await pointer(button, "pointerup", 42);
  await pointer(button, "lostpointercapture", 42);
  await act(async () => button.click());
  expect(document.activeElement).toBe(
    view.getByRole("button", { name: "Отмена" }),
  );
  const question = view.getByRole("group").textContent;
  expect(question).toContain("PID 42");
  expect(question).toContain("Закроются порты 5173, 9229.");
  expect(question).not.toContain("8080");
  expect(onStop).not.toHaveBeenCalled();
  await act(async () =>
    view.getByRole("button", { name: "Остановить" }).click(),
  );
  expect(onStop).toHaveBeenCalledExactlyOnceWith({
    identity: first.identity,
    confirmExternal: false,
  });
  view.rerender(<ServerList {...props} servers={[other, last]} />);
  expect(view.queryByRole("status")).toBeNull();
  view.rerender(<ServerList {...props} servers={[other]} />);
  expect(view.getByRole("status").textContent).toContain(
    "Освободились порты 5173, 9229.",
  );
  expect(view.getByText("localhost:8080")).toBeTruthy();
});

it.each(["pointercancel", "lostpointercapture", "Escape"])(
  "прерывает жест по %s и не превращает отпускание в остановку единственного порта",
  async (event) => {
    const { view, button, onStop } = mount([first]);
    await pointer(button, "pointerdown", 100);
    await pointer(button, "pointermove", 45);
    await pointer(button, "pointerup", 45, 2);
    expect(view.queryByRole("group")).toBeNull();
    if (event === "Escape") await key(button, event);
    else await pointer(button, event, 45);
    await pointer(button, "pointerup", 45);
    await act(async () => button.click());
    expect(view.queryByRole("group")).toBeNull();
    expect(button.style.transform).toBe("");
    expect(onStop).not.toHaveBeenCalled();
  },
);

it("даже для одного порта требует подтверждение после жеста и сохраняет обычный клик", async () => {
  const { view, button, onStop } = mount([first], false);
  await pointer(button, "pointerdown", 100);
  await pointer(button, "pointerup", 60);
  await act(async () => button.click());
  expect(view.getByRole("group").textContent).toContain("close port 5173.");
  await act(async () => view.getByRole("button", { name: "Cancel" }).click());
  expect(document.activeElement).toBe(button);
  expect(onStop).not.toHaveBeenCalled();
  await pointer(button, "pointerdown", 100);
  await pointer(button, "pointerup", 100);
  await act(async () => button.click());
  expect(onStop).toHaveBeenCalledExactlyOnceWith({
    identity: first.identity,
    confirmExternal: false,
  });
});

it("показывает связи с клавиатуры без смещения при уменьшенном движении и возвращает фокус по Esc", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const { view, button, links, onStop } = mount();
  button.focus();
  await key(button, "ArrowLeft");
  expect(view.getByRole("status").textContent).toContain("5173, 9229");
  expect(links()).toContain("C");
  expect(button.style.transform).toBe("");
  expect(view.container.querySelector('[style*="translateX"]')).toBeNull();
  await key(button, "ArrowRight");
  expect(links()).toBeUndefined();
  await key(button, "ArrowLeft");
  await key(button, "Enter");
  await key(view.getByRole("button", { name: "Отмена" }), "Escape");
  expect(view.queryByRole("group")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(onStop).not.toHaveBeenCalled();
});

it("предупреждает при клике и сбрасывает подтверждение после смены портов или владельца", async () => {
  const { view, props, button, onStop } = mount();
  await act(async () => button.click());
  expect(view.getByRole("group").textContent).toContain("5173, 9229");
  view.rerender(
    <ServerList {...props} servers={[...servers, listener(7070)]} />,
  );
  expect(view.queryByRole("group")).toBeNull();
  await act(async () => button.click());
  expect(view.getByRole("group").textContent).toContain("5173, 7070, 9229");
  view.rerender(<ServerList {...props} servers={[listener(5173, 73)]} />);
  expect(view.queryByRole("group")).toBeNull();
  expect(onStop).not.toHaveBeenCalled();
});

it("блокирует повторный запрос во время остановки и сообщает об отказе без ложного успеха", async () => {
  const { view, button, onStop } = mount();
  let fail!: (error: Error) => void;
  onStop.mockReturnValue(
    new Promise<void>((_, reject) => {
      fail = reject;
    }),
  );
  await act(async () => button.click());
  const confirm = view.getByRole("button", { name: "Остановить" });
  await act(async () => confirm.click());
  await act(async () => confirm.click());
  expect(onStop).toHaveBeenCalledTimes(1);
  expect(button.hasAttribute("disabled")).toBe(true);
  await act(async () =>
    fail(new Error("The listener changed. Refresh the list.")),
  );
  expect(view.getByRole("alert").textContent).toContain(
    "список портов изменился",
  );
  expect(view.queryByRole("status")).toBeNull();
  expect(button.hasAttribute("disabled")).toBe(false);
});

it("передаёт в RPC согласие на остановку внешнего процесса только после явного выбора", async () => {
  const rows = [
    listener(5173, 42, "workspace"),
    listener(9229, 42, "workspace"),
    other,
  ];
  const stop = vi.fn(() => ({ stopped: true as const }));
  const view = renderSlot(
    app.threadInfoSections[0],
    {
      threadId: "harbor-thread",
      projectId: "harbor-project",
      environment: { id: "bay" },
    },
    {
      experimental_rpcContract: serverContract,
      uiPreferences: { "appearance.language": "en" },
      rpc: { list: () => rows, stop },
    },
  );
  onTestFinished(() => view.unmount());
  const button = await view.findByRole("button", {
    name: "Stop harbor on port 9229",
  });
  await act(async () => button.click());
  expect(view.getByRole("group").textContent).toContain(
    "Started outside this thread.",
  );
  expect(view.getByRole("group").textContent).toContain(
    "close ports 5173, 9229.",
  );
  expect(stop).not.toHaveBeenCalled();
  await act(async () => view.getByRole("button", { name: "Stop" }).click());
  expect(stop).toHaveBeenCalledExactlyOnceWith({
    threadId: "harbor-thread",
    identity: rows[1].identity,
    confirmExternal: true,
  });
});

it("для одного внешнего порта сохраняет предупреждение и позволяет отменить остановку", async () => {
  const { view, button, onStop } = mount([listener(5173, 42, "workspace")]);
  await act(async () => button.click());
  expect(view.getByRole("group").textContent).toContain(
    "Процесс запущен вне треда.",
  );
  await act(async () => view.getByRole("button", { name: "Отмена" }).click());
  expect(onStop).not.toHaveBeenCalled();
});

it("после сбоя проверки портов повторяет запрос без ожидания таймера", async () => {
  const list = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue([first]);
  const view = renderSlot(
    app.threadInfoSections[0],
    { threadId: "delta", projectId: "isle", environment: { id: "bay" } },
    {
      experimental_rpcContract: serverContract,
      uiPreferences: { "appearance.language": "ru" },
      rpc: { list },
    },
  );
  onTestFinished(() => view.unmount());
  expect((await view.findByRole("alert")).textContent).toContain(
    "Не удалось проверить порты",
  );
  await act(async () =>
    view.getByRole("button", { name: "Повторить" }).click(),
  );
  await view.findByText("localhost:5173");
  expect(list).toHaveBeenCalledTimes(2);
  expect(view.queryByRole("alert")).toBeNull();
});

it("при отказе буфера обмена показывает адрес целиком и снимает отметку об успехе", async () => {
  const writeText = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const { view } = mount([first], false);
  const copy = view.getByRole("button", { name: "Copy http://localhost:5173" });
  await act(async () => copy.click());
  expect(view.getByRole("status").textContent).toBe("Address copied");
  await act(async () => copy.click());
  expect(view.queryByRole("status")).toBeNull();
  expect(view.getByRole("alert").textContent).toContain(
    "http://localhost:5173",
  );
});
