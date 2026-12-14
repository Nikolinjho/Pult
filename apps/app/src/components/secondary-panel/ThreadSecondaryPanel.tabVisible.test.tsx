// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Panel, PanelGroup } from "react-resizable-panels";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import {
  createGitDiffFixedPanelTab,
  createPluginFixedPanelTab,
  createThreadInfoFixedPanelTab,
  createWorkspaceFilePreviewFixedPanelTab,
  type SecondaryFixedPanelTab,
} from "@/lib/fixed-panel-tabs-state";
import { CORE_PLUGIN_ID } from "@pult/domain";
import { createQueryClientTestHarness } from "@/test/queryClientTestHarness";
import { ThreadSecondaryPanel } from "./ThreadSecondaryPanel";
import { FilePreviewHeaderFrame } from "./FilePreviewChrome";
import { useTabVisible } from "./tab-visibility";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const noop = () => {};
let mounts = 0;

function VisibilityProbe({ name }: { name: string }) {
  const visible = useTabVisible();
  useEffect(() => {
    mounts += 1;
  }, []);
  return <output data-testid={name}>{String(visible)}</output>;
}

function fixedTab(
  tab: ReturnType<typeof createPluginFixedPanelTab>,
  name: string,
) {
  return {
    ariaLabel: `Show ${name}`,
    label: name,
    contentFillsRegion: true,
    renderContent: () => <VisibilityProbe name={name} />,
    leadingVisual: null,
    onSelect: noop,
    tab,
    title: name,
  };
}

const info = fixedTab(createThreadInfoFixedPanelTab(), "info");
const diff = fixedTab(createGitDiffFixedPanelTab(), "diff");
const files = fixedTab(
  createPluginFixedPanelTab({ pluginId: CORE_PLUGIN_ID, tabId: "files" }),
  "files",
);
const preview = createWorkspaceFilePreviewFixedPanelTab({
  environmentId: "env_sample",
  projectId: "proj_sample",
  tab: {
    lineRange: null,
    path: "src/catalog.ts",
    source: { kind: "working-tree" },
    statusLabel: null,
  },
});
const { wrapper: Wrapper } = createQueryClientTestHarness();

function panel(
  activeTab: SecondaryFixedPanelTab,
  isOpen: boolean,
  onSelectDiff = noop,
  onSelectFiles = noop,
) {
  return (
    <Wrapper>
      <TooltipProvider>
        <PanelGroup direction="horizontal">
          <Panel id="main" order={1}>
            main
          </Panel>
          <ThreadSecondaryPanel
            activeTab={activeTab}
            fixedTabs={[
              info,
              { ...diff, onSelect: onSelectDiff },
              { ...files, onSelect: onSelectFiles },
            ]}
            tabs={
              activeTab === preview
                ? [
                    {
                      tab: preview,
                      label: preview.path,
                      statusLabel: null,
                      leadingVisual: null,
                      onClose: noop,
                      onSelect: noop,
                      renderContent: () => (
                        <FilePreviewHeaderFrame>
                          {preview.path}
                        </FilePreviewHeaderFrame>
                      ),
                    },
                  ]
                : []
            }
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
        </PanelGroup>
      </TooltipProvider>
    </Wrapper>
  );
}

it("reports the selected tab visible only while the panel is open, keeping it mounted when closed", () => {
  mounts = 0;
  const view = render(panel(diff.tab, true));
  expect(screen.getByTestId("diff").textContent).toBe("true");
  expect(screen.queryByTestId("info")).toBeNull();

  view.rerender(panel(diff.tab, false));
  expect(screen.getByTestId("diff").textContent).toBe("false");
  expect(mounts).toBe(1);

  view.rerender(panel(info.tab, true));
  expect(screen.getByTestId("info").textContent).toBe("true");
  expect(screen.queryByTestId("diff")).toBeNull();
});

it("возвращается из файла в прежний diff, сохраняя его состояние", () => {
  mounts = 0;
  const onSelectFiles = vi.fn();
  const onSelectDiff = () =>
    view.rerender(panel(diff.tab, true, onSelectDiff, onSelectFiles));
  const view = render(panel(diff.tab, true, onSelectDiff, onSelectFiles));

  view.rerender(panel(preview, true, onSelectDiff, onSelectFiles));
  expect(screen.getByTestId("diff").textContent).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));

  expect(screen.getByTestId("diff").textContent).toBe("true");
  expect(mounts).toBe(1);
  expect(onSelectFiles).not.toHaveBeenCalled();
});
