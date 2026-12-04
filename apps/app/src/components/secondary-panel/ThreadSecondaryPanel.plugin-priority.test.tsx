// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CORE_PLUGIN_ID } from "@pult/domain";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import {
  createPluginPanelFixedPanelTab,
  createPluginFixedPanelTab,
  createThreadInfoFixedPanelTab,
  type SecondaryFixedPanelTab,
} from "@/lib/fixed-panel-tabs-state";
import {
  markPluginFrontendBootStarted,
  markPluginFrontendsSettled,
  resetPluginFrontendBootStateForTest,
} from "@/lib/plugin-frontend-boot-state";
import { frontendPriorityPluginIds } from "@/lib/plugin-surface-providers";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { ThreadSecondaryPanel } from "./ThreadSecondaryPanel";
import { FilePreviewHeaderFrame } from "./FilePreviewChrome";
import { buildFileOpenerPanelTab } from "@/components/plugin/file-opener-tabs";

const noop = () => {};
const THREAD_PATH = "/projects/proj_1/threads/thr_1";
const sideChatTab = createPluginPanelFixedPanelTab({
  pluginId: "side-chat",
  actionId: "open",
  paramsJson: null,
  title: "Side chat",
});
const infoFixedTab = createThreadInfoFixedPanelTab();

afterEach(() => {
  cleanup();
  resetPluginFrontendBootStateForTest();
  window.localStorage.clear();
});

function renderPanel(showFiles = noop) {
  const { wrapper: Wrapper } = createQueryClientTestHarness();
  const file = buildFileOpenerPanelTab(
    { pluginId: "reader", id: "open" },
    {
      path: "note.md",
      source: {
        kind: "thread-storage",
        environmentId: null,
        projectId: null,
        threadId: "thread",
      },
    },
    {
      kind: "thread-storage-file-preview",
      environmentId: null,
      threadId: "thread",
      tab: { path: "note.md", lineRange: null },
    },
  );
  const panel = (activeTab: SecondaryFixedPanelTab, isOpen: boolean) => (
    <Wrapper>
      <TooltipProvider>
        <ThreadSecondaryPanel
          activeTab={activeTab}
          fixedTabs={[
            {
              ariaLabel: "Show thread info panel",
              label: "Info",
              leadingVisual: null,
              onSelect: noop,
              tab: infoFixedTab,
              title: "Thread info",
            },
            {
              ariaLabel: "Show files",
              label: "Files",
              leadingVisual: null,
              onSelect: showFiles,
              tab: createPluginFixedPanelTab({
                pluginId: CORE_PLUGIN_ID,
                tabId: "files",
              }),
              title: "Files",
            },
          ]}
          tabs={[
            {
              label: "Side chat",
              leadingVisual: null,
              onClose: noop,
              onSelect: noop,
              renderContent: () => null,
              statusLabel: null,
              tab: sideChatTab,
            },
            {
              label: "note.md",
              leadingVisual: null,
              onClose: noop,
              onSelect: noop,
              renderContent: () => (
                <FilePreviewHeaderFrame>note.md</FilePreviewHeaderFrame>
              ),
              statusLabel: null,
              tab: file,
            },
          ]}
          isConversationCollapsed={false}
          isOpen={isOpen}
          metadataContent={null}
          onClose={noop}
          onCollapse={noop}
          onTabReorder={noop}
          onOpenNewTab={noop}
          onPanelFocus={noop}
          onToggleConversationCollapse={noop}
          renderAsDrawer
        />
      </TooltipProvider>
    </Wrapper>
  );
  const view = render(panel(sideChatTab, true));
  return {
    file,
    show: (activeTab: SecondaryFixedPanelTab, isOpen: boolean) =>
      view.rerender(panel(activeTab, isOpen)),
  };
}

describe("ThreadSecondaryPanel plugin frontend priority", () => {
  it("loads the open tab's plugin first on the next boot, and stops once the tab is closed or core", () => {
    const view = renderPanel();
    expect(frontendPriorityPluginIds(THREAD_PATH)).toContain("side-chat");

    markPluginFrontendBootStarted();
    view.show(sideChatTab, false);
    expect(frontendPriorityPluginIds(THREAD_PATH)).toContain("side-chat");

    act(() => markPluginFrontendsSettled());
    expect(frontendPriorityPluginIds(THREAD_PATH)).not.toContain("side-chat");

    view.show(sideChatTab, true);
    expect(frontendPriorityPluginIds(THREAD_PATH)).toContain("side-chat");

    view.show(infoFixedTab, true);
    expect(frontendPriorityPluginIds(THREAD_PATH)).toEqual([
      "pult--composer",
      "thread-list",
      "navigation",
    ]);
  });
});

it("показывает один переход к дереву для плагина со встроенным просмотрщиком и скрывает его на других вкладках", () => {
  const showFiles = vi.fn();
  const view = renderPanel(showFiles);
  expect(screen.queryByRole("button", { name: /^Back/ })).toBeNull();
  view.show(view.file, true);
  fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
  expect(showFiles).toHaveBeenCalledOnce();
  view.show(infoFixedTab, true);
  expect(screen.queryByRole("button", { name: /^Back/ })).toBeNull();
});
