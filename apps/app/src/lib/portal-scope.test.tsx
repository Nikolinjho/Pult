// @vitest-environment jsdom

import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PluginContext } from "@/components/plugin/plugin-context";
import { Dialog, DialogContent, DialogTitle } from "@pult/shared-ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@pult/shared-ui/select";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@pult/shared-ui/context-menu";
import { ImageLightbox } from "@/components/ui/image-lightbox";

function inPluginScope(children: ReactNode) {
  return (
    <PluginContext.Provider value="test-plugin">
      {children}
    </PluginContext.Provider>
  );
}

function openDialog() {
  return (
    <Dialog open>
      <DialogContent>
        <DialogTitle>hi</DialogTitle>
      </DialogContent>
    </Dialog>
  );
}

afterEach(cleanup);

describe("usePortalScopeProps", () => {
  it("stamps portaled dialog content + overlay inside a plugin slot", () => {
    const { baseElement } = render(inPluginScope(openDialog()));

    const content = baseElement.querySelector('[role="dialog"]');
    expect(content).not.toBeNull();
    expect(content!.getAttribute("data-pult-portaled-overlay")).toBe("");
    expect(content!.getAttribute("data-pult-plugin-root")).toBe("");

    const scoped = baseElement.querySelectorAll("[data-pult-plugin-root]");
    expect(scoped.length).toBe(2);
    for (const root of scoped) {
      expect(root.getAttribute("data-pult-plugin")).toBe("test-plugin");
      expect(root.getAttribute("data-pult-plugin-scope-test-plugin")).toBe("");
    }
    expect(
      baseElement.querySelectorAll("[data-pult-portaled-overlay]").length,
    ).toBe(2);
  });

  it("keeps a nested plugin portal owned by its nearest React context", () => {
    const { baseElement } = render(
      <PluginContext.Provider value="outer-plugin">
        <div data-pult-plugin="outer-plugin" data-pult-plugin-root="">
          <PluginContext.Provider value="inner-plugin">
            {openDialog()}
          </PluginContext.Provider>
        </div>
      </PluginContext.Provider>,
    );

    const dialog = baseElement.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute("data-pult-plugin")).toBe("inner-plugin");
    expect(dialog?.closest('[data-pult-plugin="outer-plugin"]')).toBeNull();
    const portals = baseElement.querySelectorAll("[data-pult-portaled-overlay]");
    expect(portals).toHaveLength(2);
    for (const portal of portals) {
      expect(portal.getAttribute("data-pult-plugin")).toBe("inner-plugin");
      expect(portal.hasAttribute("data-pult-plugin-scope-inner-plugin")).toBe(
        true,
      );
      expect(portal.hasAttribute("data-pult-plugin-scope-outer-plugin")).toBe(
        false,
      );
    }
  });

  it("leaves host-tree dialogs unscoped so plugin CSS cannot match them", () => {
    const { baseElement } = render(openDialog());

    const content = baseElement.querySelector('[role="dialog"]');
    expect(content).not.toBeNull();
    expect(content!.hasAttribute("data-pult-plugin-root")).toBe(false);
    expect(content!.getAttribute("data-pult-portaled-overlay")).toBe("");
    expect(baseElement.querySelectorAll("[data-pult-plugin-root]").length).toBe(
      0,
    );
  });

  it("stamps tooltip content (inline-hook variant) inside a plugin slot", () => {
    const { baseElement } = render(
      inPluginScope(
        <TooltipProvider>
          <Tooltip open>
            <TooltipTrigger>trigger</TooltipTrigger>
            <TooltipContent>tip</TooltipContent>
          </Tooltip>
        </TooltipProvider>,
      ),
    );

    const tip = baseElement.querySelector(
      '[data-pult-plugin-root][role="tooltip"], [role="tooltip"]',
    );
    expect(tip).not.toBeNull();
    const scopedTip = baseElement.querySelector("[data-pult-plugin-root]");
    expect(scopedTip).not.toBeNull();
    expect(scopedTip!.getAttribute("data-pult-plugin")).toBe("test-plugin");
    expect(scopedTip!.getAttribute("data-pult-portaled-overlay")).toBe("");
  });

  it("stamps select content so native drag regions cannot swallow options", () => {
    const { baseElement } = render(
      <Select open value="one">
        <SelectTrigger aria-label="Example select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
        </SelectContent>
      </Select>,
    );

    expect(
      baseElement
        .querySelector('[role="listbox"]')
        ?.getAttribute("data-pult-portaled-overlay"),
    ).toBe("");
  });

  it("stamps context menu content after a real context-menu gesture", () => {
    const { baseElement } = render(
      <ContextMenu>
        <ContextMenuTrigger>Context target</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Action</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    fireEvent.contextMenu(screen.getByText("Context target"));

    const menu = baseElement.querySelector('[role="menu"]');
    expect(menu?.getAttribute("data-pult-portaled-overlay")).toBe("");
    expect(menu?.classList.contains("z-[70]")).toBe(true);
  });

  it.each([
    ["inside a plugin slot", true],
    ["in the host tree", false],
  ])("scopes the image lightbox portal %s by plugin id", (_case, inPlugin) => {
    const lightbox = (
      <ImageLightbox
        imageSrc="/image.png"
        imageAlt="Image"
        title="Image preview"
        onClose={() => {}}
      />
    );
    render(inPlugin ? inPluginScope(lightbox) : lightbox);

    const dialog = screen.getByRole("dialog", { name: "Image preview" });
    expect(dialog.getAttribute("data-pult-portaled-overlay")).toBe("");
    expect(dialog.getAttribute("data-pult-plugin")).toBe(
      inPlugin ? "test-plugin" : null,
    );
    expect(dialog.hasAttribute("data-pult-plugin-root")).toBe(inPlugin);
  });
});
