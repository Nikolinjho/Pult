// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { FileTreePanel } from "./FileTreePanel";

class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", NoopResizeObserver);
  Element.prototype.scrollIntoView = () => {};
});

afterAll(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ENTRIES = [
  { path: "src", kind: "directory" as const },
  { path: "src/widgets", kind: "directory" as const },
  { path: "src/widgets/panel.ts", kind: "file" as const },
  { path: "src/index.ts", kind: "file" as const },
  { path: "notes.md", kind: "file" as const },
];

function renderTree(activePath: string, onOpenFile = vi.fn()) {
  render(
    <FileTreePanel
      ru={false}
      onRetry={() => {}}
      entries={ENTRIES}
      root="/work/sample"
      isLoading={false}
      error={null}
      truncated={false}
      activePath={activePath}
      background={null}
      onOpenFile={onOpenFile}
      onClose={() => {}}
    />,
  );
  return within(screen.getByRole("tree", { name: "Files" }));
}

function levels(tree: ReturnType<typeof renderTree>) {
  return tree
    .getAllByRole("treeitem")
    .map((item) => [
      item.getAttribute("aria-label"),
      item.getAttribute("aria-level"),
      item.getAttribute("aria-expanded"),
    ]);
}

describe("FileTreePanel", () => {
  it("раскрывает предков открытого файла и размечает уровни дерева", () => {
    const tree = renderTree("src/widgets/panel.ts");
    expect(levels(tree)).toEqual([
      ["src", "1", "true"],
      ["widgets", "2", "true"],
      ["panel.ts", "3", null],
      ["index.ts", "2", null],
      ["notes.md", "1", null],
    ]);
    expect(
      tree
        .getByRole("treeitem", { name: "panel.ts" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("клик по папке сворачивает её, клик по файлу открывает файл", () => {
    const onOpenFile = vi.fn();
    const tree = renderTree("notes.md", onOpenFile);
    expect(levels(tree).map(([name]) => name)).toEqual(["src", "notes.md"]);
    fireEvent.click(tree.getByText("src"));
    expect(levels(tree).map(([name]) => name)).toEqual([
      "src",
      "widgets",
      "index.ts",
      "notes.md",
    ]);
    fireEvent.click(tree.getByText("index.ts"));
    expect(onOpenFile).toHaveBeenCalledWith("src/index.ts");
  });

  it("стрелка вправо раскрывает папку, Enter открывает файл", () => {
    const onOpenFile = vi.fn();
    const tree = renderTree("notes.md", onOpenFile);
    const src = tree.getByRole("treeitem", { name: "src" });
    src.focus();
    fireEvent.keyDown(src, { key: "ArrowRight" });
    fireEvent.keyDown(src, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.getAttribute("aria-label")).toBe("index.ts");
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(onOpenFile).toHaveBeenCalledWith("src/index.ts");
  });
});

it("вызывает меню с клавиатуры и возвращает фокус на исходный файл по Escape", () => {
  const tree = renderTree("notes.md");
  const file = tree.getByRole("treeitem", { name: "notes.md" });
  file.focus();
  fireEvent.keyDown(file, { key: "F10", shiftKey: true });
  const first = screen.getByRole("menuitem", { name: "Copy absolute path" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "ArrowUp" });
  expect(document.activeElement).toBe(
    screen.getByRole("menuitem", { name: "Copy filename" }),
  );
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(file);
});

it("сохраняет новую высоту панели с первого нажатия стрелки", () => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  const save = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {});
  renderTree("notes.md");
  const handle = screen.getByRole("separator");
  const before = Number(handle.getAttribute("aria-valuenow"));
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  expect(handle.getAttribute("aria-valuenow")).toBe(String(before + 24));
  expect(save).toHaveBeenLastCalledWith(
    expect.any(String),
    String(before + 24),
  );
});

it("сворачивает найденную папку, сохраняя исходную глубину дерева после сброса фильтра", () => {
  const tree = renderTree("notes.md");
  const input = screen.getByRole("textbox", { name: "Filter files" });
  fireEvent.change(input, { target: { value: "panel" } });
  expect(tree.getByText("panel.ts")).toBeTruthy();
  fireEvent.click(tree.getByText("widgets"));
  expect(tree.queryByText("panel.ts")).toBeNull();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(tree.queryByText("widgets")).toBeNull();
  expect(tree.getByText("notes.md")).toBeTruthy();
});
