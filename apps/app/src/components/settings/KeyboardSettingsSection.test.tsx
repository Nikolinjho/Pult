// @vitest-environment jsdom

import { createElement, type ComponentProps } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  defaultAppSettings,
  type AppDefaultKeybindings,
  type AppKeybindingOverrides,
} from "@pult/domain";
import { collectPluginAppRegistrations } from "@pult/plugin-sdk/internal/plugin-app-collector";
import {
  setPluginSlotRegistrations,
  removePluginSlotRegistrations,
} from "@/lib/plugin-slots";
import { LanguageContext } from "@/lib/i18n";
import { KeyboardSettingsSection } from "./KeyboardSettingsSection";

const testState = vi.hoisted(() => {
  const defaultKeybindings = [
    {
      command: "thread.new",
      desktopOnly: false,
      shortcut: {
        key: "o",
        mod: true,
        meta: false,
        control: false,
        alt: false,
        shift: true,
      },
      when: { all: ["mainSurface"], none: ["modalOpen"] },
    },
    {
      command: "thread.new",
      desktopOnly: true,
      shortcut: {
        key: "n",
        mod: true,
        meta: false,
        control: false,
        alt: false,
        shift: false,
      },
      when: { all: ["mainSurface"], none: ["modalOpen"] },
    },
    {
      command: "thread.rename",
      desktopOnly: false,
      shortcut: null,
      when: { all: ["mainSurface"], none: ["modalOpen"] },
    },
    {
      command: "thread.archive",
      desktopOnly: false,
      shortcut: null,
      when: { all: ["mainSurface"], none: ["modalOpen"] },
    },
    {
      command: "thread.jump.1",
      desktopOnly: false,
      shortcut: {
        key: "1",
        mod: false,
        meta: false,
        control: true,
        alt: false,
        shift: false,
      },
      when: {
        all: ["mainSurface", "webSurface", "macPlatform"],
        none: ["modalOpen"],
      },
    },
    {
      command: "thread.jump.1",
      desktopOnly: false,
      shortcut: {
        key: "1",
        mod: true,
        meta: false,
        control: false,
        alt: false,
        shift: true,
      },
      when: {
        all: ["mainSurface", "webSurface"],
        none: ["modalOpen", "macPlatform"],
      },
    },
    {
      command: "thread.jump.1",
      desktopOnly: true,
      shortcut: {
        key: "1",
        mod: true,
        meta: false,
        control: false,
        alt: false,
        shift: false,
      },
      when: { all: ["mainSurface"], none: ["modalOpen"] },
    },
    {
      command: "app.back",
      desktopOnly: false,
      shortcut: {
        key: "Escape",
        mod: false,
        meta: false,
        control: false,
        alt: false,
        shift: false,
      },
      when: { all: ["mainSurface"], none: ["modalOpen"] },
    },
    {
      command: "question.select.1",
      desktopOnly: false,
      shortcut: {
        key: "1",
        mod: false,
        meta: false,
        control: false,
        alt: false,
        shift: false,
      },
      when: {
        all: ["mainSurface", "questionOpen"],
        none: ["modalOpen", "editableFocus"],
      },
    },
  ] as AppDefaultKeybindings;
  return {
    defaultKeybindings,
    generalMutate: vi.fn(),
    initialDefaultKeybindings: defaultKeybindings,
    isDesktop: false,
    keybindingOverrides: [] as AppKeybindingOverrides,
    keyboardPending: false,
    recorderButtonCalls: new Map<string, number>(),
    mutate:
      vi.fn<
        (
          overrides: AppKeybindingOverrides,
          options: { onError(): void },
        ) => void
      >(),
  };
});

vi.mock("@/hooks/queries/system-queries", () => ({
  useSystemConfig: () => ({
    data: {
      defaultKeybindings: testState.defaultKeybindings,
      generalSettings: defaultAppSettings,
      keybindingOverrides: testState.keybindingOverrides,
    },
  }),
}));

vi.mock("@/hooks/mutations/settings-mutations", () => ({
  useUpdateGeneralSettings: () => ({
    isPending: false,
    mutate: testState.generalMutate,
  }),
  useUpdateKeyboardSettings: () => ({
    isPending: testState.keyboardPending,
    mutate: testState.mutate,
  }),
}));

vi.mock("@pult/shared-ui/button", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@pult/shared-ui/button")>();
  return {
    ...actual,
    Button: (props: ComponentProps<typeof actual.Button>) => {
      const label = props["aria-label"];
      if (
        typeof label === "string" &&
        label.startsWith("Record shortcut for ")
      ) {
        testState.recorderButtonCalls.set(
          label,
          (testState.recorderButtonCalls.get(label) ?? 0) + 1,
        );
      }
      return createElement(actual.Button, props);
    },
  };
});

vi.mock("@/lib/pult-desktop", () => ({
  getPultDesktopInfo: () => (testState.isDesktop ? {} : null),
}));

afterEach(() => {
  removePluginSlotRegistrations("test-shortcuts");
  cleanup();
  vi.clearAllMocks();
  testState.mutate.mockReset();
  vi.restoreAllMocks();
  testState.defaultKeybindings = testState.initialDefaultKeybindings;
  testState.isDesktop = false;
  testState.keybindingOverrides = [];
  testState.keyboardPending = false;
  testState.recorderButtonCalls.clear();
});

describe("KeyboardSettingsSection", () => {
  it.each(["Reset shortcut for Open first plugin", "Reset all"])(
    "%s removes an explicit plugin default and restores conflict suppression",
    (resetLabel) => {
      vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux");
      setPluginSlotRegistrations(
        "test-shortcuts",
        collectPluginAppRegistrations({
          __bbPluginApp: true,
          setup(app) {
            for (const id of ["first", "second"]) {
              app.commands.register({
                id,
                title: `Open ${id} plugin`,
                defaultShortcut: { key: "i", mod: true, shift: true },
                run() {},
              });
            }
          },
        }),
      );
      testState.keybindingOverrides = [
        {
          command: "plugin:test-shortcuts/first",
          platform: "linux",
          shortcut: {
            key: "i",
            mod: true,
            meta: false,
            control: false,
            alt: false,
            shift: true,
          },
        },
      ];
      testState.mutate.mockImplementation((overrides) => {
        testState.keybindingOverrides = overrides;
      });
      const { rerender } = render(<KeyboardSettingsSection />);
      expect(
        screen.getByRole("button", {
          name: "Record shortcut for Open first plugin, current shortcut Ctrl + Shift + I",
        }),
      ).toBeTruthy();
      const reset = screen.getByRole("button", { name: resetLabel });
      expect(reset.hasAttribute("disabled")).toBe(false);
      fireEvent.click(reset);
      expect(testState.keybindingOverrides).toEqual([]);
      rerender(<KeyboardSettingsSection />);
      for (const id of ["first", "second"]) {
        expect(
          screen.getByRole("button", {
            name: `Record shortcut for Open ${id} plugin, current shortcut unassigned`,
          }),
        ).toBeTruthy();
      }
      expect(screen.getAllByText(/Default shortcut left unbound/)).toHaveLength(
        2,
      );
    },
  );

  it("resets a shared binding to each surface's defaults while preserving other platforms", () => {
    const platform = vi
      .spyOn(navigator, "platform", "get")
      .mockReturnValue("MacIntel");
    testState.keybindingOverrides = [
      {
        command: "thread.new",
        shortcut: {
          key: "g",
          mod: true,
          meta: false,
          control: false,
          alt: false,
          shift: false,
        },
      },
      { command: "thread.new", platform: "windows", shortcut: null },
    ];
    testState.mutate.mockImplementation((overrides) => {
      testState.keybindingOverrides = overrides;
    });
    render(<KeyboardSettingsSection />);
    fireEvent.click(
      screen.getByRole("button", { name: "Reset shortcut for New thread" }),
    );
    const macWebShortcut = {
      name: "Record shortcut for New thread, current shortcut ⇧ ⌘ O",
    };
    expect(screen.getByRole("button", macWebShortcut)).toBeTruthy();
    cleanup();
    render(<KeyboardSettingsSection />);
    expect(screen.getByRole("button", macWebShortcut)).toBeTruthy();
    cleanup();
    testState.isDesktop = true;
    render(<KeyboardSettingsSection />);
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for New thread, current shortcut ⌘ N",
      }),
    ).toBeTruthy();
    cleanup();
    platform.mockReturnValue("Linux");
    render(<KeyboardSettingsSection />);
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for New thread, current shortcut Ctrl + G",
      }),
    ).toBeTruthy();
    cleanup();
    platform.mockReturnValue("Win32");
    render(<KeyboardSettingsSection />);
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for New thread, current shortcut unassigned",
      }),
    ).toBeTruthy();
  });

  it("keeps UI edits and both reset actions on the current platform", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    const general = {
      command: "thread.new",
      shortcut: {
        key: "g",
        mod: true,
        meta: false,
        control: false,
        alt: false,
        shift: false,
      },
    } as const;
    const mac = {
      command: "thread.new",
      platform: "mac",
      shortcut: null,
    } as const;
    const otherWindows = {
      command: "app.back",
      platform: "windows",
      shortcut: null,
    } as const;
    const sharedRename = { ...general, command: "thread.rename" } as const;
    testState.keybindingOverrides = [sharedRename, general, mac, otherWindows];
    render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: "Record shortcut for New thread, current shortcut Ctrl + G",
    });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "u", ctrlKey: true, shiftKey: true });
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([
      sharedRename,
      general,
      mac,
      otherWindows,
      {
        command: "thread.new",
        platform: "windows",
        shortcut: expect.objectContaining({ key: "u", mod: true, shift: true }),
      },
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Clear shortcut for New thread" }),
    );
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([
      sharedRename,
      general,
      mac,
      otherWindows,
      { command: "thread.new", platform: "windows", shortcut: null },
    ]);
    fireEvent.click(
      screen.getByRole("button", { name: "Reset shortcut for New thread" }),
    );
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([
      sharedRename,
      mac,
      otherWindows,
      { ...general, platform: "linux" },
    ]);
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for New thread, current shortcut Ctrl + Shift + O",
      }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Reset shortcut for New thread" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([
      mac,
      { ...general, platform: "linux" },
      { ...sharedRename, platform: "mac" },
      { ...sharedRename, platform: "linux" },
    ]);
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for Rename thread, current shortcut unassigned",
      }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Reset all" })
        .hasAttribute("disabled"),
    ).toBe(true);
  });

  it("ranks exact labels, label prefixes, label substrings, IDs, and descriptions in order", () => {
    setPluginSlotRegistrations(
      "test-shortcuts",
      collectPluginAppRegistrations({
        __bbPluginApp: true,
        setup(app) {
          for (const [id, title] of [
            ["sidebar-open", "Open navigation"],
            ["tools", "Sidebar tools"],
            ["exact", "Sidebar"],
            ["settings", "Sidebar settings"],
          ]) {
            app.commands.register({ id, title, run() {} });
          }
        },
      }),
    );
    render(<KeyboardSettingsSection />);

    fireEvent.change(
      screen.getByRole("textbox", { name: "Search keyboard shortcuts" }),
      {
        target: { value: "  SiDeBaR  " },
      },
    );

    const labels = screen
      .getAllByRole("button", { name: /^Record shortcut for / })
      .map(
        (recorder) =>
          recorder.getAttribute("aria-label")?.split(", current shortcut")[0],
      );
    expect(labels.slice(0, 6)).toEqual([
      "Record shortcut for Sidebar",
      "Record shortcut for Sidebar tools",
      "Record shortcut for Sidebar settings",
      "Record shortcut for Toggle sidebar",
      "Record shortcut for Open navigation",
      "Record shortcut for Previous thread",
    ]);
  });

  it("finds commands by their shortcut keys and modifiers", () => {
    render(<KeyboardSettingsSection />);
    const search = screen.getByRole("textbox", {
      name: "Search keyboard shortcuts",
    });

    fireEvent.change(search, { target: { value: "escape" } });
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for Back to app, current shortcut Escape",
      }),
    ).toBeDefined();
    expect(
      screen.queryByRole("button", {
        name: /^Record shortcut for New thread,/,
      }),
    ).toBeNull();

    fireEvent.change(search, { target: { value: "ctrl+shift+o" } });
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for New thread, current shortcut Ctrl + Shift + O",
      }),
    ).toBeDefined();

    fireEvent.change(search, { target: { value: "ctrl+shift+u" } });
    expect(
      screen.getByText("No shortcuts match “ctrl+shift+u”."),
    ).toBeDefined();
  });

  it.each([",", "[", "]", "\\", "/", "+"])(
    "finds the literal %s key without matching unrelated modifier shortcuts",
    (key) => {
      testState.keybindingOverrides = [
        {
          command: "thread.new",
          platform: "linux",
          shortcut: {
            key,
            mod: true,
            meta: false,
            control: false,
            alt: false,
            shift: false,
          },
        },
      ];
      render(<KeyboardSettingsSection />);
      const search = screen.getByRole("textbox", {
        name: "Search keyboard shortcuts",
      });

      for (const query of [key, `ctrl+${key}`]) {
        fireEvent.change(search, { target: { value: query } });
        expect(
          screen.getByRole("button", {
            name: /^Record shortcut for New thread,/,
          }),
        ).toBeDefined();
        expect(
          screen.queryByRole("button", {
            name: /^Record shortcut for Open thread 1,/,
          }),
        ).toBeNull();
      }
    },
  );

  it("не оставляет в русском интерфейсе английских фраз, кроме терминов", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux");
    const { container } = render(
      <LanguageContext.Provider value="ru">
        <KeyboardSettingsSection />
      </LanguageContext.Provider>,
    );
    const englishLeftovers = () => {
      const strings = [container.textContent ?? ""];
      for (const element of container.querySelectorAll("*")) {
        for (const node of element.childNodes) {
          if (node.nodeType === Node.TEXT_NODE) {
            strings.push(node.textContent ?? "");
          }
        }
        for (const name of ["aria-label", "placeholder", "title"]) {
          const value = element.getAttribute(name);
          if (value !== null) strings.push(value);
        }
      }
      return strings
        .slice(1)
        .filter((value) =>
          /[a-z]{2,}/iu.test(
            value.replace(
              /\b(Pult|Escape|Enter|Tab|Command|Control|Ctrl|Alt|Shift|Meta|CMD|Workspace|workspace|provider|reasoning|skills)\b/gu,
              "",
            ),
          ),
        );
    };
    expect(englishLeftovers()).toEqual([]);

    const recorder = screen.getByRole("button", {
      name: /^Назначить сочетание для команды «Новый тред»/,
    });
    fireEvent.click(recorder);
    expect(englishLeftovers()).toEqual([]);
    fireEvent.keyDown(recorder, { key: "u" });
    expect(screen.getByRole("alert").className).toContain(
      "text-destructive-text",
    );
    expect(englishLeftovers()).toEqual([]);
    fireEvent.keyDown(recorder, { key: "Escape" });

    fireEvent.change(
      screen.getByRole("textbox", { name: "Поиск сочетаний клавиш" }),
      { target: { value: "New thread" } },
    );
    expect(
      screen.getByRole("button", {
        name: /^Назначить сочетание для команды «Новый тред»/,
      }),
    ).toBeTruthy();
    expect(englishLeftovers()).toEqual([]);
  });

  it("restores category and command order when the search is cleared", () => {
    render(<KeyboardSettingsSection />);
    const originalLabels = screen
      .getAllByRole("button", { name: /^Record shortcut for / })
      .map((recorder) => recorder.getAttribute("aria-label"));
    const originalHeadings = screen
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    const search = screen.getByRole("textbox", {
      name: "Search keyboard shortcuts",
    });

    fireEvent.change(search, { target: { value: "sidebar" } });
    fireEvent.change(search, { target: { value: "  " } });

    expect(
      screen
        .getAllByRole("button", { name: /^Record shortcut for / })
        .map((recorder) => recorder.getAttribute("aria-label")),
    ).toEqual(originalLabels);
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(originalHeadings);
  });

  it("lists commands without defaults and persists bindings under stable plugin IDs", () => {
    setPluginSlotRegistrations(
      "test-shortcuts",
      collectPluginAppRegistrations({
        __bbPluginApp: true,
        setup(app) {
          app.commands.register({
            id: "open",
            title: "Open plugin issue",
            run() {},
          });
        },
      }),
    );
    render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: "Record shortcut for Open plugin issue, current shortcut unassigned",
    });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "i", ctrlKey: true, shiftKey: true });
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([
      {
        command: "plugin:test-shortcuts/open",
        platform: "linux",
        shortcut: expect.objectContaining({ key: "i", mod: true, shift: true }),
      },
    ]);
  });

  it("explains when a plugin default conflicts with a core shortcut", () => {
    setPluginSlotRegistrations(
      "test-shortcuts",
      collectPluginAppRegistrations({
        __bbPluginApp: true,
        setup(app) {
          app.commands.register({
            id: "open",
            title: "Open plugin issue",
            defaultShortcut: { key: "o", mod: true, shift: true },
            run() {},
          });
        },
      }),
    );
    render(<KeyboardSettingsSection />);
    expect(
      screen.getByText(
        /Default shortcut left unbound: also used by New thread/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for Open plugin issue, current shortcut unassigned",
      }),
    ).toBeTruthy();
  });

  it("turns keyboard hints off", () => {
    render(<KeyboardSettingsSection />);

    fireEvent.click(
      screen.getByRole("switch", {
        name: "Show keyboard hints when holding CMD / Control",
      }),
    );

    expect(testState.generalMutate).toHaveBeenCalledWith({
      showKeyboardHints: false,
    });
  });

  it("показывает зажатые модификаторы на Mac и записывает физическую клавишу только после завершения сочетания", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    render(
      <LanguageContext.Provider value="ru">
        <KeyboardSettingsSection />
      </LanguageContext.Provider>,
    );
    const recorder = screen.getByRole("button", {
      name: /^Назначить сочетание для команды «Новый тред»/,
    });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "Meta", metaKey: true });
    expect(recorder.textContent).toBe("⌘");
    fireEvent.keyDown(recorder, {
      key: "Shift",
      metaKey: true,
      shiftKey: true,
    });
    expect(recorder.textContent).toBe("⇧ ⌘");
    expect(screen.getByRole("status").textContent).toContain("Жду клавишу");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.keyUp(recorder, { key: "Shift", metaKey: true });
    expect(recorder.textContent).toBe("⌘");
    fireEvent.keyUp(recorder, { key: "Meta" });
    expect(recorder.textContent).toBe("Нажми клавиши");
    expect(testState.mutate).not.toHaveBeenCalled();

    fireEvent.keyDown(recorder, { key: "Meta", metaKey: true });
    fireEvent.keyDown(recorder, { key: "л", code: "KeyK", metaKey: true });
    expect(testState.mutate).toHaveBeenCalledTimes(1);
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([
      {
        command: "thread.new",
        platform: "mac",
        shortcut: expect.objectContaining({
          key: "k",
          mod: true,
          shift: false,
        }),
      },
    ]);
    expect(recorder.textContent).toBe("⌘ K");
  });

  it("различает ошибку, ожидание клавиши и отмену без сохранения", () => {
    render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: /^Record shortcut for New thread,/,
    });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "a" });
    expect(screen.getByRole("alert").textContent).toContain("Use Command");
    fireEvent.keyDown(recorder, { key: "Control", ctrlKey: true });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.keyDown(recorder, { key: "Alt", ctrlKey: true, altKey: true });
    expect(recorder.textContent).toBe("Ctrl + Alt");
    expect(screen.getByRole("status").textContent).toContain(
      "Waiting for a key",
    );
    fireEvent.keyDown(recorder, {
      key: "Enter",
      ctrlKey: true,
      isComposing: true,
    });
    fireEvent.keyDown(recorder, { key: "Escape", keyCode: 229 });
    fireEvent.keyDown(recorder, { key: "x", ctrlKey: true, repeat: true });
    expect(recorder.textContent).toBe("Ctrl + Alt");
    fireEvent.keyDown(recorder, { key: "Escape" });
    expect(recorder.textContent).toBe("Ctrl + Shift + O");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(recorder);
    expect(recorder.textContent).toBe("Press keys");
    fireEvent.keyDown(recorder, { key: "Dead", altKey: true });
    expect(screen.getByRole("alert").textContent).toContain("non-modifier");
    fireEvent.blur(recorder);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(testState.mutate).not.toHaveBeenCalled();
  });

  it("пропускает Tab и Shift+Tab, отменяет запись при уходе из поля или окна", () => {
    render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: /^Record shortcut for Choose answer 1,/,
    });
    for (const shiftKey of [true, false]) {
      fireEvent.click(recorder);
      if (shiftKey) fireEvent.keyDown(recorder, { key: "Shift", shiftKey });
      expect(fireEvent.keyDown(recorder, { key: "Tab", shiftKey })).toBe(true);
      fireEvent.blur(recorder);
      expect(recorder.getAttribute("aria-pressed")).toBe("false");
    }
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "AltGraph", altKey: true });
    expect(recorder.textContent).toBe("Alt");
    fireEvent.blur(window);
    expect(recorder.textContent).toBe("1");
    expect(testState.mutate).not.toHaveBeenCalled();
  });

  it("очищает выбранные кнопками клавиши без сброса привязки и проверяет конфликт до замены", () => {
    render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: /^Record shortcut for Rename thread,/,
    });
    fireEvent.click(recorder);
    const control = screen.getByRole("button", { name: "Control" });
    fireEvent.click(control);
    expect(recorder.textContent).toBe("Ctrl");
    fireEvent.click(screen.getByRole("button", { name: "Clear keys" }));
    expect(recorder.textContent).toBe("Press keys");
    expect(control.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(control);
    fireEvent.click(screen.getByRole("button", { name: "Shift" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose a key" }));
    fireEvent.click(screen.getByRole("button", { name: "O" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Ctrl + Shift + O");
    expect(alert.textContent).toContain("New thread");
    expect(testState.mutate).not.toHaveBeenCalled();
    fireEvent.click(recorder);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Control" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose a key" }));
    fireEvent.click(screen.getByRole("button", { name: "T" }));
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([
      {
        command: "thread.rename",
        platform: "linux",
        shortcut: expect.objectContaining({
          key: "t",
          mod: true,
          shift: false,
        }),
      },
    ]);
  });

  it("находит команды по русским словам и английским названиям в русских настройках", () => {
    render(
      <LanguageContext.Provider value="ru">
        <KeyboardSettingsSection />
      </LanguageContext.Provider>,
    );
    const input = screen.getByRole("textbox", {
      name: "Поиск сочетаний клавиш",
    });
    for (const [query, title] of [
      ["журнал", "Открыть локальные логи"],
      ["address", "Фокус на адресной строке"],
      ["New thread", "Новый тред"],
    ]) {
      fireEvent.change(input, { target: { value: query } });
      expect(screen.getByText(title)).toBeDefined();
    }
  });

  it("records, clears, and resets a command shortcut", () => {
    render(<KeyboardSettingsSection />);
    const defaults = screen.getByLabelText("Default shortcuts for New thread");
    const webLabel = within(defaults).getByText("Web");
    const webGroup = webLabel.parentElement;
    const webDefault = within(webGroup!).getByText("Ctrl + Shift + O");
    expect(webDefault.tagName).toBe("KBD");
    expect(webDefault.getAttribute("aria-hidden")).toBe("false");
    const desktopLabel = within(defaults).getByText("Desktop");
    const desktopGroup = desktopLabel.parentElement;
    expect(within(desktopGroup!).getByText("Ctrl + N")).toBeDefined();
    expect(within(defaults).queryByText("macOS web")).toBeNull();
    expect(within(defaults).queryByText("Windows/Linux web")).toBeNull();
    const recorder = screen.getByRole("button", {
      name: "Record shortcut for New thread, current shortcut Ctrl + Shift + O",
    });
    const recorderShortcut = within(recorder).getByText("Ctrl + Shift + O");
    expect(recorderShortcut.tagName).toBe("KBD");
    expect(recorderShortcut.getAttribute("aria-hidden")).toBe("true");

    fireEvent.click(recorder);
    expect(screen.getByText("Press keys")).toBeDefined();
    fireEvent.keyDown(recorder, {
      key: "U",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(testState.mutate).toHaveBeenLastCalledWith(
      [
        {
          command: "thread.new",
          platform: "linux",
          shortcut: {
            key: "u",
            mod: true,
            meta: false,
            control: false,
            alt: false,
            shift: true,
          },
        },
      ],
      expect.objectContaining({ onError: expect.any(Function) }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Clear shortcut for New thread",
      }),
    );
    expect(testState.mutate).toHaveBeenLastCalledWith(
      [{ command: "thread.new", shortcut: null, platform: "linux" }],
      expect.objectContaining({ onError: expect.any(Function) }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reset shortcut for New thread",
      }),
    );
    expect(testState.mutate).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it("lets users assign a command that has no default shortcut", () => {
    render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: "Record shortcut for Rename thread, current shortcut unassigned",
    });
    expect(recorder.hasAttribute("disabled")).toBe(false);
    expect(within(recorder).getByText("Unassigned")).toBeDefined();

    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, {
      key: "R",
      ctrlKey: true,
      shiftKey: true,
    });

    expect(testState.mutate).toHaveBeenLastCalledWith(
      [
        {
          command: "thread.rename",
          platform: "linux",
          shortcut: {
            key: "r",
            mod: true,
            meta: false,
            control: false,
            alt: false,
            shift: true,
          },
        },
      ],
      expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it("keeps unaffected shortcut controls stable while saving", () => {
    const { rerender } = render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: /^Record shortcut for New thread,/,
    });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, { key: "U", ctrlKey: true, shiftKey: true });
    const assigned = testState.mutate.mock.lastCall?.[0];
    if (!assigned) throw new Error("Expected shortcut mutation");
    testState.keybindingOverrides = structuredClone(assigned);
    rerender(<KeyboardSettingsSection />);
    testState.recorderButtonCalls.clear();
    testState.keyboardPending = true;
    rerender(<KeyboardSettingsSection />);
    expect(testState.recorderButtonCalls.size).toBe(0);
    expect(recorder.matches(":disabled")).toBe(true);
    expect(
      screen
        .getByRole("button", { name: /^Record shortcut for Search threads/ })
        .closest('[aria-busy="true"]'),
    ).toBeNull();
    testState.keyboardPending = false;
    rerender(<KeyboardSettingsSection />);
    expect(recorder.matches(":disabled")).toBe(false);
    expect(recorder.closest('[aria-busy="true"]')).toBeNull();
  });

  it("asks before replacing a conflicting assignment and supports cancel", () => {
    render(<KeyboardSettingsSection />);
    const newThreadRecorder = screen.getByRole("button", {
      name: "Record shortcut for New thread, current shortcut Ctrl + Shift + O",
    });
    fireEvent.click(newThreadRecorder);
    fireEvent.keyDown(newThreadRecorder, {
      key: "U",
      ctrlKey: true,
      shiftKey: true,
    });

    const jumpRecorder = screen.getByRole("button", {
      name: "Record shortcut for Open thread 1, current shortcut Ctrl + Shift + 1",
    });
    fireEvent.click(jumpRecorder);
    testState.recorderButtonCalls.clear();
    fireEvent.keyDown(jumpRecorder, {
      key: "U",
      ctrlKey: true,
      shiftKey: true,
    });

    expect(screen.getByRole("alert").textContent).toContain("New thread");
    expect(testState.mutate.mock.lastCall?.[0]).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(jumpRecorder);
    fireEvent.keyDown(jumpRecorder, {
      key: "U",
      ctrlKey: true,
      shiftKey: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Replace binding" }));
    expect(testState.mutate.mock.lastCall?.[0]).toEqual(
      expect.arrayContaining([
        { command: "thread.new", shortcut: null, platform: "linux" },
        {
          command: "thread.jump.1",
          platform: "linux",
          shortcut: expect.objectContaining({ key: "u" }),
        },
      ]),
    );
  });

  it("rolls reset-all draft state back when the mutation fails", () => {
    render(<KeyboardSettingsSection />);
    const recorder = screen.getByRole("button", {
      name: "Record shortcut for New thread, current shortcut Ctrl + Shift + O",
    });
    fireEvent.click(recorder);
    fireEvent.keyDown(recorder, {
      key: "U",
      ctrlKey: true,
      shiftKey: true,
    });

    fireEvent.click(screen.getByRole("button", { name: "Reset all" }));
    expect(testState.mutate.mock.lastCall?.[0]).toEqual([]);
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for New thread, current shortcut Ctrl + Shift + O",
      }),
    ).toBeDefined();

    const rollback = testState.mutate.mock.lastCall?.[1].onError;
    if (rollback === undefined) throw new Error("Expected rollback handler");
    act(() => rollback());

    expect(
      screen.getByRole("button", {
        name: "Record shortcut for New thread, current shortcut Ctrl + Shift + U",
      }),
    ).toBeDefined();
  });

  it("shows web and desktop defaults without OS-specific groups", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    render(<KeyboardSettingsSection />);

    const defaults = screen.getByLabelText(
      "Default shortcuts for Open thread 1",
    );
    const webGroup = within(defaults).getByText("Web").parentElement;
    expect(within(webGroup!).getByText("⌃ 1")).toBeDefined();
    const desktopGroup = within(defaults).getByText("Desktop").parentElement;
    expect(within(desktopGroup!).getByText("⌘ 1")).toBeDefined();
    expect(within(defaults).queryByText("macOS web")).toBeNull();
    expect(within(defaults).queryByText("Windows/Linux web")).toBeNull();
    expect(within(defaults).queryByText("Ctrl + Shift + 1")).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for Open thread 1, current shortcut ⌃ 1",
      }),
    ).toBeDefined();
  });

  it("selects the active desktop shortcut from the displayed surface defaults", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    testState.isDesktop = true;
    render(<KeyboardSettingsSection />);

    const defaults = screen.getByLabelText(
      "Default shortcuts for Open thread 1",
    );
    const webGroup = within(defaults).getByText("Web").parentElement;
    expect(within(webGroup!).getByText("⌃ 1")).toBeDefined();
    const desktopGroup = within(defaults).getByText("Desktop").parentElement;
    expect(within(desktopGroup!).getByText("⌘ 1")).toBeDefined();
    expect(
      screen.getByRole("button", {
        name: "Record shortcut for Open thread 1, current shortcut ⌘ 1",
      }),
    ).toBeDefined();
  });

  it("shows one unlabeled default when web and desktop match", () => {
    render(<KeyboardSettingsSection />);

    const defaults = screen.getByLabelText(
      "Default shortcut for Choose answer 1",
    );
    expect(within(defaults).getByText("1")).toBeDefined();
    expect(within(defaults).queryByText("Web")).toBeNull();
    expect(within(defaults).queryByText("Desktop")).toBeNull();
  });
});
