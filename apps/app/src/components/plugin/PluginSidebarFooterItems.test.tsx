// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Provider, createStore } from "jotai";
import {
  sidebarFooterCapacityAtom,
  sidebarFooterOrderAtom,
  sidebarFooterHiddenAtom,
} from "@/components/sidebar/sidebarFooterPreferences";
import { SidebarFooterCustomize } from "@/components/sidebar/SidebarFooterCustomize";
import { SidebarFooterSettings } from "@/components/settings/SidebarFooterSettings";
import type { ReactNode } from "react";
import type {
  ExperimentalSidebarFooterActionContext,
  ExperimentalSidebarFooterDisclosureController,
} from "@pult/plugin-sdk";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SidebarMenu,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar.js";
import {
  resetPluginSlotStoreForTest,
  removePluginSlotRegistrations,
  setPluginSlotRegistrations,
  type PluginRegistrationSet,
} from "@/lib/plugin-slots";
import {
  resetPluginLogoStoreForTest,
  setPluginLogoUrls,
} from "@/lib/plugin-logos";
import {
  PluginSidebarFooterDisclosure,
  PluginSidebarFooterItems,
  usePluginSidebarFooterDisclosure,
} from "./PluginSidebarFooterItems";
import {
  collectPluginAppRegistrations,
  definePluginApp,
} from "@/lib/plugin-app-definition";
import { LanguageContext } from "@/lib/i18n";
import { LocationProbe } from "@/test/location-probe";

function registrationSet(
  overrides: Partial<PluginRegistrationSet>,
): PluginRegistrationSet {
  return {
    homepageSections: [],
    settingsSections: [],
    navPanels: [],
    threadPanelActions: [],
    sidebarFooterActions: [],
    fileOpeners: [],
    messageDirectives: [],
    ...overrides,
  };
}

function renderWithProviders(ui: ReactNode, store = createStore()) {
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <TooltipProvider delayDuration={0}>
          <SidebarProvider>
            {ui}
            <LocationProbe />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </Provider>,
  );
}

function FooterHarness({
  onCustomize = () => {},
  visible = true,
}: {
  onCustomize?: () => void;
  visible?: boolean;
}) {
  const disclosure = usePluginSidebarFooterDisclosure();
  return (
    <>
      <div data-testid="sidebar-flow">
        <PluginSidebarFooterDisclosure
          item={disclosure.activeItem}
          visible={visible}
          onDismiss={disclosure.dismiss}
        />
      </div>
      <SidebarMenu>
        <PluginSidebarFooterItems
          onCustomize={onCustomize}
          activeDisclosureKey={disclosure.activeKey}
          onDisclosureCommand={disclosure.handleCommand}
        />
      </SidebarMenu>
    </>
  );
}

function UsageDisclosure({ dismiss }: { dismiss(): void }) {
  return (
    <div>
      <p>Provider usage content</p>
      <button type="button" onClick={dismiss}>
        Dismiss usage
      </button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  resetPluginSlotStoreForTest();
  resetPluginLogoStoreForTest();
  vi.restoreAllMocks();
});

describe("PluginSidebarFooterItems", () => {
  it("показывает обновления перед меню дополнительных действий даже при переполнении", () => {
    const store = createStore();
    store.set(sidebarFooterCapacityAtom, 0);
    renderWithProviders(
      <SidebarMenu>
        <PluginSidebarFooterItems
          beforeMore={<button type="button">Updates</button>}
          onCustomize={vi.fn()}
          activeDisclosureKey={null}
          onDisclosureCommand={vi.fn()}
        />
      </SidebarMenu>,
      store,
    );
    expect(screen.getAllByRole("button")).toEqual([
      screen.getByRole("button", { name: "Updates" }),
      screen.getByRole("button", { name: "More footer actions" }),
    ]);
  });

  it.each([
    ["обычной ширины", 30, 4],
    ["с процентом загрузки", 60, 3],
  ])(
    "оставляет место для меню, когда кнопка обновления %s",
    (_name, updateWidth, capacity) => {
      const measure = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(function (this: HTMLElement) {
          const width =
            this.tagName === "UL"
              ? 180
              : this.textContent === "Updates"
                ? updateWidth
                : 30;
          return new DOMRect(0, 0, width, 30);
        });
      const store = createStore();
      renderWithProviders(
        <SidebarMenu>
          <PluginSidebarFooterItems
            beforeMore={<button type="button">Updates</button>}
            onCustomize={vi.fn()}
            activeDisclosureKey={null}
            onDisclosureCommand={vi.fn()}
          />
        </SidebarMenu>,
        store,
      );
      measure.mockRestore();
      expect(store.get(sidebarFooterCapacityAtom)).toBe(capacity);
    },
  );

  it("fills the footer to its measured capacity and keeps overflow in More when an icon is removed", () => {
    setPluginSlotRegistrations(
      "example",
      collectPluginAppRegistrations(
        definePluginApp((app) => {
          for (const id of ["one", "two", "three", "four"]) {
            app.experimental_sidebarFooter.register({
              kind: "action",
              id,
              label: `Action ${id}`,
              icon: "Zap",
              onActivate: vi.fn(),
            });
          }
        }),
      ),
    );
    const store = createStore();
    store.set(sidebarFooterHiddenAtom, ["plugin:unloaded/action"]);
    store.set(sidebarFooterCapacityAtom, 5);
    renderWithProviders(<SidebarFooterCustomize onDone={() => {}} />, store);
    const footerIcons = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>("[data-footer-icon]"),
        (element) => element.dataset.footerIcon,
      );
    expect(footerIcons()).toEqual([
      "builtin:mobile",
      "plugin:example/one",
      "plugin:example/two",
      "plugin:example/three",
      "plugin:example/four",
    ]);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Remove iPhone from footer" }),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Remove Action two from footer" }),
    );
    expect(store.get(sidebarFooterHiddenAtom)).toEqual([
      "plugin:unloaded/action",
      "plugin:example/two",
    ]);
    expect(footerIcons()).toEqual([
      "builtin:mobile",
      "plugin:example/one",
      "plugin:example/three",
      "plugin:example/four",
    ]);

    fireEvent.click(
      screen.getByRole("button", { name: "Add Action two to footer" }),
    );
    expect(footerIcons()).toEqual([
      "builtin:mobile",
      "plugin:example/one",
      "plugin:example/three",
      "plugin:example/four",
      "plugin:example/two",
    ]);

    expect(store.get(sidebarFooterHiddenAtom)).toEqual([
      "plugin:unloaded/action",
    ]);
  });

  it("hides the whole footer from More and shows it again", async () => {
    setPluginSlotRegistrations(
      "example",
      collectPluginAppRegistrations(
        definePluginApp((app) => {
          app.experimental_sidebarFooter.register({
            kind: "action",
            id: "action",
            label: "Run action",
            icon: "Zap",
            onActivate: vi.fn(),
          });
        }),
      ),
    );
    const store = createStore();
    store.set(sidebarFooterHiddenAtom, ["plugin:unloaded/action"]);
    renderWithProviders(<FooterHarness />, store);
    const openMore = () =>
      fireEvent.pointerDown(
        screen.getByRole("button", { name: "More footer actions" }),
        { button: 0, ctrlKey: false, pointerType: "mouse" },
      );
    openMore();
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Hide footer" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Run action" })).toBeNull(),
    );
    expect(store.get(sidebarFooterHiddenAtom)).toEqual([
      "plugin:unloaded/action",
      "builtin:mobile",
      "plugin:example/action",
    ]);
    openMore();
    expect(
      await screen.findByRole("menuitem", { name: "Run action" }),
    ).toBeDefined();
    fireEvent.click(screen.getByRole("menuitem", { name: "Show footer" }));
    await screen.findByRole("button", { name: "Run action" });
    expect(store.get(sidebarFooterHiddenAtom)).toEqual([
      "plugin:unloaded/action",
    ]);
  });

  it("prefers the footer action icon over plugin branding", () => {
    setPluginLogoUrls(
      new Map([
        [
          "remote",
          {
            displayName: "Remote",
            icon: "FileText",
            compactIconUrl: null,
            logoUrl: "/api/v1/plugins/remote/assets/logo?h=abc",
            logoDarkUrl: null,
            icons: new Map(),
          },
        ],
      ]),
    );
    setPluginSlotRegistrations(
      "remote",
      registrationSet({
        sidebarFooterActions: [
          {
            id: "open",
            title: "Remote",
            icon: "Smartphone",
            run: () => {},
          },
        ],
      }),
    );

    renderWithProviders(<FooterHarness />);

    expect(screen.getByRole("button", { name: "Remote" }).dataset.testid).toBe(
      "plugin-sidebar-footer-action-remote-open",
    );
    expect(document.querySelector('[data-icon="FileText"]')).toBeNull();
    expect(document.querySelector('[data-icon="Smartphone"]')).not.toBeNull();
    expect(document.querySelector("img")).toBeNull();
  });

  it("contains a throwing run without breaking the sidebar", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setPluginSlotRegistrations(
      "broken",
      registrationSet({
        sidebarFooterActions: [
          {
            id: "boom",
            title: "Boom",
            icon: "Zap",
            run: () => {
              throw new Error("nope");
            },
          },
        ],
      }),
    );

    renderWithProviders(<FooterHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Boom" }));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('sidebarFooterAction "boom" failed: nope'),
    );
  });

  it("opens plugin Settings", () => {
    setPluginSlotRegistrations(
      "remote",
      registrationSet({
        sidebarFooterActions: [
          {
            id: "settings",
            title: "Remote settings",
            icon: "Settings",
            run: ({ openSettings }) => openSettings(),
          },
        ],
      }),
    );

    renderWithProviders(<FooterHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Remote settings" }));

    expect(screen.getByTestId("location").textContent).toBe(
      "/settings/plugins/remote",
    );
  });

  it("runs a unified footer action with plugin-detail navigation", () => {
    const onActivate = vi.fn(
      ({ openPluginDetails }: ExperimentalSidebarFooterActionContext) =>
        openPluginDetails(),
    );
    const definition = definePluginApp((app) => {
      app.experimental_sidebarFooter.register({
        kind: "action",
        id: "remote",
        label: "Remote access",
        icon: "Smartphone",
        onActivate,
      });
    });
    setPluginSlotRegistrations(
      "connect",
      collectPluginAppRegistrations(definition),
    );

    renderWithProviders(<FooterHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Remote access" }));

    expect(onActivate).toHaveBeenCalledOnce();
    expect(screen.getByTestId("location").textContent).toBe(
      "/settings/plugins/connect",
    );
  });

  it("открывает сайдбар по команде плагина даже без смонтированного футера", () => {
    let controller: ExperimentalSidebarFooterDisclosureController | undefined;
    const definition = definePluginApp((app) => {
      controller = app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "usage",
        label: "Provider usage",
        icon: "ChartColumn",
        component: UsageDisclosure,
      });
    });
    setPluginSlotRegistrations(
      "usage-plugin",
      collectPluginAppRegistrations(definition),
    );
    function ClosedSidebarHarness() {
      const { open } = useSidebar();
      const disclosure = usePluginSidebarFooterDisclosure();
      return open ? (
        <PluginSidebarFooterDisclosure
          item={disclosure.activeItem}
          visible={open}
          onDismiss={disclosure.dismiss}
        />
      ) : null;
    }
    render(
      <SidebarProvider defaultOpen={false}>
        <ClosedSidebarHarness />
      </SidebarProvider>,
    );
    expect(screen.queryByText("Provider usage content")).toBeNull();
    act(() => controller?.open());
    expect(screen.getByText("Provider usage content")).toBeDefined();
  });

  it("переводит подсказку и название раскрытого блока лимитов внизу боковой панели", () => {
    const definition = definePluginApp((app) => {
      app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "usage",
        label: "Provider usage",
        icon: "ChartColumn",
        component: UsageDisclosure,
      });
    });
    setPluginSlotRegistrations(
      "pult--provider-usage",
      collectPluginAppRegistrations(definition),
    );
    renderWithProviders(
      <LanguageContext.Provider value="ru">
        <FooterHarness />
      </LanguageContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Лимиты providers" }));
    screen.getByRole("region", { name: "Лимиты providers" });
  });

  it("показывает раскрытый блок поверх боковой панели и не закрывает его кликом мимо", () => {
    let controller: ExperimentalSidebarFooterDisclosureController | undefined;
    const definition = definePluginApp((app) => {
      controller = app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "usage",
        label: "Provider usage",
        icon: "ChartColumn",
        component: UsageDisclosure,
      });
    });
    setPluginSlotRegistrations(
      "usage-plugin",
      collectPluginAppRegistrations(definition),
    );
    const store = createStore();
    const tree = (visible: boolean) => (
      <Provider store={store}>
        <MemoryRouter>
          <TooltipProvider>
            <SidebarProvider>
              <input aria-label="Draft" />
              <FooterHarness visible={visible} />
            </SidebarProvider>
          </TooltipProvider>
        </MemoryRouter>
      </Provider>
    );
    const { rerender } = render(tree(true));
    const draft = screen.getByRole("textbox", { name: "Draft" });
    draft.focus();

    act(() => controller?.open());
    const popup = screen.getByRole("region", { name: "Provider usage" });
    expect(screen.getByTestId("sidebar-flow").contains(popup)).toBe(false);
    expect(document.activeElement).toBe(draft);

    fireEvent.pointerDown(draft);
    fireEvent.click(draft);
    expect(screen.getByText("Provider usage content")).toBeDefined();

    rerender(tree(false));
    expect(screen.queryByText("Provider usage content")).toBeNull();
    rerender(tree(true));
    expect(screen.getByText("Provider usage content")).toBeDefined();

    fireEvent.keyDown(draft, { key: "Escape" });
    fireEvent.pointerDown(document.body);
    expect(screen.queryByText("Provider usage content")).toBeNull();
  });

  it("открывает блок только после того, как боковая панель закончила выезжать", async () => {
    const definition = definePluginApp((app) => {
      app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "usage",
        label: "Provider usage",
        icon: "ChartColumn",
        component: UsageDisclosure,
      });
    });
    setPluginSlotRegistrations(
      "usage-plugin",
      collectPluginAppRegistrations(definition),
    );
    let finishSlide = () => {};
    const slide = new Promise<void>((resolve) => {
      finishSlide = resolve;
    });
    renderWithProviders(
      <div data-sidebar="panel" data-testid="panel">
        <FooterHarness />
      </div>,
    );
    Object.assign(screen.getByTestId("panel"), {
      getAnimations: () => [{ finished: slide }],
    });

    fireEvent.click(screen.getByRole("button", { name: "Provider usage" }));
    expect(screen.queryByText("Provider usage content")).toBeNull();

    finishSlide();
    expect(await screen.findByText("Provider usage content")).toBeDefined();
  });

  it("toggles and dismisses a disclosure accessibly", () => {
    const definition = definePluginApp((app) => {
      app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "usage",
        label: "Provider usage",
        icon: "ChartColumn",
        component: UsageDisclosure,
      });
    });
    const registrations = collectPluginAppRegistrations(definition);
    setPluginLogoUrls(
      new Map([
        [
          "usage-plugin",
          {
            displayName: "Usage plugin",
            icon: "Beaker",
            compactIconUrl: null,
            logoUrl: null,
            logoDarkUrl: null,
            icons: new Map(),
          },
        ],
      ]),
    );
    setPluginSlotRegistrations("usage-plugin", registrations);

    renderWithProviders(<FooterHarness />);

    const trigger = screen.getByRole("button", { name: "Provider usage" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-icon="ChartColumn"]')).not.toBeNull();
    expect(document.querySelector('[data-icon="Beaker"]')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByText("Provider usage content")).toBeDefined();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss usage" }));
    expect(screen.queryByText("Provider usage content")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps the tooltip closed when the More drawer returns focus after a touch dismissal", () => {
    const definition = definePluginApp((app) => {
      app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "usage",
        label: "Provider usage",
        icon: "ChartColumn",
        component: UsageDisclosure,
      });
    });
    setPluginSlotRegistrations(
      "usage-plugin",
      collectPluginAppRegistrations(definition),
    );

    renderWithProviders(<FooterHarness />);
    const trigger = screen.getByRole("button", { name: "Provider usage" });

    fireEvent.pointerDown(trigger, { pointerType: "touch" });
    fireEvent.pointerUp(trigger, { pointerType: "touch" });
    fireEvent.click(trigger);
    expect(screen.getByText("Provider usage content")).toBeDefined();

    const dismissButton = screen.getByRole("button", { name: "Dismiss usage" });
    fireEvent.pointerDown(dismissButton, { pointerType: "touch" });
    fireEvent.pointerUp(dismissButton, { pointerType: "touch" });
    fireEvent.click(dismissButton);
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.pointerDown(document.body, { pointerType: "touch" });
    fireEvent.pointerUp(document.body, { pointerType: "touch" });
    fireEvent.blur(trigger);
    fireEvent.pointerDown(document.body, { pointerType: "touch" });
    fireEvent.pointerUp(document.body, { pointerType: "touch" });
    trigger.focus();
    fireEvent.focus(trigger);

    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("lets the host coordinate disclosures from multiple plugins", () => {
    let first: ExperimentalSidebarFooterDisclosureController | null = null;
    let second: ExperimentalSidebarFooterDisclosureController | null = null;
    const firstDefinition = definePluginApp((app) => {
      first = app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "status",
        label: "First status",
        icon: "ChartColumn",
        component: () => <p>First content</p>,
      });
    });
    const secondDefinition = definePluginApp((app) => {
      second = app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "status",
        label: "Second status",
        icon: "ChartColumn",
        component: () => <p>Second content</p>,
      });
    });
    setPluginSlotRegistrations(
      "first-plugin",
      collectPluginAppRegistrations(firstDefinition),
    );
    setPluginSlotRegistrations(
      "second-plugin",
      collectPluginAppRegistrations(secondDefinition),
    );
    renderWithProviders(<FooterHarness />);

    const firstTrigger = screen.getByRole("button", { name: "First status" });
    const secondTrigger = screen.getByRole("button", {
      name: "Second status",
    });

    fireEvent.click(firstTrigger);
    expect(screen.getByText("First content")).toBeDefined();
    expect(firstTrigger.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(secondTrigger);
    expect(screen.queryByText("First content")).toBeNull();
    expect(screen.getByText("Second content")).toBeDefined();
    expect(firstTrigger.getAttribute("aria-expanded")).toBe("false");
    expect(secondTrigger.getAttribute("aria-expanded")).toBe("true");

    act(() => first!.close());
    expect(screen.getByText("Second content")).toBeDefined();

    act(() => {
      second!.open();
      first!.open();
    });
    expect(screen.getByText("First content")).toBeDefined();
    expect(screen.queryByText("Second content")).toBeNull();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("First content")).toBeNull();
  });

  it("moves an open disclosure into More, still opens it there, and restores it through appearance settings", async () => {
    const definition = definePluginApp((app) => {
      app.experimental_sidebarFooter.register({
        kind: "disclosure",
        id: "usage",
        label: "Provider usage",
        icon: "ChartColumn",
        component: () => <p>Usage detail</p>,
      });
    });
    setPluginSlotRegistrations(
      "usage-plugin",
      collectPluginAppRegistrations(definition),
    );
    const store = createStore();
    const onCustomize = vi.fn();
    renderWithProviders(
      <>
        <FooterHarness onCustomize={onCustomize} />
        <SidebarFooterSettings />
      </>,
      store,
    );
    expect(
      screen.getByRole("button", { name: "More footer actions" }),
    ).toBeDefined();
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "More footer actions" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Customize footer" }),
    );
    await waitFor(() => expect(onCustomize).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("location").textContent).toBe("/");
    fireEvent.click(screen.getByRole("button", { name: "Provider usage" }));
    expect(screen.getByText("Usage detail")).toBeDefined();
    act(() => store.set(sidebarFooterCapacityAtom, 3));
    fireEvent.contextMenu(
      screen.getByRole("button", { name: "Provider usage" }),
    );
    fireEvent.pointerUp(
      await screen.findByRole("menuitem", { name: "Customize footer" }),
      { button: 2, pointerType: "mouse" },
    );
    expect(screen.getByTestId("location").textContent).toBe("/");
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Hide from footer" }),
    );
    await waitFor(() => expect(screen.queryByText("Usage detail")).toBeNull());
    expect(store.get(sidebarFooterHiddenAtom)).toEqual([
      "plugin:usage-plugin/usage",
    ]);
    act(() => store.set(sidebarFooterCapacityAtom, null));
    expect(screen.queryByRole("button", { name: "Provider usage" })).toBeNull();
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "More footer actions" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Provider usage" }),
    );
    await screen.findByText("Usage detail");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(document.activeElement?.id).toBe("sidebar-footer-more"),
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Show Provider usage in footer" }),
    );
    expect(
      screen.getByRole("button", { name: "Provider usage" }),
    ).toBeDefined();
    expect(
      screen.getByRole("button", { name: "More footer actions" }),
    ).toBeDefined();
  });

  it("keeps hidden actions callable and preserves preferences across plugin reloads", async () => {
    const run = vi.fn();
    const registration = collectPluginAppRegistrations(
      definePluginApp((app) => {
        app.experimental_sidebarFooter.register({
          kind: "action",
          id: "action",
          label: "Run action",
          icon: "Zap",
          onActivate: run,
        });
      }),
    );
    setPluginSlotRegistrations("example", registration);
    const store = createStore();
    store.set(sidebarFooterHiddenAtom, ["plugin:example/action"]);
    store.set(sidebarFooterOrderAtom, [
      "plugin:missing/item",
      "plugin:example/action",
    ]);
    renderWithProviders(<FooterHarness />, store);
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "More footer actions" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Run action" }),
    );
    expect(run).toHaveBeenCalledTimes(1);
    act(() => removePluginSlotRegistrations("example"));
    expect(
      screen.getByRole("button", { name: "More footer actions" }),
    ).toBeDefined();
    act(() =>
      setPluginSlotRegistrations(
        "new-plugin",
        collectPluginAppRegistrations(
          definePluginApp((app) => {
            app.experimental_sidebarFooter.register({
              kind: "action",
              id: "new",
              label: "New action",
              icon: "Zap",
              onActivate: run,
            });
          }),
        ),
      ),
    );
    expect(screen.getByRole("button", { name: "New action" })).toBeDefined();
    act(() => setPluginSlotRegistrations("example", registration));
    expect(screen.queryByRole("button", { name: "Run action" })).toBeNull();
    expect(store.get(sidebarFooterHiddenAtom)).toEqual([
      "plugin:example/action",
    ]);
    expect(store.get(sidebarFooterOrderAtom)).toEqual([
      "plugin:missing/item",
      "plugin:example/action",
    ]);
  });

  it("orders built-in and plugin shortcuts together and keeps all-hidden actions reachable", async () => {
    const run = vi.fn();
    setPluginSlotRegistrations(
      "example",
      collectPluginAppRegistrations(
        definePluginApp((app) => {
          app.experimental_sidebarFooter.register({
            kind: "action",
            id: "action",
            label: "Run action",
            icon: "Zap",
            onActivate: run,
          });
        }),
      ),
    );
    const store = createStore();
    store.set(sidebarFooterOrderAtom, [
      "plugin:example/action",
      "builtin:settings",
      "builtin:mobile",
    ]);
    const view = renderWithProviders(
      <SidebarMenu>
        <PluginSidebarFooterItems
          onCustomize={vi.fn()}
          activeDisclosureKey={null}
          onDisclosureCommand={vi.fn()}
          builtInActions={[
            { id: "mobile", href: "/settings/mobile", onActivate: run },
          ]}
        />
      </SidebarMenu>,
      store,
    );
    expect(
      [...view.container.querySelectorAll("[data-footer-item]")].map((item) =>
        item.getAttribute("data-footer-item"),
      ),
    ).toEqual(["plugin:example/action", "builtin:mobile"]);
    expect(
      screen.getByRole("link", { name: "iPhone" }).getAttribute("href"),
    ).toBe("/settings/mobile");
    act(() =>
      store.set(sidebarFooterHiddenAtom, [
        "builtin:settings",
        "builtin:mobile",
        "plugin:example/action",
      ]),
    );
    expect(view.container.querySelectorAll("[data-footer-item]")).toHaveLength(
      0,
    );
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "More footer actions" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Run action" }),
    );
    expect(run).toHaveBeenCalledTimes(1);
  });
});
