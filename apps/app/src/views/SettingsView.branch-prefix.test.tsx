// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultToolTimelineDetail, type TerminalRenderer } from "@pult/domain";
import { createDeferredPromise } from "@pult/test-helpers";
import { LanguageContext } from "@/lib/i18n";
import { GeneralSettingsSection } from "./SettingsView";

afterEach(cleanup);

function section(overrides?: {
  terminalRenderer?: TerminalRenderer;
  onTerminalRendererChange?: (renderer: TerminalRenderer) => void;
  terminalCopyOnSelect?: boolean;
  onTerminalCopyOnSelectChange?: (enabled: boolean) => void;
  generalSettingsDisabled?: boolean;
  managedBranchPrefix?: string;
  onManagedBranchPrefixChange?: (prefix: string) => Promise<void> | void;
}) {
  return (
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
      onFollowUpBehaviorChange={vi.fn()}
      openLinksInAppBrowser={false}
      rewriteLocalhostLinks={false}
      followUpBehavior="queue"
    />
  );
}

function renderSection(overrides?: Parameters<typeof section>[0]) {
  return render(section(overrides));
}

function branchPrefixInput() {
  const input = screen.getByLabelText("New branch prefix");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("New branch prefix control is not an input");
  }
  return input;
}

it.each([
  ["en", "Option 1 when", "Option 1 amount", "Remove option 1"],
  [
    "ru",
    "Вариант 1, когда напомнить",
    "Вариант 1, длительность",
    "Удалить вариант 1",
  ],
] as const)(
  "называет элементы отсрочки на языке интерфейса и показывает дату без обрезки (%s)",
  (language, when, amount, remove) => {
    render(
      <LanguageContext.Provider value={language}>
        {section()}
      </LanguageContext.Provider>,
    );
    const picker = screen.getByRole("combobox", { name: when });
    const row = picker.closest("[data-snooze-preset-row]");
    expect(screen.getByRole("spinbutton", { name: amount })).toBeDefined();
    expect(screen.getByRole("button", { name: remove })).toBeDefined();
    expect(
      row?.querySelector("span.tabular-nums")?.classList.contains("truncate"),
    ).toBe(false);
    const body = row?.closest("section")?.lastElementChild;
    expect(body?.classList.contains("border")).toBe(false);
  },
);

describe("выбор движка терминала", () => {
  it("показывает сохранённый движок и позволяет вернуться к xterm", () => {
    const onChange = vi.fn();
    renderSection({
      terminalRenderer: "ghostty",
      onTerminalRendererChange: onChange,
    });
    const trigger = screen.getByRole("button", {
      name: /^Terminal renderer: /u,
    });
    expect(trigger.textContent).toContain("Ghostty (experimental)");
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^xterm\.js/u }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("xterm");
  });

  it("скрывает выбор, когда движок недоступен в клиенте", () => {
    renderSection();
    expect(
      screen.queryByRole("button", { name: /^Terminal renderer: /u }),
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

  it("не теряет новый префикс при откате кэша и повторяет сохранение с текущим текстом", async () => {
    const first = createDeferredPromise<void>();
    const onChange = vi.fn().mockReturnValueOnce(first.promise);
    const renderPrefix = (managedBranchPrefix: string) =>
      section({ managedBranchPrefix, onManagedBranchPrefixChange: onChange });
    const { rerender } = render(renderPrefix("start/"));
    const input = branchPrefixInput();
    fireEvent.change(input, { target: { value: "feat/" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("feat/");
    rerender(renderPrefix("feat/"));
    fireEvent.change(input, { target: { value: "fix/new/" } });
    rerender(renderPrefix("start/"));
    expect(input.value).toBe("fix/new/");

    first.reject(new Error("503"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Could not save this setting.");
    expect(input.getAttribute("aria-describedby")).toBe(alert.id);
    expect(input.value).toBe("fix/new/");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onChange).toHaveBeenNthCalledWith(2, "fix/new/");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    rerender(renderPrefix("fix/new/"));
    rerender(renderPrefix("next/"));
    expect(input.value).toBe("next/");
  });

  it("даёт перейти к кнопке повтора с клавиатуры без повторной отправки при потере фокуса", async () => {
    const onChange = vi.fn().mockRejectedValueOnce(new Error("503"));
    render(
      <LanguageContext.Provider value="ru">
        {section({ onManagedBranchPrefixChange: onChange })}
      </LanguageContext.Provider>,
    );
    const input = screen.getByRole("textbox", { name: "Префикс новых веток" });
    fireEvent.change(input, { target: { value: "next/" } });
    fireEvent.keyDown(input, { key: "Enter" });
    const retry = await screen.findByRole("button", { name: "Повторить" });
    fireEvent.blur(input, { relatedTarget: retry });
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    expect(onChange).toHaveBeenNthCalledWith(2, "next/");
  });

  it("сохраняет черновик префикса после ошибки до отмены по Escape", async () => {
    const onChange = vi.fn().mockRejectedValue(new Error("503"));
    renderSection({
      managedBranchPrefix: "start/",
      onManagedBranchPrefixChange: onChange,
    });
    const input = branchPrefixInput();
    fireEvent.change(input, { target: { value: "team/" } });
    fireEvent.blur(input);
    await screen.findByRole("alert");
    expect(input.value).toBe("team/");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("start/");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("игнорирует ошибку первого запроса после успешного сохранения следующего префикса", async () => {
    const first = createDeferredPromise<void>();
    const onChange = vi.fn().mockReturnValueOnce(first.promise);
    renderSection({ onManagedBranchPrefixChange: onChange });
    const input = branchPrefixInput();
    for (const value of ["feat/", "fix/"]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: "Enter" });
    }
    await act(async () => first.reject(new Error("503")));
    expect(onChange).toHaveBeenNthCalledWith(2, "fix/");
    expect(input.value).toBe("fix/");
    expect(screen.queryByRole("alert")).toBeNull();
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
