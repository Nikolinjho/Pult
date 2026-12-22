// @vitest-environment jsdom

import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "./alert-dialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "./context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./hover-card";
import { REDUCED_MOTION_FADE_ONLY } from "./motion";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./tooltip";

const surfaces: ReadonlyArray<[string, ReactNode]> = [
  [
    "dropdown",
    <DropdownMenu open>
      <DropdownMenuTrigger>open</DropdownMenuTrigger>
      <DropdownMenuContent data-testid="surface" />
    </DropdownMenu>,
  ],
  [
    "select",
    <Select open>
      <SelectTrigger>open</SelectTrigger>
      <SelectContent data-testid="surface">
        <SelectItem value="one">one</SelectItem>
      </SelectContent>
    </Select>,
  ],
  [
    "tooltip",
    <TooltipProvider>
      <Tooltip open>
        <TooltipTrigger>open</TooltipTrigger>
        <TooltipContent data-testid="surface">hint</TooltipContent>
      </Tooltip>
    </TooltipProvider>,
  ],
  [
    "hover card",
    <HoverCard open>
      <HoverCardTrigger>open</HoverCardTrigger>
      <HoverCardContent data-testid="surface">card</HoverCardContent>
    </HoverCard>,
  ],
  [
    "alert dialog",
    <AlertDialog open>
      <AlertDialogContent data-testid="surface">
        <AlertDialogTitle>title</AlertDialogTitle>
        <AlertDialogDescription>text</AlertDialogDescription>
      </AlertDialogContent>
    </AlertDialog>,
  ],
  [
    "context menu",
    <ContextMenu>
      <ContextMenuTrigger data-testid="context-trigger">
        open
      </ContextMenuTrigger>
      <ContextMenuContent data-testid="surface" />
    </ContextMenu>,
  ],
];

afterEach(cleanup);

describe("всплывающие элементы при уменьшенном движении", () => {
  it.each(surfaces)("%s меняет только прозрачность", (name, node) => {
    const view = render(<>{node}</>);
    if (name === "context menu") {
      fireEvent.contextMenu(view.getByTestId("context-trigger"));
    }
    const surface = document.querySelector('[data-testid="surface"]');
    for (const token of REDUCED_MOTION_FADE_ONLY.split(" ")) {
      expect(surface?.classList.contains(token)).toBe(true);
    }
    expect(surface?.className).not.toContain("motion-reduce:animate-none");
  });
});
