// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultToolTimelineDetail, type TerminalRenderer } from "@pult/domain";
import { GeneralSettingsSection } from "./SettingsView";

afterEach(cleanup);

function renderSection(overrides?: {
  terminalRenderer?: TerminalRenderer;
  onTerminalRendererChange?: (renderer: TerminalRenderer) => void;
  terminalCopyOnSelect?: boolean;
  onTerminalCopyOnSelectChange?: (enabled: boolean) => void;
  generalSettingsDisabled?: boolean;
  managedBranchPrefix?: string;
  onManagedBranchPrefixChange?: (prefix: string) => Promise<void> | void;
}) {
  return render(
    <GeneralSettingsSection
      resumeThreadsAfterRestart={false}
      onResumeThreadsAfterRestartChange={vi.fn()}
      confirmThreadArchive={true}
      onConfirmThreadArchiveChange={vi.fn()}
      keepHistoryAfterContextClear={false}
      onKeepHistoryAfterContextClearChange={vi.fn()}
      toolTimelineDetail={defaultToolTimelineDetail}
      onToolTimelineDetailChange={vi.fn()}
      desktopBrowserAvailable={false}
      generalSettingsDisabled={overrides?.generalSettingsDisabled ?? false}
      terminalRenderer={overrides?.terminalRenderer}
      onTerminalRendererChange={overrides?.onTerminalRendererChange ?? vi.fn()}
      terminalCopyOnSelect={overrides?.terminalCopyOnSelect ?? true}
      onTerminalCopyOnSelectChange={
        overrides?.onTerminalCopyOnSelectChange ?? vi.fn()
      }
      managedBranchPrefix={overrides?.managedBranchPrefix ?? "pult/"}
      navigateToThreadAfterCreate={false}
      onManagedBranchPrefixChange={
        overrides?.onManagedBranchPrefixChange ?? vi.fn()
      }
      onNavigateToThreadAfterCreateChange={vi.fn()}
      onOpenLinksInAppBrowserChange={vi.fn()}
      onReplaySetupGuide={vi.fn()}
      onRewriteLocalhostLinksChange={vi.fn()}
      onSteerActiveThreadOnEnterChange={vi.fn()}
      openLinksInAppBrowser={false}
      rewriteLocalhostLinks={false}
      steerActiveThreadOnEnter={false}
    />,
  );
}

function branchPrefixInput() {
  const input = screen.getByLabelText("New branch prefix");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("New branch prefix control is not an input");
  }
  return input;
}

describe("выбор движка терминала", () => {
  it("показывает сохранённый движок и позволяет вернуться к xterm", () => {
    const onChange = vi.fn();
    renderSection({
      terminalRenderer: "ghostty",
      onTerminalRendererChange: onChange,
    });
    const trigger = screen.getByRole("button", { name: "Terminal renderer" });
    expect(trigger.textContent).toContain("Ghostty (experimental)");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("menuitem", { name: /^xterm\.js/u }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("xterm");
  });

  it("скрывает выбор, когда движок недоступен в клиенте", () => {
    renderSection();
    expect(
      screen.queryByRole("button", { name: "Terminal renderer" }),
    ).toBeNull();
  });
});

describe("terminal copy-on-select setting", () => {
  it("displays the saved value and allows opting out", () => {
    const onChange = vi.fn();
    renderSection({ onTerminalCopyOnSelectChange: onChange });
    const toggle = screen.getByRole("switch", { name: "Copy on select" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(false);
    cleanup();
    renderSection({ terminalCopyOnSelect: false });
    expect(
      screen
        .getByRole("switch", { name: "Copy on select" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("prevents changes while settings are loading or saving", () => {
    const onChange = vi.fn();
    renderSection({
      generalSettingsDisabled: true,
      onTerminalCopyOnSelectChange: onChange,
    });
    fireEvent.click(screen.getByRole("switch", { name: "Copy on select" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("new branch prefix setting", () => {
  it("saves a valid prefix on Enter", () => {
    const onChange = vi.fn();
    renderSection({ onManagedBranchPrefixChange: onChange });
    const input = branchPrefixInput();
    fireEvent.change(input, { target: { value: "sawyer/wt-" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("sawyer/wt-");
  });

  it("saves an empty prefix", () => {
    const onChange = vi.fn();
    renderSection({ onManagedBranchPrefixChange: onChange });
    const input = branchPrefixInput();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("restores the saved value when saving fails", async () => {
    const failedSave = Promise.reject(new Error("write failed"));
    void failedSave.catch(() => undefined);
    const onChange = vi.fn(() => failedSave);
    renderSection({ onManagedBranchPrefixChange: onChange });
    const input = branchPrefixInput();
    fireEvent.change(input, { target: { value: "team/" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(input.value).toBe("pult/"));
  });

  it("refuses an invalid prefix and restores the saved value", () => {
    const onChange = vi.fn();
    renderSection({ onManagedBranchPrefixChange: onChange });
    const input = branchPrefixInput();
    fireEvent.change(input, { target: { value: "bad prefix/" } });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("pult/");
  });

  it("reverts the draft on Escape", () => {
    const onChange = vi.fn();
    renderSection({ onManagedBranchPrefixChange: onChange });
    const input = branchPrefixInput();
    fireEvent.change(input, { target: { value: "sawyer/" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("pult/");
    expect(onChange).not.toHaveBeenCalled();
  });
});
