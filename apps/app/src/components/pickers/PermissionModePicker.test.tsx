// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PermissionModePicker } from "./PermissionModePicker";
import { expectNonmodalPicker } from "@/test/nonmodal-picker";

const permissionOptions = [
  { value: "accept-edits", label: "Accept Edits" },
  { value: "auto", label: "Approve for me" },
  { value: "full", label: "Full Access", tone: "warning" },
] as const;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PermissionModePicker", () => {
  it("keeps the page interactive and closes when focus leaves", async () => {
    render(
      <PermissionModePicker
        value="auto"
        options={permissionOptions}
        onChange={vi.fn()}
        supported
      />,
    );
    const trigger = screen.getByRole("button", {
      name: "Permission mode: Approve for me",
    });
    await expectNonmodalPicker({
      trigger,
      open: () => fireEvent.keyDown(trigger, { key: "Enter" }),
      content: () => screen.queryByRole("menu"),
    });
  });

  it.each([
    ["мышью", (item: HTMLElement) => fireEvent.click(item)],
    [
      "клавиатурой",
      (item: HTMLElement) => fireEvent.keyDown(item, { key: "Enter" }),
    ],
  ])("отмечает выбранный режим и выбирает другой %s", async (_, select) => {
    const onChange = vi.fn();
    render(
      <PermissionModePicker
        value="auto"
        options={permissionOptions}
        onChange={onChange}
        supported
      />,
    );
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Permission mode: Approve for me" }),
      { key: "Enter" },
    );

    const selected = await screen.findByRole("menuitemradio", {
      name: "Approve for me",
    });
    expect(selected.getAttribute("aria-checked")).toBe("true");
    const other = screen.getByRole("menuitemradio", { name: "Accept Edits" });
    expect(other.getAttribute("aria-checked")).toBe("false");

    select(other);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("accept-edits");
  });

  it("can show an effective display override without changing the selected value", () => {
    const onChange = vi.fn();
    render(
      <PermissionModePicker
        value="full"
        options={permissionOptions}
        onChange={onChange}
        supported
        displayOverride={{
          label: "Plan Mode",
          compactLabel: "Plan",
          description:
            "Claude Code will plan without normal full-access execution.",
        }}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: "Permission mode: Plan Mode",
    });
    expect(trigger.textContent).toContain("Plan Mode");
    expect(trigger.textContent).not.toContain("Full Access");
  });
});
