// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useIsBrowserDimmingModalOpen } from "@/hooks/useBrowserDimmingModal";
import { LanguageContext } from "@/lib/i18n";
import { computePaneRects, MAX_PANES } from "@/lib/split-layout";
import { SidebarSplitContainer } from "./SidebarSplitContainer";
import {
  createSidebarSplitState,
  getSidebarGroupForPane,
  focusSidebarPane,
  moveSidebarTab,
  resizeSidebarSplit,
  serializeSidebarSplitState,
  setSidebarPaneMaximized,
  sidebarSplitStorageKey,
  type SidebarSplitState,
} from "./sidebarSplitLayout";
import {
  sidebarDropAt,
  sidebarDropZones,
  sidebarSplitFrame,
} from "./SidebarSplitPreview";

const primary = "pane-primary";
const storageKey = sidebarSplitStorageKey("preview");
const bounds = new DOMRect(100, 50, 1200, 600);

function descriptors(state: SidebarSplitState) {
  return Object.values(state.groups).flatMap(({ tabIds }) =>
    tabIds.map((id) => ({
      id,
      label: id,
      restoresPlacementAfterRemoval: true,
      isBrowser: id === "page",
    })),
  );
}

function twoColumns(active = "shell") {
  return focusSidebarPane(
    moveSidebarTab(
      createSidebarSplitState(["shell", "source", "page"], active),
      primary,
      "source",
      { paneId: primary, zone: "right" },
    ),
    primary,
  );
}

function BrowserVisibility() {
  const hidden = useIsBrowserDimmingModalOpen();
  return <span data-testid="browser">{hidden ? "hidden" : "visible"}</span>;
}

function mount(state = twoColumns(), language: "en" | "ru" = "en") {
  window.localStorage.setItem(storageKey, serializeSidebarSplitState(state));
  const onActivateTab = vi.fn();
  const onTabNavigated = vi.fn();
  const activeTabId = getSidebarGroupForPane(
    state,
    state.layout.focusedPaneId,
  )?.activeTabId;
  if (!activeTabId) throw new Error("Нет активной вкладки");
  const view = render(
    <LanguageContext.Provider value={language}>
      <aside>
        <SidebarSplitContainer
          isTabListReady
          panelStateId="preview"
          activeTabId={activeTabId}
          tabs={descriptors(state)}
          isFullScreen={state.maximizedPaneId !== null}
          onActivateTab={onActivateTab}
          onTabNavigated={onTabNavigated}
          onGlobalTabReorder={vi.fn()}
          onToggleFullScreen={vi.fn()}
          renderPane={({ group, onBeginTabDrag }) => (
            <>
              {group.tabIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={id === group.activeTabId}
                  data-sidebar-tab-id={id}
                  onPointerDown={(event) => onBeginTabDrag(id, event)}
                >
                  {id}
                </button>
              ))}
              {group.activeTabId === "page" && <BrowserVisibility />}
            </>
          )}
        />
      </aside>
    </LanguageContext.Provider>,
  );
  const root = view.container.querySelector("aside")?.firstElementChild;
  if (!root) throw new Error("Нет контейнера");
  const measure = vi
    .spyOn(root, "getBoundingClientRect")
    .mockReturnValue(bounds);
  return { ...view, onActivateTab, onTabNavigated, measure };
}

function pointer(type: string, x: number, y = 300) {
  fireEvent(
    window,
    new MouseEvent(type, { clientX: x + bounds.left, clientY: y + bounds.top }),
  );
}

function startDrag() {
  fireEvent(
    screen.getByRole("button", { name: "page" }),
    new MouseEvent("pointerdown", {
      bubbles: true,
      button: 0,
      clientX: 250,
      clientY: 72,
    }),
  );
}

function cells() {
  return Array.from(
    document.querySelectorAll<HTMLElement>("[data-sidebar-preview-pane]"),
  );
}

function sizes() {
  return cells().map((cell) => cell.lastElementChild?.textContent);
}

function panes() {
  return Array.from(
    document.querySelectorAll<HTMLElement>("[data-split-pane-id]"),
  );
}

afterEach(() => {
  fireEvent(window, new Event("pointercancel"));
  cleanup();
  fireEvent.click(document.body);
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("сжимает две колонки до трети, расширяет их при возврате и применяет показанные размеры", () => {
  const { measure, onActivateTab } = mount();
  const before = window.localStorage.getItem(storageKey);
  const original = panes();
  startDrag();
  pointer("pointermove", 1095);
  expect(sizes()).toEqual(["500 px", "500 px", "200 px"]);
  expect(document.querySelector("[data-split-drag-label]")).toBeNull();
  expect(panes()).toEqual(original);
  expect(original.map((pane) => pane.style.width)).toEqual(["50%", "50%"]);
  expect(original[0]?.style.clipPath).toContain("inset");
  expect(original[1]?.style.translate).toContain("-");
  measure.mockReturnValue(new DOMRect(0, 0, 450, 200));
  pointer("pointermove", 1190);
  expect(sizes()).toEqual(["400 px", "400 px", "400 px"]);
  pointer("pointermove", 1095);
  expect(sizes()).toEqual(["500 px", "500 px", "200 px"]);
  expect(measure).toHaveBeenCalledOnce();
  expect(window.localStorage.getItem(storageKey)).toBe(before);
  expect(onActivateTab).not.toHaveBeenCalled();
  pointer("pointermove", 1190);
  const expected = cells().map((cell) => [cell.style.left, cell.style.width]);
  pointer("pointerup", 1190);
  expect(panes().map((pane) => [pane.style.left, pane.style.width])).toEqual(
    expected,
  );
  expect(onActivateTab).toHaveBeenCalledWith("page");
  expect(cells()).toHaveLength(0);
});

it.each(["Escape", "pointercancel", "blur", "resize", "outside", "release"])(
  "отменяет перенос браузера без записи и повторного монтирования (%s)",
  (reason) => {
    mount(twoColumns("page"));
    const browser = screen.getByTestId("browser");
    const before = window.localStorage.getItem(storageKey);
    startDrag();
    pointer("pointermove", 1195);
    expect(screen.getByTestId("browser")).toBe(browser);
    expect(browser.textContent).toBe("hidden");
    expect(panes()[0]?.style.translate).toBe("");
    if (reason === "Escape") fireEvent.keyDown(window, { key: "Escape" });
    else if (reason === "outside") pointer("pointermove", 1210);
    else if (reason !== "release") fireEvent(window, new Event(reason));
    pointer("pointerup", 1210);
    expect(cells()).toHaveLength(0);
    expect(document.querySelector("[data-split-drag-ghost]")).toBeNull();
    expect(panes()).toHaveLength(2);
    expect(panes()[0]?.style.opacity).toBe("");
    expect(panes()[1]?.style.clipPath).toBe("");
    expect(screen.getByTestId("browser")).toBe(browser);
    expect(browser.textContent).toBe("visible");
    expect(window.localStorage.getItem(storageKey)).toBe(before);
  },
);

it("убирает подсказки и обработчики при закрытии панели посреди жеста", () => {
  const { unmount, onActivateTab } = mount();
  startDrag();
  pointer("pointermove", 1190);
  unmount();
  pointer("pointerup", 1190);
  expect(onActivateTab).not.toHaveBeenCalled();
  expect(document.body.style.cursor).toBe("");
  expect(document.querySelector("[data-split-drag-ghost]")).toBeNull();
});

it("не переносит вкладку в собственный центр и сохраняет объединение в чужом центре", () => {
  mount();
  startDrag();
  pointer("pointermove", 5);
  expect(cells()[0]?.textContent).toContain("Split left");
  pointer("pointermove", 300);
  expect(cells()).toHaveLength(0);
  pointer("pointermove", 900);
  expect(cells()[1]?.textContent).toContain("Group tab here");
  pointer("pointerup", 900);
  expect(panes()[1]?.querySelectorAll("button")).toHaveLength(2);
});

it("при уменьшении движения сразу показывает итог для верхнего и нижнего краёв", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  mount(createSidebarSplitState(["shell", "page"], "shell"));
  startDrag();
  pointer("pointermove", 600, 172);
  expect(sizes()).toEqual(["300 px", "300 px"]);
  expect(cells()[0]?.textContent).toContain("Split above");
  pointer("pointermove", 600, 430);
  expect(cells()[1]?.textContent).toContain("Split below");
  pointer("pointerup", 600, 430);
  expect(panes().map((pane) => pane.style.height)).toEqual(["50%", "50%"]);
});

it("показывает размеры вложенной панели с учётом ручной настройки соседней колонки", () => {
  const nested = moveSidebarTab(
    createSidebarSplitState(["first", "second", "third", "page"], "first"),
    primary,
    "second",
    { paneId: primary, zone: "right" },
  );
  const right = nested.layout.focusedPaneId;
  const split = moveSidebarTab(
    resizeSidebarSplit(nested, [], 0, 0.3),
    primary,
    "third",
    { paneId: right, zone: "bottom" },
  );
  const zones = sidebarDropZones(split, bounds);
  const hit = sidebarDropAt(zones, 1299, 500);
  expect(hit?.target).toEqual({
    paneId: split.layout.focusedPaneId,
    zone: "right",
  });
  if (!hit) throw new Error("Нет зоны");
  const frame = sidebarSplitFrame({
    state: split,
    sourcePaneId: primary,
    tabId: "page",
    ...hit,
    bounds,
    tabs: descriptors(split),
  });
  const result = moveSidebarTab(split, primary, "page", hit.target);
  expect(frame?.cells.get(primary)?.rect).toEqual(
    computePaneRects(split.layout.root).get(primary),
  );
  for (const [id, rect] of computePaneRects(result.layout.root)) {
    expect(frame?.cells.get(id)?.rect).toEqual(rect);
  }
  expect(frame?.cells.get(result.layout.focusedPaneId)?.rect.w).toBeCloseTo(
    0.35,
  );
});

it("учитывает только видимую панель при максимизации и исключает пустую область", () => {
  const state = setSidebarPaneMaximized(twoColumns(), primary);
  expect(
    sidebarDropAt(sidebarDropZones(state, bounds), 1290, 500)?.target,
  ).toEqual({ paneId: primary, zone: "right" });
  expect(
    sidebarDropAt(sidebarDropZones(state, new DOMRect()), 0, 0),
  ).toBeNull();
});

it("отказывает при восьми панелях, но разрешает переставить панель с единственной вкладкой", () => {
  const ids = Array.from({ length: MAX_PANES }, (_, index) => `file-${index}`);
  let state = createSidebarSplitState([...ids, "page"], "page");
  for (const tabId of ids.slice(1)) {
    state = moveSidebarTab(state, primary, tabId, {
      paneId: primary,
      zone: "left",
    });
  }
  const last = state.layout.focusedPaneId;
  const args = { state, bounds, progress: 1, tabs: descriptors(state) };
  expect(
    sidebarSplitFrame({
      ...args,
      sourcePaneId: primary,
      tabId: "page",
      target: { paneId: last, zone: "left" },
    }),
  ).toBeNull();
  const tabId = getSidebarGroupForPane(state, last)?.activeTabId;
  if (!tabId) throw new Error("Нет вкладки");
  const frame = sidebarSplitFrame({
    ...args,
    sourcePaneId: last,
    tabId,
    target: { paneId: primary, zone: "right" },
  });
  expect(frame?.cells.size).toBe(MAX_PANES);
  expect(frame?.cells.get(last)?.rect.x).toBeCloseTo(1 - 1 / MAX_PANES);
});

it("обрабатывает смену стороны, отмену и подтверждение с клавиатуры на русском языке", () => {
  const { onActivateTab, onTabNavigated } = mount(twoColumns(), "ru");
  const tab = screen.getByRole("button", { name: "page" });
  fireEvent.keyDown(tab, { key: "ArrowRight", metaKey: true });
  expect(cells()).toHaveLength(0);
  fireEvent.keyDown(tab, { key: "ArrowRight" });
  expect(screen.getByRole("status").textContent).toContain("Панель справа");
  fireEvent.keyDown(tab, { key: "ArrowLeft" });
  expect(screen.getByRole("status").textContent).toContain("Панель слева");
  fireEvent.keyDown(tab, { key: "Escape" });
  expect(cells()).toHaveLength(0);
  fireEvent.keyDown(tab, { key: "ArrowUp" });
  fireEvent.blur(tab);
  expect(cells()).toHaveLength(0);
  fireEvent.keyDown(tab, { key: "ArrowDown" });
  fireEvent.keyDown(tab, { key: "Enter", keyCode: 229 });
  expect(onActivateTab).not.toHaveBeenCalled();
  expect(panes()).toHaveLength(2);
  fireEvent.keyDown(tab, { key: "Enter" });
  expect(onActivateTab).toHaveBeenCalledWith("page");
  expect(onTabNavigated).toHaveBeenCalledWith("pane-2", false);
  expect(panes()).toHaveLength(3);
  expect(screen.queryByRole("status")).toBeNull();
});

it("раздвигает колонки без наложения при перемещении целой панели", () => {
  const state = twoColumns();
  const frame = sidebarSplitFrame({
    state,
    bounds,
    progress: 0.5,
    tabs: descriptors(state),
    sourcePaneId: "pane-1",
    tabId: "source",
    target: { paneId: primary, zone: "left" },
  });
  const first = frame?.cells.get("pane-1")?.rect;
  const second = frame?.cells.get(primary)?.rect;
  expect(first).toEqual({ x: 0, y: 0, w: 0.25, h: 1 });
  expect(second).toEqual({ x: 0.25, y: 0, w: 0.75, h: 1 });
});
