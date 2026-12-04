// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThreadToastDescription } from "./ThreadToastDescription";

afterEach(() => {
  cleanup();
});

describe("ThreadToastDescription", () => {
  it("keeps the full linked title and child count accessible behind compact copy", () => {
    const onOpenThread = vi.fn();

    render(
      <ThreadToastDescription
        threadCount={3}
        onOpenThread={onOpenThread}
        threadTitle="Investigate provider timeouts"
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Investigate provider timeouts" }),
    );

    expect(onOpenThread).toHaveBeenCalledOnce();
    expect(screen.getByText("+2").getAttribute("aria-hidden")).not.toBeNull();
    expect(screen.getByText("and 2 child threads")).toBeDefined();
  });

  it("показывает название удалённого треда без ссылки на него", () => {
    render(
      <ThreadToastDescription
        threadCount={1}
        onOpenThread={null}
        threadTitle="Tidy release notes"
      />,
    );

    expect(screen.getByText("Tidy release notes")).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/\+\d/)).toBeNull();
  });
});
