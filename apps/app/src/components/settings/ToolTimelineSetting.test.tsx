// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultToolTimelineDetail } from "@pult/domain";
import { ToolTimelineSetting } from "./ToolTimelineSetting";

afterEach(() => {
  cleanup();
});

describe("ToolTimelineSetting", () => {
  it("показывает строку с сегментами для каждого вида инструментов", () => {
    render(
      <ToolTimelineSetting
        value={defaultToolTimelineDetail}
        disabled={false}
        onChange={vi.fn()}
      />,
    );
    for (const label of [
      "File reads",
      "Searches",
      "Shell commands",
      "File edits",
      "Web fetch and search",
      "MCP and other tools",
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
      expect(
        screen.getByRole("radio", { name: `${label}: Hidden` }),
      ).toBeTruthy();
    }
    expect(screen.getAllByRole("radio")).toHaveLength(24);
    expect(
      screen
        .getByRole("radio", { name: "Shell commands: Summary" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("меняет уровень только выбранного вида", () => {
    const onChange = vi.fn();
    render(
      <ToolTimelineSetting
        value={defaultToolTimelineDetail}
        disabled={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "File reads: Hidden" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...defaultToolTimelineDetail,
      fileReads: "hidden",
    });
  });

  it("не вызывает изменение при повторном выборе текущего уровня", () => {
    const onChange = vi.fn();
    render(
      <ToolTimelineSetting
        value={defaultToolTimelineDetail}
        disabled={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Shell commands: Summary" }),
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});
