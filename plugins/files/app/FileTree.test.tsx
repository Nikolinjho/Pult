// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { installTestPluginRuntime } from "@pult/plugin-sdk/testing/app";
import { buildTree } from "@/components/ui/file-tree";
import { FileTree } from "./FileTree.js";

installTestPluginRuntime();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pointer = {
  pointerId: 7,
  isPrimary: true,
  button: 0,
  clientX: 100,
  clientY: 10,
  pointerType: "mouse",
};

function makeTree(paths: string[]) {
  return buildTree(paths.map((path) => ({ path, kind: "file" })));
}

function item(name: string) {
  return screen.getByRole("treeitem", { name });
}

function setup(
  ru = true,
  paths = ["ink/page/edge/near.txt", "ink/paper/far.txt", "ink-old/other.txt"],
) {
  const onOpen = vi.fn();
  const nodes = makeTree(paths);
  const view = render(
    <FileTree nodes={nodes} searching={false} ru={ru} onOpen={onOpen} />,
  );
  const root = item("ink");
  const handle = root.querySelector<HTMLElement>("[data-depth-handle]")!;
  const reveal = root.querySelector<HTMLElement>("[data-tree-reveal]")!;
  return { root, handle, reveal, view, onOpen };
}

it("вытягивает и втягивает линию, раскрывает целые уровни только в выбранной ветке и гасит клик после жеста", () => {
  const { root, handle, reveal, onOpen } = setup();
  const line = () => handle.querySelector<HTMLElement>("[data-depth-line]")!;
  fireEvent.click(screen.getByText("ink-old"));
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerMove(handle, { ...pointer, clientX: 106 });
  expect(line().style.width).toBe("6px");
  expect(reveal.style.opacity).toBe("0.375");
  expect(reveal.style.gridTemplateRows).toBe("0.375fr");
  fireEvent.pointerMove(handle, { ...pointer, clientX: 151 });
  expect(document.activeElement).toBe(root);
  expect(line().style.width).toBe("48px");
  expect(screen.getByRole("status").textContent).toBe("Глубина · 3");
  expect(item("near.txt")).toBeTruthy();
  expect(item("far.txt")).toBeTruthy();
  fireEvent.pointerMove(handle, { ...pointer, clientX: 132 });
  expect(line().style.width).toBe("32px");
  expect(screen.queryByRole("treeitem", { name: "near.txt" })).toBeNull();
  expect(item("far.txt")).toBeTruthy();
  fireEvent.pointerUp(handle, { ...pointer, clientX: 116 });
  fireEvent.click(handle);
  expect(line()).toBeNull();
  expect(item("page").getAttribute("aria-expanded")).toBe("false");
  expect(item("other.txt")).toBeTruthy();
  expect(onOpen).not.toHaveBeenCalled();
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerUp(handle, { ...pointer, clientX: 84 });
  expect(root.getAttribute("aria-expanded")).toBe("false");
  expect(item("other.txt")).toBeTruthy();
});

it.each(["pointerCancel", "lostPointerCapture", "escape", "blur"] as const)(
  "возвращает ручное раскрытие после отмены через %s",
  (reason) => {
    const { root, handle } = setup();
    fireEvent.click(screen.getByText("ink"));
    fireEvent.click(screen.getByText("paper"));
    fireEvent.pointerDown(handle, pointer);
    fireEvent.pointerMove(handle, { ...pointer, clientX: 116 });
    expect(item("near.txt")).toBeTruthy();
    if (reason === "escape") fireEvent.keyDown(root, { key: "Escape" });
    else if (reason === "blur") fireEvent.blur(window);
    else fireEvent[reason](handle, pointer);
    fireEvent.pointerUp(handle, { ...pointer, clientX: 116 });
    fireEvent.click(handle);
    expect(screen.queryByRole("status")).toBeNull();
    expect(item("page").getAttribute("aria-expanded")).toBe("false");
    expect(item("far.txt")).toBeTruthy();
  },
);

it("при касании оставляет вертикальную прокрутку, игнорирует второй палец и отличает тап от шага в 35 пикселей", () => {
  const { root, handle } = setup(false);
  const touch = { ...pointer, pointerType: "touch" };
  fireEvent.pointerDown(handle, touch);
  fireEvent.pointerMove(handle, { ...touch, clientY: 50, clientX: 113 });
  fireEvent.pointerUp(handle, { ...touch, clientX: 180 });
  expect(root.getAttribute("aria-expanded")).toBe("false");
  fireEvent.pointerDown(handle, touch);
  fireEvent.pointerMove(handle, { ...touch, pointerId: 8, clientX: 160 });
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.pointerMove(handle, { ...touch, clientX: 135 });
  expect(screen.getByRole("status").textContent).toBe("Depth · 1");
  fireEvent.pointerUp(handle, { ...touch, clientX: 135 });
  fireEvent.pointerDown(handle, touch);
  fireEvent.pointerUp(handle, { ...touch, clientX: 103 });
  fireEvent.click(handle);
  expect(root.getAttribute("aria-expanded")).toBe("false");
});

it("отменяет выбор с клавиатуры при потере фокуса и применяет его по Enter, сохраняя навигацию", () => {
  const { root } = setup(false);
  act(() => root.focus());
  expect(root.getAttribute("aria-description")).toContain("Shift");
  fireEvent.keyDown(root, { key: "ArrowRight", shiftKey: true });
  fireEvent.keyDown(root, { key: "ArrowRight" });
  expect(item("far.txt")).toBeTruthy();
  fireEvent.keyDown(root, { key: "ArrowLeft" });
  expect(screen.getByRole("status").textContent).toBe("Depth · 1");
  fireEvent.keyDown(root, { key: "ArrowDown" });
  expect(screen.getByRole("status").textContent).toBe("Depth · 2");
  expect(document.activeElement).toBe(root);
  fireEvent.keyDown(root, { key: "ArrowUp" });
  expect(screen.getByRole("status").textContent).toBe("Depth · 1");
  act(() => item("ink-old").focus());
  expect(root.getAttribute("aria-expanded")).toBe("false");
  act(() => root.focus());
  fireEvent.keyDown(root, { key: "ArrowRight", shiftKey: true });
  fireEvent.keyDown(root, { key: "ArrowRight" });
  fireEvent.keyDown(root, { key: "Enter", keyCode: 229 });
  expect(screen.getByRole("status").textContent).toBe("Depth · 2");
  fireEvent.keyDown(root, { key: "Enter" });
  expect(screen.queryByRole("status")).toBeNull();
  expect(item("far.txt")).toBeTruthy();
  fireEvent.keyDown(root, { key: "ArrowRight" });
  expect(document.activeElement).toBe(item("page"));
  fireEvent.keyDown(item("page"), { key: "ArrowLeft" });
  expect(item("page").getAttribute("aria-expanded")).toBe("false");
});

it("сбрасывает незавершённый жест, если дерево обновилось до отпускания", () => {
  const { view, handle, onOpen } = setup();
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerMove(handle, { ...pointer, clientX: 148 });
  view.rerender(
    <FileTree
      nodes={makeTree(["ink/fresh.txt"])}
      searching={false}
      ru
      onOpen={onOpen}
    />,
  );
  fireEvent.pointerUp(handle, { ...pointer, clientX: 148 });
  expect(screen.queryByRole("status")).toBeNull();
  expect(item("ink").getAttribute("aria-expanded")).toBe("false");
});

it("ограничивает предпросмотр перед большим уровнем, сохраняя обычное раскрытие", () => {
  const { root } = setup(
    true,
    Array.from({ length: 401 }, (_, i) => "ink/wide/" + i),
  );
  fireEvent.keyDown(root, { key: "ArrowRight", shiftKey: true });
  fireEvent.keyDown(root, { key: "ArrowRight" });
  expect(screen.getByRole("status").textContent).toContain("вручную");
  expect(screen.getAllByRole("treeitem")).toHaveLength(2);
  fireEvent.keyDown(root, { key: "Enter" });
  fireEvent.click(screen.getByText("wide"));
  expect(screen.getByText("400")).toBeTruthy();
});

it("при уменьшении движения показывает только целые уровни", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const { handle, reveal } = setup();
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerMove(handle, { ...pointer, clientX: 106 });
  expect(reveal.style.gridTemplateRows).toBe("0fr");
  fireEvent.pointerMove(handle, { ...pointer, clientX: 110 });
  expect(reveal.style.gridTemplateRows).toBe("1fr");
  expect(reveal.className).toContain("motion-reduce:transition-none");
});

it("игнорирует правую кнопку и второй указатель, после неудачного захвата разрешает новый жест", () => {
  const { root, handle } = setup();
  const capture = vi.fn().mockImplementationOnce(() => {
    throw new DOMException("Pointer inactive", "NotFoundError");
  });
  const release = vi.fn();
  handle.setPointerCapture = capture;
  handle.hasPointerCapture = () => true;
  handle.releasePointerCapture = release;
  fireEvent.pointerDown(handle, { ...pointer, button: 2 });
  fireEvent.pointerDown(handle, { ...pointer, isPrimary: false });
  expect(capture).not.toHaveBeenCalled();
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerMove(handle, { ...pointer, clientX: 132 });
  fireEvent.pointerUp(handle, { ...pointer, clientX: 132 });
  fireEvent.click(handle);
  expect(root.getAttribute("aria-expanded")).toBe("false");
  expect(release).not.toHaveBeenCalled();
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerMove(handle, { ...pointer, clientX: 116 });
  expect(screen.getByRole("status").textContent).toBe("Глубина · 1");
  fireEvent.keyDown(root, { key: "Escape" });
  expect(release).toHaveBeenCalledWith(pointer.pointerId);
  expect(screen.queryByRole("status")).toBeNull();
});

it("при возврате к исходной глубине сохраняет разное раскрытие соседних папок", () => {
  const { root, handle } = setup();
  fireEvent.click(screen.getByText("ink"));
  fireEvent.click(screen.getByText("paper"));
  fireEvent.pointerDown(handle, pointer);
  fireEvent.pointerMove(handle, { ...pointer, clientX: 116 });
  expect(item("near.txt")).toBeTruthy();
  fireEvent.pointerMove(handle, pointer);
  fireEvent.pointerUp(handle, pointer);
  expect(item("page").getAttribute("aria-expanded")).toBe("false");
  expect(item("far.txt")).toBeTruthy();
  expect(document.activeElement).toBe(root);
});
