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
import type { PultDesktopUpdateProgress } from "@pult/desktop-contract";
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
  success: vi.fn(),
  dismiss: vi.fn(),
  copy: vi.fn(),
  openExternal: vi.fn(),
  config: vi.fn(),
  updateSettings: vi.fn(),
}));

vi.mock("@/lib/sdk", () => ({
  sdk: {
    system: {
      version: mocks.check,
      updateGeneralSettings: mocks.updateSettings,
    },
  },
}));
vi.mock("@/hooks/mutations/settings-mutations", async () => {
  const { useMutation } = await import("@tanstack/react-query");
  return {
    useUpdateGeneralSettings: () =>
      useMutation({ mutationFn: mocks.updateSettings }),
  };
});
vi.mock("@/lib/pult-desktop", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pult-desktop")>()),
  getPultDesktopInfo: mocks.desktop,
}));
vi.mock("@/hooks/queries/system-queries", () => ({
  useSystemConfig: mocks.config,
  useSystemVersion: mocks.version,
  useUiPreferences: mocks.preferences,
}));
vi.mock("@/components/ui/app-toast", () => ({
  appToast: {
    message: mocks.message,
    success: mocks.success,
    dismiss: mocks.dismiss,
  },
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
  mocks.config.mockReturnValue({
    data: { generalSettings: { releaseCandidates: false } },
  });
});

afterEach(() => {
  cleanup();
});

describe("переключатель RC", () => {
  const toggle = () => screen.getByRole("switch", { name: "Получать RC" });

  it("сохраняет выбор и сразу проверяет обновления заново", async () => {
    setVersion(versionResponse());
    mocks.updateSettings.mockResolvedValue({});
    mocks.check.mockResolvedValue(
      versionResponse({ latestVersion: "0.53.0-rc.1" }),
    );
    renderNotice();
    fireEvent.click(updateButton());
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    await act(async () => fireEvent.click(toggle()));
    await vi.waitFor(() =>
      expect(mocks.check).toHaveBeenCalledWith({ force: true }),
    );
    expect(mocks.updateSettings.mock.calls[0]?.[0]).toEqual({
      releaseCandidates: true,
    });
  });

  it("не проверяет обновления, если выбор не сохранился, и ждёт загрузки настроек", async () => {
    setVersion(versionResponse());
    mocks.updateSettings.mockRejectedValue(new Error("offline"));
    const { view } = renderNotice();
    fireEvent.click(updateButton());
    await act(async () => fireEvent.click(toggle()));
    await vi.waitFor(() =>
      expect(toggle().hasAttribute("disabled")).toBe(false),
    );
    expect(mocks.check).not.toHaveBeenCalled();
    view.unmount();
    mocks.config.mockReturnValue({ data: undefined });
    renderNotice();
    fireEvent.click(updateButton());
    expect(toggle().hasAttribute("disabled")).toBe(true);
  });
});

describe("история установленного обновления", () => {
  const installed = versionResponse({
    previousVersion: "1.4.0",
    currentVersion: "1.4.2",
    latestVersion: "1.5.0",
    releaseUrl: "https://example.test/releases/1.5.0",
    installKind: "desktop",
    upgradeCommand: "",
  });
  const first = {
    version: "1.4.2",
    title: "Снимки",
    body: "## Added\n- **Сравнение** снимков\n## Исправлено\n- Сохранение масштаба",
  };
  const second = {
    version: "1.4.1",
    title: "Очередь",
    body: "- Фильтр [заданий](https://example.test)",
  };

  it.each([
    [
      "ru",
      "Pult обновился",
      "Что нового",
      "2 изменения",
      "1 изменение",
      "Новое",
      "Исправлено",
    ],
    [
      "en",
      "Pult updated",
      "What's new",
      "2 changes",
      "1 change",
      "New features",
      "Bug fixes",
    ],
  ] as const)(
    "один раз сообщает об установке и независимо раскрывает выпуски (%s)",
    async (language, title, action, two, one, added, fixed) => {
      setVersion(installed);
      mocks.check.mockResolvedValue({
        ...installed,
        changes: { complete: true, releases: [first, second] },
      });
      const store = createStore();
      const view = render(tree(store, language));
      expect(mocks.success).toHaveBeenCalledWith(
        title,
        expect.objectContaining({ description: "1.4.0 → 1.4.2" }),
      );
      expect(mocks.check).not.toHaveBeenCalled();
      const toast = mocks.success.mock.calls[0]?.[1];
      expect(toast.action.label).toBe(action);
      await act(() => toast.action.onClick());
      expect(await screen.findByRole("tree", { name: action })).toBeTruthy();
      expect(mocks.check).toHaveBeenCalledWith({
        changes: true,
        signal: expect.anything(),
      });
      expect(screen.getByText(two)).toBeTruthy();
      expect(screen.getByText(one)).toBeTruthy();
      expect(screen.getByText(added)).toBeTruthy();
      expect(screen.getByText(fixed)).toBeTruthy();
      expect(screen.getByText("Сравнение снимков")).toBeTruthy();
      expect(screen.queryByText("Фильтр заданий")).toBeNull();
      fireEvent.click(screen.getByText("Очередь"));
      expect(screen.getByText("Фильтр заданий")).toBeTruthy();
      expect(screen.getByText("Сохранение масштаба")).toBeTruthy();
      const latest = screen.getByRole("treeitem", { name: /1\.4\.2 Снимки/ });
      fireEvent.keyDown(latest, { key: "ArrowLeft" });
      expect(screen.queryByText("Сравнение снимков")).toBeNull();
      expect(screen.getByText("Фильтр заданий")).toBeTruthy();
      expect(mocks.openExternal).not.toHaveBeenCalled();
      view.unmount();
      render(tree(createStore(), language));
      expect(mocks.success).toHaveBeenCalledTimes(1);
    },
  );

  it("оставляет ссылку на новый релиз и открывает историю установки из меню", async () => {
    setVersion(installed);
    mocks.check.mockResolvedValue({
      ...installed,
      changes: { complete: true, releases: [] },
    });
    renderNotice();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByText("Открыть релиз"));
    expect(mocks.openExternal).toHaveBeenCalledWith(installed.releaseUrl);
    fireEvent.click(screen.getByText("Что нового"));
    expect(
      await screen.findByText("Описаний изменений пока нет."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Закрыть" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(badge()).not.toBeNull();
  });

  it("различает ошибку, частичный ответ и выпуск без описания", async () => {
    const offline = {
      ...installed,
      releaseUrl: null,
      latestVersion: null,
      updateAvailable: false,
    };
    setVersion(offline);
    mocks.check
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        ...offline,
        changes: { complete: false, releases: [first] },
      })
      .mockResolvedValueOnce({
        ...offline,
        changes: { complete: true, releases: [first, { ...second, body: "" }] },
      });
    renderNotice();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByText("Что нового"));
    await screen.findByText("Не удалось загрузить список изменений.");
    fireEvent.click(screen.getByText("Повторить"));
    await screen.findByText("Не удалось загрузить часть выпусков.");
    expect(screen.getByText("Сравнение снимков")).toBeTruthy();
    fireEvent.click(screen.getByText("Повторить"));
    fireEvent.click(await screen.findByText("Очередь"));
    expect(screen.getByText("Описаний изменений пока нет.")).toBeTruthy();
    expect(screen.queryByText("0 изменений")).toBeNull();
    expect(screen.queryByText("Повторить")).toBeNull();
  });

  it("не показывает заметки другого обновления и использует форму множественного числа", async () => {
    const many = { ...first, body: "- Пункт\n".repeat(11) };
    setVersion(installed);
    mocks.check
      .mockResolvedValueOnce({
        ...installed,
        currentVersion: "1.4.3",
        changes: { complete: true, releases: [many] },
      })
      .mockResolvedValueOnce({
        ...installed,
        changes: { complete: true, releases: [many] },
      });
    renderNotice();
    fireEvent.click(updateButton());
    fireEvent.click(screen.getByText("Что нового"));
    fireEvent.click(await screen.findByText("Повторить"));
    expect(await screen.findByText("11 изменений")).toBeTruthy();
  });

  it("без известной прошлой версии сохраняет обычную проверку", () => {
    setVersion(versionResponse({ installKind: "desktop" }));
    renderNotice();
    fireEvent.click(updateButton());
    expect(mocks.success).not.toHaveBeenCalled();
    expect(screen.queryByText("Что нового")).toBeNull();
    expect(screen.getByText("Открыть релиз")).toBeTruthy();
  });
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
      .mockResolvedValueOnce("started");
    let publish: (progress: PultDesktopUpdateProgress) => void = () => {};
    mocks.desktop.mockReturnValue({
      version: "0.40.0",
      platform: "macos",
      installUpdate,
      getUpdateProgress: async () => null,
      onUpdateProgress: (listener: typeof publish) => {
        publish = listener;
        return () => {};
      },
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
    await vi.waitFor(() => expect(installUpdate).toHaveBeenCalledTimes(2));
    act(() => publish({ phase: "preparing", version: "0.52.0" }));
    expect(screen.queryByRole("button", { name: "Обновить Pult" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Проверить обновления" }),
    ).toBeNull();
  });

  describe("ход обновления", () => {
    let publish: (progress: PultDesktopUpdateProgress) => void;
    const downloading: PultDesktopUpdateProgress = {
      phase: "downloading",
      version: "0.52.0",
      receivedBytes: 68e6,
      totalBytes: 165e6,
    };
    function start(initial: PultDesktopUpdateProgress | null) {
      setVersion(
        versionResponse({ installKind: "desktop", upgradeCommand: "" }),
      );
      mocks.desktop.mockReturnValue({
        version: "0.40.0",
        platform: "macos",
        installUpdate: vi.fn(),
        getUpdateProgress: async () => initial,
        onUpdateProgress: (listener: typeof publish) => {
          publish = listener;
          return () => {};
        },
      });
      renderNotice();
    }

    it("виден на кнопке без открытия карточки и сохраняется после перезагрузки окна", async () => {
      start(downloading);
      await screen.findByText("41%");
      expect(
        screen.getByRole("button", { name: "Скачиваем Pult 0.52.0…" }),
      ).toBe(updateButton());
      expect(screen.queryByTestId("sidebar-update-card")).toBeNull();
      expect(screen.queryByTestId("sidebar-update-dot")).toBeNull();
    });

    it("показывает полосу загрузки, затем треды, которых ждёт установщик", () => {
      start(null);
      act(() => publish(downloading));
      fireEvent.click(updateButton());
      expect(
        screen.getByRole("progressbar").getAttribute("aria-valuenow"),
      ).toBe("41");
      expect(screen.getByText("68 из 165 МБ")).toBeTruthy();
      act(() =>
        publish({
          phase: "waiting",
          version: "0.52.0",
          threads: ["Альфа", "Бета", "Гамма", "Дельта", "Эпсилон"].map(
            (title, index) => ({ id: `thr_${index}`, title }),
          ),
        }),
      );
      expect(screen.queryByRole("progressbar")).toBeNull();
      expect(screen.getByText("Гамма")).toBeTruthy();
      expect(screen.queryByText("Дельта")).toBeNull();
      expect(screen.getByText("и ещё 2 треда")).toBeTruthy();
      expect(updateButton().textContent).toContain("5");
      act(() => publish({ phase: "restarting", version: "0.52.0" }));
      expect(screen.getByRole("status").textContent).toBe(
        "Перезапускаем Pult. Окно откроется само.",
      );
    });

    it.each([
      [
        "downloading",
        "Не удалось скачать обновление. Проверь сеть и попробуй ещё раз.",
      ],
      [
        "waiting",
        "Не удалось обновить Pult. Открой релиз для ручной установки.",
      ],
    ] as const)(
      "после сбоя на шаге %s объясняет причину и даёт повторить",
      (step, message) => {
        start(null);
        act(() => publish({ phase: "failed", version: "0.52.0", step }));
        expect(screen.getByRole("button", { name: message })).toBe(
          updateButton(),
        );
        fireEvent.click(updateButton());
        expect(screen.getByRole("status").textContent).toBe(message);
        expect(
          screen
            .getByRole("button", { name: "Попробовать снова" })
            .hasAttribute("disabled"),
        ).toBe(false);
      },
    );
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
