// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { Profiler } from "react";
import { appToast } from "@/components/ui/app-toast";
import { LanguageContext } from "@/lib/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  resetPluginLogoStoreForTest,
  setPluginLogoUrls,
} from "@/lib/plugin-logos";
import { COMPACT_VIEWPORT_QUERY } from "@pult/shared-ui/hooks/use-compact-viewport";
import { POINTER_COARSE_QUERY } from "@pult/shared-ui/hooks/use-pointer-coarse";
import {
  findMessageActionTooltipCollisionBoundary,
  MessageActionBar,
} from "./MessageActionBar";

const TIMESTAMP = Date.UTC(2026, 8, 30, 16, 5);

afterEach(() => {
  cleanup();
  resetPluginLogoStoreForTest();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function installControlledResizeObserver() {
  const observations: { callback: ResizeObserverCallback; node: Element }[] =
    [];
  class ControlledResizeObserver {
    readonly #callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback;
    }
    observe(node: Element) {
      observations.push({ callback: this.#callback, node });
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ControlledResizeObserver);
  return {
    reportWidth(width: number) {
      act(() => {
        for (const { callback, node } of observations) {
          callback(
            [
              {
                target: node,
                contentRect: { width, height: 20 },
              } as unknown as ResizeObserverEntry,
            ],
            undefined as unknown as ResizeObserver,
          );
        }
      });
    },
  };
}

function mockMobileCoarsePointer() {
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches: query === COMPACT_VIEWPORT_QUERY || query === POINTER_COARSE_QUERY,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

function openDesktopMenu(name = "Message actions") {
  fireEvent.pointerDown(
    screen.getByRole("button", { name }),
  );
  return screen.getByRole("menu");
}

describe("Копирование сообщения", () => {
  it.each([
    {
      language: "en",
      label: "Copy message",
      partial: "Text only",
      full: "Copied",
    },
    {
      language: "ru",
      label: "Скопировать сообщение",
      partial: "Только текст",
      full: "Скопировано",
    },
  ] as const)(
    "отличает текст без изображения от полного результата и возвращает кнопку в исходное состояние ($language)",
    async ({ language, label, partial, full }) => {
      vi.useFakeTimers();
      if (language === "ru") mockMobileCoarsePointer();
      const success = vi.spyOn(appToast, "success").mockReturnValue("feedback");
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      render(
        <LanguageContext.Provider value={language}>
          <MessageActionBar
            timestamp={TIMESTAMP}
            messageText="Report"
            copyImageUrl="/report.png"
            alignment="start"
            mobileActionDisplay="inline"
          />
        </LanguageContext.Provider>,
      );

      const button = screen.getByRole("button", { name: label });
      await act(async () => {
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(writeText).toHaveBeenCalledExactlyOnceWith("Report");
      expect(success).toHaveBeenCalledWith(
        language === "ru"
          ? "Текст скопирован. Изображение скопировать не удалось."
          : "Copied text; image could not be copied",
      );
      expect(screen.getByRole("button", { name: partial })).toBe(button);
      expect(button.textContent).toBe(partial);
      expect(button.querySelector('[data-icon="Check"]')).toBeNull();
      act(() => vi.advanceTimersByTime(2000));
      expect(screen.getByRole("button", { name: label })).toBe(button);
      expect(button.textContent).toBe("");

      const write = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("navigator", { clipboard: { write, writeText } });
      vi.stubGlobal("ClipboardItem", class {});
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response("data", {
            headers: { "Content-Type": "image/png" },
          }),
        ),
      );
      await act(async () => {
        fireEvent.click(button);
      });
      expect(write).toHaveBeenCalledOnce();
      expect(writeText).toHaveBeenCalledOnce();
      expect(button.textContent).toBe(full);
      expect(button.querySelector('[data-icon="Check"]')).not.toBeNull();
      act(() => vi.advanceTimersByTime(2000));
      expect(screen.getByRole("button", { name: label })).toBe(button);
    },
  );

  it("оставляет кнопку доступной для повтора после ошибки и не показывает ложный успех", async () => {
    const error = vi.spyOn(appToast, "error").mockReturnValue("feedback");
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(
      <MessageActionBar
        timestamp={TIMESTAMP}
        messageText="Report"
        copyImageUrl="https://["
        alignment="end"
        mobileActionDisplay="inline"
      />,
    );
    const copy = screen.getByRole("button", { name: "Copy message" });
    for (let index = 0; index < 2; index++) {
      await act(async () => {
        fireEvent.click(copy);
      });
      expect(copy.textContent).toBe("");
      expect(copy.querySelector('[data-icon="Check"]')).toBeNull();
    }
    expect(error).toHaveBeenCalledTimes(2);
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it("сообщает о частичном результате на языке интерфейса при копировании через меню", async () => {
    const success = vi.spyOn(appToast, "success").mockReturnValue("feedback");
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const resize = installControlledResizeObserver();
    render(
      <LanguageContext.Provider value="ru">
        <MessageActionBar
          timestamp={TIMESTAMP}
          messageText="Report"
          copyImageUrl="/report.png"
          alignment="end"
          mobileActionDisplay="inline"
        />
      </LanguageContext.Provider>,
    );
    resize.reportWidth(30);
    const menu = openDesktopMenu("Действия с сообщением");
    await act(async () => {
      fireEvent.click(
        within(menu).getByRole("menuitem", { name: "Скопировать сообщение" }),
      );
    });
    expect(writeText).toHaveBeenCalledWith("Report");
    expect(success).toHaveBeenCalledWith(
      "Текст скопирован. Изображение скопировать не удалось.",
    );
  });
});

describe("MessageActionBar", () => {
  it("uses the nearest thread window as the tooltip collision boundary", () => {
    const threadWindow = document.createElement("div");
    threadWindow.setAttribute("data-thread-window", "");
    const sidePanel = document.createElement("aside");
    const actionBar = document.createElement("div");
    threadWindow.append(actionBar);
    document.body.append(threadWindow, sidePanel);

    expect(findMessageActionTooltipCollisionBoundary(actionBar)).toBe(
      threadWindow,
    );
    expect(
      findMessageActionTooltipCollisionBoundary(sidePanel),
    ).toBeUndefined();
  });

  it("keeps candidates inline in priority order and reserves the menu for trailing actions", () => {
    const resizeObserver = installControlledResizeObserver();
    setPluginLogoUrls(
      new Map([
        [
          "demo",
          {
            displayName: "Demo",
            icon: "Check",
            compactIconUrl: "/demo.svg",
            logoUrl: null,
            logoDarkUrl: null,
            icons: new Map(),
          },
        ],
      ]),
    );
    const onPluginSelect = vi.fn();
    const onCopyLink = vi.fn();
    const { container } = render(
      <MessageActionBar
        timestamp={TIMESTAMP}
        messageText="An answer."
        alignment="start"
        mobileActionDisplay="inline"
        onEdit={vi.fn()}
        onCopyLink={onCopyLink}
        onAddToChat={vi.fn()}
        onFork={vi.fn()}
        pluginActions={[
          {
            key: "demo/summarize/1",
            pluginId: "demo",
            icon: "Zap",
            label: "Summarize",
            onSelect: onPluginSelect,
          },
        ]}
      />,
    );
    resizeObserver.reportWidth(100);

    expect(
      [...container.querySelectorAll<HTMLButtonElement>("button[aria-label]")]
        .map((button) => button.getAttribute("aria-label"))
        .filter((label) => label !== "Message actions"),
    ).toEqual(["Copy message", "Edit message", "Summarize"]);
    expect(
      screen
        .getByRole("button", { name: "Summarize" })
        .querySelector('[data-icon="Zap"]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    expect(onPluginSelect).toHaveBeenCalledTimes(1);

    const menu = openDesktopMenu();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Copy link", "Add to chat", "Fork into new thread"]);
    expect(menu.getAttribute("data-side")).toBe("bottom");
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Copy link" }),
    );
    expect(onCopyLink).toHaveBeenCalledTimes(1);
  });

  it("moves candidates that do not fit into the menu from the end", () => {
    const resizeObserver = installControlledResizeObserver();
    render(
      <MessageActionBar
        timestamp={TIMESTAMP}
        messageText="An answer."
        alignment="end"
        mobileActionDisplay="inline"
        onEdit={vi.fn()}
        onCopyLink={vi.fn()}
        onAddToChat={vi.fn()}
        onFork={vi.fn()}
        pluginActions={[
          {
            key: "demo/summarize/1",
            pluginId: null,
            icon: "Zap",
            label: "Summarize",
            onSelect: vi.fn(),
          },
          {
            key: "demo/translate/1",
            pluginId: null,
            icon: "Languages",
            label: "Translate",
            onSelect: vi.fn(),
          },
        ]}
      />,
    );
    resizeObserver.reportWidth(72);

    expect(screen.getByRole("button", { name: "Copy message" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit message" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Summarize" })).toBeNull();

    expect(
      within(openDesktopMenu())
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Copy link",
      "Summarize",
      "Translate",
      "Add to chat",
      "Fork into new thread",
    ]);
  });

  it("re-renders only when a resize changes which actions fit", () => {
    const resizeObserver = installControlledResizeObserver();
    let commits = 0;
    render(
      <Profiler id="action-bar" onRender={() => (commits += 1)}>
        <MessageActionBar
          timestamp={TIMESTAMP}
          messageText="An answer."
          alignment="end"
          mobileActionDisplay="inline"
          onEdit={vi.fn()}
        />
      </Profiler>,
    );
    resizeObserver.reportWidth(400);
    const commitsAtRest = commits;
    const actionRow = screen
      .getByRole("button", { name: "Edit message" })
      .closest<HTMLElement>("div");

    for (let width = 399; width >= 300; width -= 1) {
      resizeObserver.reportWidth(width);
    }

    expect(commits).toBe(commitsAtRest);
    expect(actionRow?.style.maxWidth).toBe("300px");

    resizeObserver.reportWidth(30);

    expect(commits).toBeGreaterThan(commitsAtRest);
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull();
  });

  it("puts every candidate in the menu when none fit", () => {
    const resizeObserver = installControlledResizeObserver();
    render(
      <MessageActionBar
        timestamp={TIMESTAMP}
        messageText="An answer."
        alignment="end"
        mobileActionDisplay="inline"
        onEdit={vi.fn()}
        onAddToChat={vi.fn()}
        onFork={vi.fn()}
      />,
    );
    resizeObserver.reportWidth(30);

    expect(screen.queryByRole("button", { name: "Copy message" })).toBeNull();
    expect(
      within(openDesktopMenu())
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Copy message",
      "Edit message",
      "Add to chat",
      "Fork into new thread",
    ]);
  });

  it("shows a timestamp-only footer in the menu", () => {
    render(
      <MessageActionBar
        timestamp={TIMESTAMP}
        messageText="An answer."
        alignment="start"
        mobileActionDisplay="inline"
      />,
    );

    const menu = openDesktopMenu();
    const metadata = menu.querySelector<HTMLElement>("[data-message-metadata]");
    const time = within(metadata!).getByRole("time");
    expect(time.getAttribute("datetime")).toBe("2026-09-30T16:05:00.000Z");
    expect(time.textContent).not.toBe("");
    expect(metadata?.textContent).not.toMatch(/model|reasoning/i);
  });

  it("lists every action in the latest touch message drawer even when actions fit inline", async () => {
    mockMobileCoarsePointer();
    const resizeObserver = installControlledResizeObserver();
    const onFork = vi.fn();
    const onPluginSelect = vi.fn();
    render(
      <main data-testid="app-root">
        <MessageActionBar
          timestamp={TIMESTAMP}
          messageText="An answer."
          alignment="start"
          mobileActionDisplay="inline"
          onEdit={vi.fn()}
          onAddToChat={vi.fn()}
          onFork={onFork}
          pluginActions={[
            {
              key: "demo/summarize/1",
              pluginId: null,
              icon: "Zap",
              label: "Summarize",
              onSelect: onPluginSelect,
            },
          ]}
        />
      </main>,
    );
    resizeObserver.reportWidth(200);

    expect(screen.getByRole("button", { name: "Copy message" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit message" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Summarize" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Message actions" }));

    const drawer = await screen.findByRole("dialog", {
      name: "Message actions",
    });
    const menuItems = await within(drawer).findAllByRole("menuitem");
    expect(menuItems.map((item) => item.textContent)).toEqual([
      "Copy message",
      "Edit message",
      "Summarize",
      "Add to chat",
      "Fork into new thread",
    ]);
    resizeObserver.reportWidth(60);
    expect(screen.queryByRole("button", { name: "Summarize" })).toBeNull();
    expect(
      within(drawer)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Copy message",
      "Edit message",
      "Summarize",
      "Add to chat",
      "Fork into new thread",
    ]);
    expect(document.body.querySelector('[data-side="top"]')).toBeNull();
    expect(screen.getByTestId("app-root").hasAttribute("inert")).toBe(false);
    expect(screen.getByTestId("app-root").hasAttribute("aria-hidden")).toBe(
      false,
    );
    fireEvent.click(
      within(drawer).getByRole("menuitem", { name: "Fork into new thread" }),
    );
    expect(onFork).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Message actions" }));
    fireEvent.click(
      await within(drawer).findByRole("menuitem", { name: "Summarize" }),
    );
    expect(onPluginSelect).toHaveBeenCalledTimes(1);
  });

  it("shows only the menu trigger on older touch messages", async () => {
    mockMobileCoarsePointer();
    const onCopyLink = vi.fn();
    render(
      <MessageActionBar
        timestamp={TIMESTAMP}
        messageText="An earlier answer."
        alignment="start"
        mobileActionDisplay="overflow"
        onEdit={vi.fn()}
        onCopyLink={onCopyLink}
        onAddToChat={vi.fn()}
        onFork={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Copy message" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Message actions" }));

    const drawer = await screen.findByRole("dialog", {
      name: "Message actions",
    });
    const menuItems = await within(drawer).findAllByRole("menuitem");
    expect(menuItems.map((item) => item.textContent)).toEqual([
      "Copy link",
      "Copy message",
      "Edit message",
      "Add to chat",
      "Fork into new thread",
    ]);
    fireEvent.click(
      within(drawer).getByRole("menuitem", { name: "Copy link" }),
    );
    expect(onCopyLink).toHaveBeenCalledTimes(1);
  });

  it("marks the action row while the menu is open", () => {
    render(
      <MessageActionBar
        timestamp={TIMESTAMP}
        messageText="An answer."
        alignment="end"
        mobileActionDisplay="inline"
      />,
    );
    const trigger = screen.getByRole("button", { name: "Message actions" });
    const row = trigger.parentElement?.parentElement;

    expect(row?.hasAttribute("data-menu-open")).toBe(false);
    fireEvent.pointerDown(trigger);
    expect(row?.hasAttribute("data-menu-open")).toBe(true);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(row?.hasAttribute("data-menu-open")).toBe(false);
  });
});
