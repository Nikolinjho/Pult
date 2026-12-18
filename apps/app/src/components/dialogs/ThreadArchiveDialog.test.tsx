// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { makeThread } from "@pult/test-helpers/domain-fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompactViewportOverrideProvider } from "@pult/shared-ui/hooks/use-compact-viewport";
import { ThreadDeleteDialog } from "./ThreadDeleteDialog";
import { ThreadArchiveDialog } from "./ThreadArchiveDialog";

afterEach(() => {
  cleanup();
});

function renderDialog({
  childThreadCount = 1,
  stopsRunningWork = false,
  pending = false,
}: {
  pending?: boolean;
  childThreadCount?: number;
  stopsRunningWork?: boolean;
} = {}) {
  const onArchive = vi.fn();
  const onOpenChange = vi.fn();
  const thread = makeThread({ status: "idle" });
  const view = render(
    <ThreadArchiveDialog
      target={{ threads: [thread], childThreadCount, stopsRunningWork }}
      pending={pending}
      onOpenChange={onOpenChange}
      onArchive={onArchive}
    />,
  );
  return { onArchive, onOpenChange, thread, view };
}

describe.each([false, true])(
  "подтверждение действий с тредом, узкий экран — %s",
  (compact) => {
    it.each(["Archive", "Delete thread"])(
      "при открытии и повторном вызове фокусирует кнопку %s для Enter",
      async (label) => {
        const target = {
          threads: [makeThread({ status: "idle" })],
          childThreadCount: 1,
          stopsRunningWork: false,
        };
        const confirm = vi.fn();
        const onOpenChange = vi.fn();
        function dialog(open: boolean) {
          const props = {
            target: open ? target : null,
            pending: false,
            onOpenChange,
          };
          return (
            <CompactViewportOverrideProvider isCompactViewport={compact}>
              {label === "Archive" ? (
                <ThreadArchiveDialog {...props} onArchive={confirm} />
              ) : (
                <ThreadDeleteDialog {...props} onDelete={confirm} />
              )}
            </CompactViewportOverrideProvider>
          );
        }
        const view = render(dialog(true));
        const button = await screen.findByRole("button", { name: label });
        expect(document.activeElement).toBe(button);
        fireEvent.keyDown(button, { key: "Escape" });
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(confirm).not.toHaveBeenCalled();

        view.rerender(dialog(false));
        await waitFor(() => expect(button.isConnected).toBe(false));
        view.rerender(dialog(true));
        const next = await screen.findByRole("button", { name: label });
        expect(document.activeElement).toBe(next);
        fireEvent.click(next);
        expect(confirm).toHaveBeenCalledExactlyOnceWith(target);
      },
    );
  },
);

describe("ThreadArchiveDialog", () => {
  it("announces the cascade with singular and plural child counts", () => {
    const { view } = renderDialog({ childThreadCount: 1 });
    expect(screen.getByRole("dialog").textContent).toContain(
      "Its 1 child thread will be archived too.",
    );
    expect(screen.getByText("1 child thread").className).toContain(
      "font-semibold",
    );

    view.unmount();
    renderDialog({ childThreadCount: 3 });
    expect(screen.getByRole("dialog").textContent).toContain(
      "Its 3 child threads will be archived too.",
    );
  });

  it("names the single thread in the title and action", () => {
    renderDialog({ childThreadCount: 3 });

    expect(
      screen.getByRole("heading", { name: "Archive thread?" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Archive" })).toBeTruthy();
  });

  it("warns when the archive will stop work beyond the selected idle thread", () => {
    renderDialog({ stopsRunningWork: true });
    expect(screen.getByText(/This will stop current work\./)).toBeTruthy();
  });

  it("omits the active-work warning for an idle thread", () => {
    renderDialog();
    expect(screen.queryByText(/This will stop current work\./)).toBeNull();
  });

  it("cancels with Escape without archiving", () => {
    const { onArchive, onOpenChange } = renderDialog();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onArchive).not.toHaveBeenCalled();
  });

  it("ignores confirmation while archiving is pending", () => {
    const { onArchive } = renderDialog({ pending: true });
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(onArchive).not.toHaveBeenCalled();
  });

  it("archives only when confirmation is accepted", () => {
    const { onArchive, onOpenChange, thread } = renderDialog({
      childThreadCount: 2,
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onArchive).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(onArchive).toHaveBeenCalledWith({
      threads: [thread],
      childThreadCount: 2,
      stopsRunningWork: false,
    });
  });
});
