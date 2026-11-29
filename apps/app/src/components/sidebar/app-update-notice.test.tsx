// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SystemVersionResponse } from "@pult/server-contract";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { SidebarProvider } from "@/components/ui/sidebar.js";
import {
  appUpdateToastShownVersionAtom,
  skippedAppUpdatesAtom,
} from "./app-update-notice-preferences";
import { AppUpdateToastHost } from "./AppUpdateToastHost";
import { SidebarUpdateNotice } from "./SidebarUpdateNotice";

const mocks = vi.hoisted(() => ({
  version: vi.fn(),
  preferences: vi.fn(),
  message: vi.fn(),
  dismiss: vi.fn(),
  copy: vi.fn(),
  openExternal: vi.fn(),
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

function tree(store: ReturnType<typeof createStore>) {
  return (
    <Provider store={store}>
      <MemoryRouter>
        <TooltipProvider>
          <SidebarProvider>
            <AppUpdateToastHost />
            <SidebarUpdateNotice />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </Provider>
  );
}

function renderNotice(store = createStore()) {
  const view = render(tree(store));
  return { store, view };
}

const badge = () => screen.queryByTestId("sidebar-update-badge");

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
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
  it("показывает подпись с версией и карточку с командой", () => {
    setVersion(versionResponse());
    renderNotice();
    const trigger = screen.getByTestId("sidebar-update-badge");
    expect(trigger.textContent).toContain("Обновление 0.52.0");
    fireEvent.click(trigger);
    const card = screen.getByTestId("sidebar-update-card");
    expect(card.textContent).toContain("Pult 0.52.0");
    expect(card.textContent).toContain("у тебя 0.40.0");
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

  it("исчезает после пропуска версии", () => {
    setVersion(versionResponse());
    renderNotice();
    fireEvent.click(screen.getByTestId("sidebar-update-badge"));
    fireEvent.click(screen.getByText("Пропустить версию"));
    expect(badge()).toBeNull();
    expect(mocks.dismiss).toHaveBeenCalledWith("app-update-0.52.0");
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
