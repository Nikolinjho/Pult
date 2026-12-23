import { DiffLanguageContext } from "@pult/shared-ui/git-diff/files-view";
// @vitest-environment jsdom

import { DEFAULT_DIFF_FILE_FILTERS } from "@pult/shared-ui/git-diff/file-filters";
import type { ComponentProps } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { GitDiffToolbar } from "./GitDiffToolbar.js";

afterEach(cleanup);

function renderToolbar(
  isStatsLoading: boolean,
  overrides: Partial<ComponentProps<typeof GitDiffToolbar>> = {},
  language: "en" | "ru" = "en",
) {
  return render(
    <DiffLanguageContext.Provider value={language}>
      <TooltipProvider>
        <GitDiffToolbar
          mergeRequestLink={null}
          selectionValue="working-tree"
          selectionOptions={[{ value: "working-tree", label: "All changes" }]}
          onSelectionChange={() => undefined}
          isSelectorDisabled={isStatsLoading}
          stats={{ filesCount: 0, insertions: 0, deletions: 0 }}
          isStatsLoading={isStatsLoading}
          totalFilesCount={0}
          isTruncated={false}
          extensionCounts={[]}
          onFiltersChange={() => undefined}
          filters={DEFAULT_DIFF_FILE_FILTERS}
          fileFilter=""
          onFileFilterChange={() => undefined}
          isCollapseAllDisabled
          collapseAllDisabledReason={isStatsLoading ? null : "No changes"}
          onSetAllCollapsed={() => undefined}
          displayMode="unified"
          onDisplayModeChange={() => undefined}
          lineOverflowMode="scroll"
          onLineOverflowModeChange={() => undefined}
          ignoreWhitespace={false}
          onIgnoreWhitespaceChange={() => undefined}
          {...overrides}
        />
      </TooltipProvider>
    </DiffLanguageContext.Provider>,
  );
}

it("keeps the disabled action name while skeletons report loading", async () => {
  const onSetAllCollapsed = vi.fn();
  renderToolbar(true, { onSetAllCollapsed });

  expect(screen.queryByText("No changes")).toBeNull();
  expect(screen.getByRole("status", { name: "Loading changes" })).toBeTruthy();
  const button = screen.getByRole("button", { name: "Collapse all files" });
  const trigger = screen.getByRole("group", { name: "Collapse all files" });
  expect(button.hasAttribute("disabled")).toBe(true);
  fireEvent.pointerMove(trigger, { pointerType: "mouse" });
  expect((await screen.findByRole("tooltip")).textContent).toBe(
    "Collapse all files",
  );
  trigger.focus();
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(trigger);
  fireEvent.click(button);
  expect(onSetAllCollapsed).not.toHaveBeenCalled();
});

it("reports no changes once an empty file list has loaded", () => {
  renderToolbar(false);

  expect(screen.getByText("No changes")).toBeTruthy();
  expect(screen.queryByRole("status", { name: "Loading changes" })).toBeNull();
});

it.each(["No changes"] as const)(
  "explains %s on hover and keyboard focus without activating the disabled button",
  async (collapseAllDisabledReason) => {
    const onSetAllCollapsed = vi.fn();
    renderToolbar(false, { collapseAllDisabledReason, onSetAllCollapsed });
    const button = screen.getByRole("button", { name: "Collapse all files" });
    const trigger = screen.getByRole("group", {
      name: "Collapse all files",
    });

    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.pointerMove(trigger, { pointerType: "mouse" });

    expect((await screen.findByRole("tooltip")).textContent).toBe(
      collapseAllDisabledReason,
    );
    fireEvent.click(trigger);
    fireEvent.click(button);
    expect(onSetAllCollapsed).not.toHaveBeenCalled();

    trigger.focus();
    expect(document.activeElement).toBe(trigger);
  },
);

it.each([
  { collapsed: true, label: "Collapse all files" },
  { collapsed: false, label: "Expand all files" },
])(
  "кнопка $label задаёт своё состояние независимо от остальных файлов",
  async ({ collapsed, label }) => {
    const onSetAllCollapsed = vi.fn();
    renderToolbar(false, {
      isCollapseAllDisabled: false,
      collapseAllDisabledReason: null,
      onSetAllCollapsed,
    });
    const button = screen.getByRole("button", { name: label });

    expect(button.hasAttribute("disabled")).toBe(false);
    fireEvent.pointerMove(button, { pointerType: "mouse" });
    expect((await screen.findByRole("tooltip")).textContent).toBe(label);
    fireEvent.click(button);
    expect(onSetAllCollapsed).toHaveBeenCalledWith(collapsed);
  },
);

it.each([
  [1, "файл"],
  [22, "файла"],
  [11, "файлов"],
] as const)(
  "согласует число файлов и переводит действия панели (%i)",
  (filesCount, form) => {
    renderToolbar(
      false,
      { stats: { filesCount, insertions: 1, deletions: 0 } },
      "ru",
    );
    expect(
      screen.getByTestId("git-diff-toolbar-summary").getAttribute("title"),
    ).toBe(`${filesCount} ${form}, +1 -0`);
    screen.getByRole("button", { name: "Фильтр файлов" });
    screen.getByRole("button", { name: "Настройки просмотра изменений" });
  },
);

it("отделяет в селекторе диапазоны от коммитов и делит коммиты по дням", async () => {
  const now = new Date();
  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const earlier = new Date(2020, 4, 6, 9, 30).getTime();
  const onSelectionChange = vi.fn();
  renderToolbar(
    false,
    {
      onSelectionChange,
      selectionValue: "c1",
      selectionOptions: [
        { value: "all", label: "Все изменения" },
        {
          value: "c2",
          label: "Follow-up",
          monoPrefix: "c2",
          authoredAt: today,
        },
        {
          value: "c1",
          label: "Initial change",
          monoPrefix: "c1",
          authoredAt: earlier,
        },
        { value: "mr", label: "Merge request: Totals", monoPrefix: "!12" },
      ],
    },
    "ru",
  );
  const trigger = screen.getByRole("button", { name: /Initial change/ });
  expect(trigger.textContent).toContain("6 мая 2020 г., 9:30");
  fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });

  const todayGroup = await screen.findByRole("group", { name: /^Сегодня, / });
  const earlierGroup = screen.getByRole("group", { name: "6 мая 2020 г." });
  expect(within(todayGroup).getAllByRole("menuitem")).toHaveLength(1);
  within(todayGroup).getByText("1 коммит");
  within(earlierGroup).getByText("9:30");
  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual([
    "Все изменения",
    "!12Merge request: Totals",
    expect.stringContaining("Follow-up"),
    expect.stringContaining("Initial change"),
  ]);

  fireEvent.click(within(todayGroup).getByRole("menuitem"));
  expect(onSelectionChange).toHaveBeenCalledWith("c2");
});
