// @vitest-environment jsdom

import { cleanup, fireEvent, screen } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeSidebarThread } from "../model/fixtures.js";
import {
  installTestPluginRuntime,
  renderSlot,
} from "@pult/plugin-sdk/testing/app";
import type { BuiltInSidebarSectionOptionsById } from "./BuiltInSidebarSection.js";

installTestPluginRuntime();
const { ThreadListLanguage } = await import("../language.js");
const { renderBuiltInSidebarSection } =
  await import("./BuiltInSidebarSection.js");

const SECTIONS: BuiltInSidebarSectionOptionsById = {
  pinned: {
    label: "Pinned",
    content: <div>Pinned content</div>,
  },
  threads: {
    label: "Threads",
    content: <div>Threads content</div>,
  },
};

function Slot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

function renderSections(children: ReactNode) {
  return renderSlot({ component: Slot }, { children });
}

function BuiltInSectionsProbe({ showPinned }: { showPinned: boolean }) {
  const sharedProps = {
    sections: SECTIONS,
    disabled: true,
    collapsedSectionIds: new Set<"pinned" | "threads">(),
    onToggleCollapsed: vi.fn(),
    showPinnedSection: showPinned,
  };

  return (
    <>
      {renderBuiltInSidebarSection({
        ...sharedProps,
        sectionId: "pinned",
      })}
      {renderBuiltInSidebarSection({
        ...sharedProps,
        sectionId: "threads",
      })}
    </>
  );
}

afterEach(() => cleanup());

describe("built-in sidebar section renderer", () => {
  it.each([
    [
      "ru",
      "В простое",
      "Свернуть раздел «В простое»",
      "Переместить «В простое»",
      "Пробел",
    ],
    ["en", "Idle", "Collapse Idle section", "Move Idle", "Space"],
  ] as const)(
    "оставляет заголовок и сворачивание доступными при смене режима сортировки (%s)",
    async (language, label, collapse, move, startKey) => {
      const onToggleCollapsed = vi.fn();
      const onDragStart = vi.fn();
      const section = (disabled: boolean) => (
        <ThreadListLanguage>
          <DndContext onDragStart={onDragStart}>
            {renderBuiltInSidebarSection({
              sections: {
                ...SECTIONS,
                threads: {
                  label,
                  content: null,
                  actions: <button type="button">+</button>,
                },
              },
              disabled,
              collapsedSectionIds: new Set(),
              onToggleCollapsed,
              sectionId: "threads",
              showPinnedSection: false,
            })}
          </DndContext>
        </ThreadListLanguage>
      );
      const result = renderSlot(
        { component: Slot },
        { children: section(true) },
        { uiPreferences: { "appearance.language": language } },
      );
      const heading = screen.getByRole("heading", { name: label, level: 2 });
      const header = heading.closest("[data-sidebar-sticky-tier]");
      const disclosure = screen.getByRole("button", { name: collapse });
      const action = screen.getByRole("button", { name: "+" });
      expect(header).not.toBeNull();
      expect(header?.hasAttribute("tabindex")).toBe(false);
      expect(screen.queryByRole("button", { name: move })).toBeNull();
      for (const element of [heading, disclosure, action]) {
        expect(
          element.closest('[aria-disabled="true"], [role="button"]'),
        ).toBeNull();
      }
      expect(disclosure.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(disclosure);
      expect(onToggleCollapsed).toHaveBeenCalledWith("threads");

      result.rerender(<Slot>{section(false)}</Slot>);
      const handle = screen.getByRole("button", { name: move });
      expect(handle.getAttribute("aria-description")).toContain(startKey);
      expect(
        header?.querySelector(':is(button, [role="button"]) button'),
      ).toBeNull();
      fireEvent.keyDown(action, { key: "Enter", code: "Enter" });
      fireEvent.keyDown(disclosure, { key: " ", code: "Space" });
      expect(onDragStart).not.toHaveBeenCalled();
      handle.focus();
      fireEvent.keyDown(handle, { key: " ", code: "Space" });
      expect(onDragStart).toHaveBeenCalledOnce();
      await new Promise((resolve) => setTimeout(resolve, 0));
      fireEvent.keyDown(handle, { key: "Escape", code: "Escape" });
      expect(onToggleCollapsed).toHaveBeenCalledOnce();
    },
  );

  it.each([false, true])(
    "keeps Pinned in normal flow without changing Threads stickiness (collapsed: %s)",
    (collapsed) => {
      renderSections(
        <>
          {(["pinned", "threads"] as const).map((sectionId) =>
            renderBuiltInSidebarSection({
              sections: SECTIONS,
              disabled: true,
              collapsedSectionIds: new Set(collapsed ? [sectionId] : []),
              onToggleCollapsed: vi.fn(),
              sectionId,
              showPinnedSection: true,
            }),
          )}
        </>,
      );

      const header = (label: string) =>
        screen.getByTitle(label).closest('[data-sidebar-sticky-tier="label"]');

      const group = (label: string) =>
        screen.getByTitle(label).closest("[data-sidebar-sticky-group]");

      expect(header("Pinned")?.classList.contains("relative")).toBe(true);
      expect(header("Pinned")?.classList.contains("top-auto")).toBe(true);
      expect(header("Threads")?.classList.contains("relative")).toBe(false);
      expect(group("Pinned")?.getAttribute("data-sidebar-sticky-header")).toBe(
        "false",
      );
      expect(group("Threads")?.hasAttribute("data-sidebar-sticky-header")).toBe(
        false,
      );
      expect(screen.queryByText("Pinned content") !== null).toBe(!collapsed);
    },
  );

  it("hides Pinned without hiding Threads, then restores Pinned", () => {
    const result = renderSections(<BuiltInSectionsProbe showPinned={false} />);

    expect(screen.queryByText("Pinned content")).toBeNull();
    expect(screen.getByText("Threads content")).not.toBeNull();

    result.rerender(
      <Slot>
        <BuiltInSectionsProbe showPinned />
      </Slot>,
    );

    expect(screen.getByText("Pinned content")).not.toBeNull();
    expect(screen.getByText("Threads content")).not.toBeNull();
    expect(result.container.querySelector('[data-icon="Pin"]')).toBeNull();
  });

  it("surfaces shared activity when Threads is collapsed", () => {
    renderSections(
      renderBuiltInSidebarSection({
        collapsedSectionIds: new Set(["threads"]),
        disabled: true,
        onToggleCollapsed: vi.fn(),
        sectionId: "threads",
        sections: {
          ...SECTIONS,
          threads: {
            ...SECTIONS.threads,
            collapsedThreads: [
              makeSidebarThread({
                id: "thread-plan",
                isUnread: false,
                activity: { planMode: 1 },
              }),
            ],
          },
        },
        showPinnedSection: false,
      }),
    );

    expect(screen.queryByText("Threads content")).toBeNull();
    expect(
      Array.from(
        document.querySelectorAll("[data-thread-status-glyph]"),
        (glyph) => glyph.getAttribute("data-thread-status-glyph"),
      ),
    ).toEqual(["plan-mode"]);
  });
});
