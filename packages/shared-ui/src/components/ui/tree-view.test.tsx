// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TreeItem,
  TreeView,
  treeGuideLeft,
  treeLevelTextClass,
  treeRowPaddingLeft,
} from "./tree-view";

afterEach(cleanup);

function Sample({ onOpen }: { onOpen: (name: string) => void }) {
  const [rootOpen, setRootOpen] = useState(true);
  const [groupOpen, setGroupOpen] = useState(false);
  return (
    <TreeView label="Sample tree">
      <TreeItem
        id="root"
        level={1}
        label="Root"
        expanded={rootOpen}
        onExpandedChange={setRootOpen}
        group={
          <>
            <TreeItem
              id="group"
              level={2}
              label="Group"
              expanded={groupOpen}
              onExpandedChange={setGroupOpen}
              group={
                <TreeItem
                  id="leaf-a"
                  level={3}
                  label="Leaf A"
                  onActivate={() => onOpen("leaf-a")}
                >
                  Leaf A
                </TreeItem>
              }
            >
              Group
            </TreeItem>
            <TreeItem
              id="single"
              level={2}
              label="Single"
              onActivate={() => onOpen("single")}
            >
              Single
            </TreeItem>
          </>
        }
      >
        Root
      </TreeItem>
      <TreeItem id="other" level={1} label="Other" expanded={false}>
        Other
      </TreeItem>
    </TreeView>
  );
}

function item(name: string): HTMLElement {
  return screen.getByRole("treeitem", { name });
}

function press(key: string) {
  fireEvent.keyDown(document.activeElement!, { key });
}

describe("TreeView", () => {
  it("размечает уровни, раскрытие и вложенные группы", () => {
    render(<Sample onOpen={() => {}} />);
    const tree = screen.getByRole("tree", { name: "Sample tree" });
    expect(
      within(tree)
        .getAllByRole("treeitem")
        .map((node) => [
          node.getAttribute("aria-label"),
          node.getAttribute("aria-level"),
          node.getAttribute("aria-expanded"),
        ]),
    ).toEqual([
      ["Root", "1", "true"],
      ["Group", "2", "false"],
      ["Single", "2", null],
      ["Other", "1", "false"],
    ]);
    expect(item("Root").querySelector(':scope > [role="group"]')).not.toBeNull();
    expect(item("Group").querySelector('[role="group"]')).toBeNull();
  });

  it("строка уровня отступает на один шаг, линия стоит по центру шеврона родителя", () => {
    render(<Sample onOpen={() => {}} />);
    const rowOf = (name: string) =>
      item(name).querySelector<HTMLElement>(":scope > [data-tree-row]")!;
    expect(rowOf("Root").style.paddingLeft).toBe(`${treeRowPaddingLeft(1)}px`);
    expect(rowOf("Single").style.paddingLeft).toBe(
      `${treeRowPaddingLeft(2)}px`,
    );
    expect(treeRowPaddingLeft(2) - treeRowPaddingLeft(1)).toBe(
      treeRowPaddingLeft(3) - treeRowPaddingLeft(2),
    );
    const group = item("Root").querySelector<HTMLElement>(
      ':scope > [role="group"]',
    )!;
    expect(group.style.backgroundPositionX).toBe(`${treeGuideLeft(1)}px`);
    expect(treeGuideLeft(1)).toBeLessThan(treeRowPaddingLeft(2));
  });

  it("глубокие уровни получают текст мельче", () => {
    expect(treeLevelTextClass(1)).toContain("text-sm font-medium");
    expect(treeLevelTextClass(2)).toBe("text-sm");
    expect(treeLevelTextClass(3)).toBe("text-xs");
    expect(treeLevelTextClass(5)).toBe("text-xs");
  });

  it("клик по родителю раскрывает его, клик по листу вызывает действие", () => {
    const onOpen = vi.fn();
    render(<Sample onOpen={onOpen} />);
    fireEvent.click(within(item("Group")).getByText("Group"));
    expect(item("Group").getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(within(item("Leaf A")).getByText("Leaf A"));
    expect(onOpen).toHaveBeenCalledWith("leaf-a");
  });

  it("в последовательность Tab попадает одна точка входа, фокус на дереве уходит на первый элемент", () => {
    render(<Sample onOpen={() => {}} />);
    const tree = screen.getByRole("tree");
    expect(tree.tabIndex).toBe(0);
    expect(screen.getAllByRole("treeitem").every((node) => node.tabIndex === -1)).toBe(true);
    act(() => tree.focus());
    expect(document.activeElement).toBe(item("Root"));
    expect(item("Root").tabIndex).toBe(0);
    expect(tree.tabIndex).toBe(-1);
  });

  it("стрелки вверх и вниз ходят по видимым элементам, Home и End — к краям", () => {
    render(<Sample onOpen={() => {}} />);
    item("Root").focus();
    press("ArrowDown");
    expect(document.activeElement).toBe(item("Group"));
    press("ArrowDown");
    expect(document.activeElement).toBe(item("Single"));
    press("ArrowDown");
    expect(document.activeElement).toBe(item("Other"));
    press("ArrowDown");
    expect(document.activeElement).toBe(item("Other"));
    press("ArrowUp");
    expect(document.activeElement).toBe(item("Single"));
    press("Home");
    expect(document.activeElement).toBe(item("Root"));
    press("End");
    expect(document.activeElement).toBe(item("Other"));
    expect(item("Other").tabIndex).toBe(0);
    expect(item("Root").tabIndex).toBe(-1);
  });

  it("стрелка вправо раскрывает, повторно — переходит к первому ребёнку; влево сворачивает и ведёт к родителю", () => {
    render(<Sample onOpen={() => {}} />);
    item("Group").focus();
    press("ArrowRight");
    expect(item("Group").getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(item("Group"));
    press("ArrowRight");
    expect(document.activeElement).toBe(item("Leaf A"));
    press("ArrowLeft");
    expect(document.activeElement).toBe(item("Group"));
    press("ArrowLeft");
    expect(item("Group").getAttribute("aria-expanded")).toBe("false");
    press("ArrowLeft");
    expect(document.activeElement).toBe(item("Root"));
    press("ArrowLeft");
    expect(item("Root").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("treeitem", { name: "Single" })).toBeNull();
  });

  it("Enter на листе вызывает действие, пробел на родителе переключает его", () => {
    const onOpen = vi.fn();
    render(<Sample onOpen={onOpen} />);
    item("Single").focus();
    press("Enter");
    expect(onOpen).toHaveBeenCalledWith("single");
    item("Group").focus();
    press(" ");
    expect(item("Group").getAttribute("aria-expanded")).toBe("true");
  });

  it("свёрнутый вместе с родителем активный элемент освобождает точку входа", () => {
    render(<Sample onOpen={() => {}} />);
    act(() => item("Single").focus());
    fireEvent.click(item("Root").querySelector("[data-tree-row]")!);
    expect(screen.queryByRole("treeitem", { name: "Single" })).toBeNull();
    expect(screen.getByRole("tree").tabIndex).toBe(0);
  });

  it("лист без действия не выглядит кликабельным", () => {
    render(
      <TreeView label="Static">
        <TreeItem id="note" level={1} label="Note">
          Note
        </TreeItem>
      </TreeView>,
    );
    const row = item("Note").querySelector<HTMLElement>("[data-tree-row]")!;
    expect(row.className).not.toContain("cursor-pointer");
  });
});
