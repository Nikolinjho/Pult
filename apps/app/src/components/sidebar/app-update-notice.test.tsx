// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SystemVersionResponse } from "@pult/server-contract";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { LanguageContext } from "@/lib/i18n";
import { SidebarProvider } from "@/components/ui/sidebar.js";
import {
  appUpdateToastShownVersionAtom,
  skippedAppUpdatesAtom,
} from "./app-update-notice-preferences";
import { AppUpdateToastHost } from "./AppUpdateToastHost";
import { SidebarUpdateNotice } from "./SidebarUpdateNotice";

const mocks = vi.hoisted(() => ({
  version: vi.fn(),
  check: vi.fn(),
  desktop: vi.fn(),
  preferences: vi.fn(),
  message: vi.fn(),
  dismiss: vi.fn(),
  copy: vi.fn(),
  openExternal: vi.fn(),
}));

vi.mock("@/lib/sdk", () => ({ sdk: { system: { version: mocks.check } } }));
vi.mock("@/lib/pult-desktop", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pult-desktop")>()),
  getPultDesktopInfo: mocks.desktop,
}));
vi.mock("@/hooks/queries/system-queries", () => ({
  useSystemVersion: mocks.version,
  useUiPreferences: mocks.preferences,
}));
vi.mock("@/components/ui/app-toast", () => ({
  appToast: { message: mocks.message, dismiss: mocks.dismiss },
}));
vi.mock("@/lib/clipboard", () => ({
  copyToClipboardWithToast: mocks.copy,
  useClipboardCopy: () => ({ copied: false, copy: mocks.copy }),
}));
vi.mock("@/lib/url-open-routing", () => ({
  openUrlInExternalBrowser: mocks.openExternal,
}));

const COMMAND = "pult upgrade --to 0.52.0";

function versionResponse(
  overrides: Partial<SystemVersionResponse> = {},
): SystemVersionResponse {
  return {
    currentCommit: null,
    installKind: "npm",
    currentVersion: "0.40.0",
    latestVersion: "0.52.0",
    source: "github",
    releaseUrl: "https://github.com/pult/releases/tag/v0.52.0",
    updateAvailable: true,
    isDevelopment: false,
    upgradeCommand: COMMAND,
    ...overrides,
  };
}

function setVersion(data: SystemVersionResponse | undefined) {
  mocks.version.mockReturnValue({ data });
}

function tree(
  store: ReturnType<typeof createStore>,
  language: "en" | "ru" = "ru",
) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <Provider store={store}>
        <LanguageContext.Provider value={language}>
          <MemoryRouter>
            <TooltipProvider>
              <SidebarProvider>
                <AppUpdateToastHost />
                <SidebarUpdateNotice />
              </SidebarProvider>
            </TooltipProvider>
          </MemoryRouter>
        </LanguageContext.Provider>
      </Provider>
    </QueryClientProvider>
  );
}

function renderNotice(store = createStore()) {
  const view = render(tree(store));
  return { store, view };
}

const updateButton = () => screen.getByTestId("sidebar-update-badge");
const badge = () =>
  updateButton().dataset.updateAvailable === "true" ? updateButton() : null;

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  mocks.desktop.mockReturnValue(null);
  mocks.preferences.mockReturnValue({ data: { preferences: {} } });
});

afterEach(() => {
  cleanup();
});

describe("тост о новой версии", () => {
  it("показывается один раз с заголовком, действиями и вечной длительностью", () => {
    setVersion(versionResponse());
    renderNotice();
    expect(mocks.message).toHaveBeenCalledTimes(1);
    const [title, options] = mocks.message.mock.calls[0] as [
      string,
      {
        id: string;
        duration: number;
        action: { label: string };
        cancel: { label: string };
      },
    ];
    expect(title).toBe("Вышел Pult 0.52.0");
    expect(options.id).toBe("app-update-0.52.0");
    expect(options.duration).toBe(Infinity);
    expect(options.action.label).toBe("Скопировать команду");
    expect(options.cancel.label).toBe("Пропустить версию");
  });

  it.each([
    ["в режиме разработки", { isDevelopment: true }],
    ["когда обновления нет", { updateAvailable: false }],
    ["когда latestVersion неизвестна", { latestVersion: null }],
  ])("не показывается %s", (_name, overrides) => {
    setVersion(versionResponse(overrides));
    renderNotice();
    expect(mocks.message).not.toHaveBeenCalled();
    expect(badge()).toBeNull();
  });

  it("не показывается, если версия уже была пропущена", () => {
    setVersion(versionResponse());
    const store = createStore();
    store.set(skippedAppUpdatesAtom, ["pult:0.52.0"]);
    renderNotice(store);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("не показывается, если тост для этой версии уже был показан", () => {
    setVersion(versionResponse());
    const store = createStore();
    store.set(appUpdateToastShownVersionAtom, "0.52.0");
    renderNotice(store);
    expect(mocks.message).not.toHaveBeenCalled();
    expect(badge()).not.toBeNull();
  });

  it("сохраняет показанную версию в localStorage, чтобы перезагрузка не повторяла тост", () => {
    setVersion(versionResponse());
    renderNotice();
    expect(
      window.localStorage.getItem("pult.appUpdate.toastShownVersion"),
    ).toBe('"0.52.0"');
  });

  it("при фоновой проверке показывает уведомление один раз и сохраняет точку до пропуска", () => {
    const store = createStore();
    setVersion(versionResponse({ updateAvailable: false }));
    const { view } = renderNotice(store);
    expect(screen.queryByTestId("sidebar-update-dot")).toBeNull();
    setVersion(versionResponse());
    view.rerender(tree(store));
    expect(screen.getByTestId("sidebar-update-dot")).toBeTruthy();
    expect(mocks.message).toHaveBeenCalledTimes(1);
    view.unmount();
    renderNotice(store);
    expect(screen.getByTestId("sidebar-update-dot")).toBeTruthy();
    expect(mocks.message).toHaveBeenCalledTimes(1);
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByText("Пропустить версию"));
    expect(screen.queryByTestId("sidebar-update-dot")).toBeNull();
    expect(updateButton()).toBeTruthy();
  });

  it("показывается заново для более новой версии", () => {
    setVersion(versionResponse());
    const store = createStore();
    const first = renderNotice(store);
    first.view.unmount();
    setVersion(versionResponse({ latestVersion: "0.42.0" }));
    renderNotice(store);
    expect(mocks.message).toHaveBeenCalledTimes(2);
    expect(mocks.message.mock.calls[1]?.[0]).toBe("Вышел Pult 0.42.0");
  });

  it("действие копирует upgradeCommand с подтверждением", () => {
    setVersion(versionResponse());
    renderNotice();
    const options = mocks.message.mock.calls[0]?.[1] as {
      action: { onClick: () => void };
    };
    options.action.onClick();
    expect(mocks.copy).toHaveBeenCalledWith(COMMAND, {
      successMessage: "Команда скопирована",
    });
  });

  it("без upgradeCommand не предлагает копирование", () => {
    setVersion(versionResponse({ upgradeCommand: "" }));
    renderNotice();
    const options = mocks.message.mock.calls[0]?.[1] as {
      action: unknown;
    };
    expect(options.action).toBeUndefined();
  });

  it("пропуск из тоста прячет значок и запоминает отпечаток pult:версия", () => {
    setVersion(versionResponse());
    const { store } = renderNotice();
    expect(badge()).not.toBeNull();
    const options = mocks.message.mock.calls[0]?.[1] as {
      cancel: { onClick: () => void };
    };
    act(() => options.cancel.onClick());
    expect(badge()).toBeNull();
    expect(store.get(skippedAppUpdatesAtom)).toEqual(["pult:0.52.0"]);
  });

  it("запоминает версию, для которой тост уже показан", () => {
    setVersion(versionResponse());
    const { store } = renderNotice();
    expect(store.get(appUpdateToastShownVersionAtom)).toBe("0.52.0");
  });
});

describe("значок в футере сайдбара", () => {
  it.each([
    ["ru", "Обновления", "Проверить обновления", "Новых версий нет"],
    ["en", "Updates", "Check for updates", "No updates available"],
  ] as const)(
    "оставляет кнопку без видимого текста при актуальной версии (%s)",
    async (language, label, check, status) => {
      const current = versionResponse({
        currentVersion: "0.52.0",
        updateAvailable: false,
      });
      setVersion(current);
      mocks.check.mockResolvedValue(current);
      render(tree(createStore(), language));
      const trigger = screen.getByRole("button", { name: label });
      expect(trigger.querySelector(".sr-only")?.textContent).toBe(label);
      fireEvent.click(trigger);
      expect(screen.getByText(status)).toBeTruthy();
      fireEvent.click(screen.getByText(check));
      await vi.waitFor(() =>
        expect(mocks.check).toHaveBeenCalledWith({ force: true }),
      );
      expect(mocks.message).not.toHaveBeenCalled();
    },
  );

  it("при сбое не выдаёт старый результат за успешную проверку и позволяет повторить", async () => {
    const version = versionResponse({ updateAvailable: false });
    setVersion(version);
    mocks.check
      .mockResolvedValueOnce({ ...version, latestVersion: null })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(version);
    renderNotice();
    fireEvent.click(updateButton());
    const button = screen.getByText("Проверить обновления");
    const error = "Не удалось проверить обновления. Попробуй ещё раз.";
    fireEvent.click(button);
    await screen.findByText(error);
    fireEvent.click(button);
    await vi.waitFor(() => expect(mocks.check).toHaveBeenCalledTimes(2));
    await screen.findByText(error);
    fireEvent.click(button);
    await screen.findByText("Новых версий нет");
  });

  it("запрашивает установку только по нажатию и не запускает её повторно во время ожидания", async () => {
    setVersion(versionResponse({ installKind: "desktop", upgradeCommand: "" }));
    const installUpdate = vi
      .fn()
      .mockResolvedValueOnce("cancelled")
      .mockResolvedValueOnce("waiting");
    mocks.desktop.mockReturnValue({
      version: "0.40.0",
      platform: "macos",
      installUpdate,
    });
    renderNotice();
    fireEvent.click(updateButton());
    const install = screen.getByRole("button", { name: "Обновить Pult" });
    expect(installUpdate).not.toHaveBeenCalled();
    fireEvent.click(install);
    await vi.waitFor(() =>
      expect(installUpdate).toHaveBeenCalledWith("0.52.0", "ru"),
    );
    await vi.waitFor(() =>
      expect(install.hasAttribute("disabled")).toBe(false),
    );
    fireEvent.click(install);
    await screen.findByText("Pult перезапустится после завершения тредов.");
    expect(install.hasAttribute("disabled")).toBe(true);
  });
  it.each([
    ["ru", "Открыть релиз", "Скачай DMG"],
    ["en", "Open release", "Download the DMG"],
  ] as const)(
    "на Mac ведёт на страницу релиза и объясняет установку (%s)",
    (language, label, help) => {
      const version = versionResponse({
        installKind: "desktop",
        upgradeCommand: "",
      });
      setVersion(version);
      render(tree(createStore(), language));
      const action = mocks.message.mock.calls[0]?.[1].action;
      expect(action.label).toBe(label);
      action.onClick();
      expect(mocks.openExternal).toHaveBeenCalledWith(version.releaseUrl);
      fireEvent.click(screen.getByTestId("sidebar-update-badge"));
      expect(screen.getByTestId("sidebar-update-card").textContent).toContain(
        help,
      );
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(mocks.openExternal).toHaveBeenCalledTimes(2);
      expect(mocks.copy).not.toHaveBeenCalled();
    },
  );

  it("показывает подпись с версией и карточку с командой", () => {
    setVersion(versionResponse());
    renderNotice();
    const trigger = screen.getByTestId("sidebar-update-badge");
    expect(trigger.textContent).toContain("Обновление 0.52.0");
    fireEvent.click(trigger);
    const card = screen.getByTestId("sidebar-update-card");
    expect(card.textContent).toContain("Вышел Pult 0.52.0");
    expect(card.textContent).toContain("Pult 0.40.0");
    expect(card.textContent).toContain(COMMAND);
    fireEvent.click(screen.getByText("Что нового"));
    expect(mocks.openExternal).toHaveBeenCalledWith(
      "https://github.com/pult/releases/tag/v0.52.0",
    );
  });

  it("без команды в карточке остаётся только ссылка", () => {
    setVersion(versionResponse({ upgradeCommand: "" }));
    renderNotice();
    fireEvent.click(screen.getByTestId("sidebar-update-badge"));
    const card = screen.getByTestId("sidebar-update-card");
    expect(card.querySelector("pre")).toBeNull();
    expect(screen.getByText("Что нового")).toBeTruthy();
  });

  it("кнопка копирования в карточке копирует upgradeCommand", () => {
    setVersion(versionResponse());
    renderNotice();
    fireEvent.click(screen.getByTestId("sidebar-update-badge"));
    fireEvent.click(screen.getByLabelText("Скопировать команду"));
    expect(mocks.copy).toHaveBeenCalled();
  });

  it("после пропуска убирает выделение и оставляет кнопку и ссылку на релиз", () => {
    setVersion(versionResponse());
    renderNotice();
    fireEvent.click(screen.getByTestId("sidebar-update-badge"));
    fireEvent.click(screen.getByText("Пропустить версию"));
    expect(badge()).toBeNull();
    expect(mocks.dismiss).toHaveBeenCalledWith("app-update-0.52.0");
    fireEvent.click(screen.getByRole("button", { name: "Обновления" }));
    expect(screen.getByText("Что нового")).toBeTruthy();
    expect(screen.queryByText("Пропустить версию")).toBeNull();
  });

  it("появляется снова, когда выходит версия новее пропущенной", () => {
    setVersion(versionResponse());
    const store = createStore();
    const first = renderNotice(store);
    fireEvent.click(screen.getByTestId("sidebar-update-badge"));
    fireEvent.click(screen.getByText("Пропустить версию"));
    expect(badge()).toBeNull();
    first.view.unmount();
    setVersion(versionResponse({ latestVersion: "0.42.0" }));
    renderNotice(store);
    expect(badge()?.textContent).toContain("Обновление 0.42.0");
  });
});

describe("гидратация синхронизированных настроек", () => {
  const skippedOnServer = {
    data: {
      preferences: {
        "sidebar.updates.skipped": { revision: 1, value: ["pult:0.52.0"] },
      },
    },
  };

  it("не показывает ни тост, ни значок, пока настройки не загружены", () => {
    setVersion(versionResponse());
    mocks.preferences.mockReturnValue({ data: undefined });
    renderNotice();
    expect(mocks.message).not.toHaveBeenCalled();
    expect(badge()).toBeNull();
  });

  it("пропущенная версия остаётся скрытой после поздней гидратации", () => {
    setVersion(versionResponse());
    mocks.preferences.mockReturnValue({ data: undefined });
    const store = createStore();
    const { view } = renderNotice(store);
    mocks.preferences.mockReturnValue(skippedOnServer);
    view.rerender(tree(store));
    expect(mocks.message).not.toHaveBeenCalled();
    expect(badge()).toBeNull();
  });

  it("закрывает тост, когда уведомление пропадает из-за пропуска в другом окне", () => {
    setVersion(versionResponse());
    const store = createStore();
    const { view } = renderNotice(store);
    expect(mocks.message).toHaveBeenCalledTimes(1);
    mocks.preferences.mockReturnValue(skippedOnServer);
    view.rerender(tree(store));
    expect(mocks.dismiss).toHaveBeenCalledWith("app-update-0.52.0");
    expect(badge()).toBeNull();
  });
});
