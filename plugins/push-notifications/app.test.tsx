// @vitest-environment jsdom
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { experimental_makeActionContext } from "@pult/plugin-sdk/testing";
import { useLayoutEffect } from "react";
import type {
  PluginThreadAction,
  PluginThreadActionTarget,
} from "@pult/plugin-sdk/app";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pushNotificationsRpcContract } from "./contract.js";
import type { ThreadNotificationInputs } from "./preferences.js";

const app = await loadPluginApp(() => import("./app.js"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("Доставка уведомлений", () => {
  it.each([
    { foregroundMode: undefined, routeThread: "thr_open", expected: 0 },
    { foregroundMode: "full", routeThread: "thr_other", expected: 1 },
    { foregroundMode: "full", routeThread: null, expected: 1 },
    { foregroundMode: "quiet", routeThread: "thr_other", expected: 0 },
    { foregroundMode: "off", routeThread: "thr_other", expected: 0 },
  ])(
    "показывает $expected уведомлений для маршрута $routeThread в режиме $foregroundMode",
    async ({ foregroundMode, routeThread, expected }) => {
      const shown: string[] = [];
      vi.stubGlobal(
        "Notification",
        class {
          static permission = "granted";
          close = vi.fn();
          constructor(title: string) {
            shown.push(title);
          }
        },
      );
      vi.stubGlobal("isSecureContext", true);
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      const view = renderSlot(
        app.appOverlays[0]!,
        {},
        {
          settings: {
            webEnabled: true,
            ...(foregroundMode === undefined ? {} : { foregroundMode }),
          },
          context: { threadId: routeThread },
          sidebarSplitLayout:
            routeThread === null
              ? {
                  panes: [
                    {
                      paneId: "left",
                      rect: { x: 0, y: 0, width: 0.5, height: 1 },
                      threadId: "thr_open",
                      isFocused: true,
                    },
                    {
                      paneId: "right",
                      rect: { x: 0.5, y: 0, width: 0.5, height: 1 },
                      threadId: "thr_other",
                      isFocused: false,
                    },
                  ],
                }
              : undefined,
        },
      );
      await view.emitRealtime("notification", {
        id: "event-1",
        title: "Finished",
        body: "Ready",
        threadId: "thr_open",
        channels: ["web"],
        actions: null,
      });
      await waitFor(() => expect(shown).toHaveLength(expected));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(shown).toHaveLength(expected);
    },
  );

  it.each([
    [{}, "Glass"],
    [{ macSound: "Ripple" }, "Ripple"],
    [{ macSound: "Tick" }, "Tick"],
  ] as const)(
    "при настройках %j передаёт звук %s только для фоновой панели",
    async (settings, sound) => {
      vi.stubGlobal("Notification", { permission: "granted" });
      vi.stubGlobal("isSecureContext", true);
      const showNotification = vi.fn(async () => false);
      vi.stubGlobal("pultDesktop", { platform: "macos", showNotification });
      vi.spyOn(document, "hasFocus").mockReturnValue(true);
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      const rect = { x: 0, y: 0, width: 1, height: 1 };
      const view = renderSlot(
        app.appOverlays[0]!,
        {},
        {
          settings: { desktopEnabled: true, ...settings },
          context: { threadId: "draft" },
          sidebarSplitLayout: {
            panes: [
              { paneId: "left", rect, isFocused: false, threadId: "draft" },
              { paneId: "right", rect, isFocused: true, threadId: "review" },
            ],
          },
        },
      );
      for (const id of ["review", "draft"]) {
        await view.emitRealtime("notification", {
          id,
          threadId: id,
          title: "Ready",
          body: "",
          channels: ["desktop"],
          actions: null,
        });
      }
      await waitFor(() => expect(showNotification).toHaveBeenCalledOnce());
      expect(showNotification).toHaveBeenCalledWith({
        tag: "pult-draft",
        title: "Ready",
        body: "",
        sound,
      });
    },
  );

  it("закрывает уведомление после сигнала о прочтении", async () => {
    const closed: string[] = [];
    vi.stubGlobal(
      "Notification",
      class {
        static permission = "granted";
        readonly tag: string;
        constructor(_title: string, options: NotificationOptions) {
          this.tag = options.tag ?? "";
        }
        close() {
          closed.push(this.tag);
        }
      },
    );
    vi.stubGlobal("isSecureContext", true);
    const view = renderSlot(
      app.appOverlays[0]!,
      {},
      { settings: { webEnabled: true } },
    );
    for (const threadId of ["thr_read", "thr_other"]) {
      await view.emitRealtime("notification", {
        id: `event-${threadId}`,
        title: "Finished",
        body: "Ready",
        threadId,
        channels: ["web"],
        actions: null,
      });
    }
    await view.emitRealtime("notification-dismiss", { threadId: "thr_read" });
    await waitFor(() => expect(closed).toEqual(["pult-thr_read"]));
  });
});

describe("Настройки уведомлений устройства", () => {
  it("запрашивает разрешение по нажатию и запускает проверку через сервер", async () => {
    const requestPermission = vi.fn(async () => "granted");
    vi.stubGlobal("Notification", { permission: "default", requestPermission });
    vi.stubGlobal("isSecureContext", true);
    const view = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        settings: { webEnabled: true },
        rpc: { "notifications.test": () => ({ ok: true }) },
      },
    );
    expect(requestPermission).not.toHaveBeenCalled();
    fireEvent.click(
      await view.findByRole("button", { name: "Allow notifications" }),
    );
    fireEvent.click(
      await view.findByRole("button", { name: "Send test notification" }),
    );
    await waitFor(() =>
      expect(view.inspection.rpcCalls).toEqual([
        { method: "notifications.test", input: { channel: "web" } },
      ]),
    );
  });

  it.each([
    [
      "ru",
      "Ждём подключения",
      "Отправить тестовое уведомление",
      "Проверь подключение",
      "Тест отправлен",
    ],
    [
      "en",
      "Waiting for the server",
      "Send test notification",
      "Check your connection",
      "Test sent",
    ],
  ] as const)(
    "отличает переподключение от ошибки отправки и сбрасывает ошибку после повтора (%s)",
    async (language, waiting, test, error, sent) => {
      vi.stubGlobal("Notification", { permission: "granted" });
      vi.stubGlobal("isSecureContext", true);
      let fail = true;
      const view = renderSlot(
        app.settingsSections[0]!,
        {},
        {
          uiPreferences: { "appearance.language": language },
          realtimeConnectionState: "reconnecting",
          settings: { webEnabled: true },
          rpc: {
            "notifications.test": () => {
              if (fail) throw new Error("offline");
              return { ok: true };
            },
          },
        },
      );
      expect(view.getByText(waiting, { exact: false })).toBeTruthy();
      await view.behavior.setRealtimeConnectionState("connected");
      expect(view.queryByText(waiting, { exact: false })).toBeNull();
      const button = view.getByRole("button", { name: test });
      fireEvent.click(button);
      expect((await view.findByRole("alert")).textContent).toContain(error);
      fail = false;
      fireEvent.click(button);
      await view.findByText(sent, { exact: false });
      expect(view.queryByRole("alert")).toBeNull();
    },
  );

  it("не выдаёт недоступные настройки за отключённый канал", () => {
    const view = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        uiPreferences: { "appearance.language": "ru" },
      },
    );
    expect(view.getByRole("alert").textContent).toContain(
      "Настройки уведомлений недоступны",
    );
    expect(view.queryByRole("button")).toBeNull();
    expect(view.queryByText(/Включи/)).toBeNull();
  });

  it("сообщает об ошибке запроса и обновляет разрешение после возврата в окно", async () => {
    const permission = {
      permission: "default",
      requestPermission: vi.fn().mockRejectedValue(new Error("denied")),
    };
    vi.stubGlobal("Notification", permission);
    vi.stubGlobal("isSecureContext", true);
    const view = renderSlot(
      app.settingsSections[0]!,
      {},
      {
        uiPreferences: { "appearance.language": "ru" },
        settings: { webEnabled: true },
      },
    );
    fireEvent.click(
      view.getByRole("button", { name: "Разрешить уведомления" }),
    );
    expect((await view.findByRole("alert")).textContent).toContain(
      "Не удалось запросить разрешение",
    );
    permission.permission = "denied";
    fireEvent.focus(window);
    expect(view.getByRole("status").textContent).toContain(
      "Уведомления заблокированы",
    );
    expect(view.queryByRole("alert")).toBeNull();
    expect(view.queryByRole("button")).toBeNull();
    expect(permission.requestPermission).toHaveBeenCalledOnce();
  });

  it("объясняет запрет без повторного запроса", async () => {
    const requestPermission = vi.fn();
    vi.stubGlobal("Notification", { permission: "denied", requestPermission });
    vi.stubGlobal("isSecureContext", true);
    const view = renderSlot(
      app.settingsSections[0]!,
      {},
      { settings: { webEnabled: true } },
    );
    expect(await view.findByText(/Notifications are blocked/)).toBeTruthy();
    expect(view.queryByRole("button")).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
  });
});

const { experimental_useAppPanel, usePultNavigate, useSdk } =
  await import("@pult/plugin-sdk/app");
const { notificationsThreadAction } = await import("./notificationsAction.js");

function makeTarget(
  overrides: Partial<PluginThreadActionTarget> = {},
): PluginThreadActionTarget {
  return {
    id: "thr_top",
    projectId: "proj_test",
    parentThreadId: null,
    parentNotifications: "auto",
    archivedAt: null,
    pinnedAt: null,
    snoozedUntil: null,
    sectionId: null,
    isUnread: false,
    isHidden: false,
    status: "idle",
    environment: null,
    ...overrides,
  };
}

type ItemFor = (thread: PluginThreadActionTarget) => PluginThreadAction | null;
type BulkItemFor = (
  threads: readonly PluginThreadActionTarget[],
) => PluginThreadAction | null;

function Probe({
  threadIds,
  onItem,
}: {
  threadIds: readonly string[];
  onItem(item: ItemFor, bulkItem: BulkItemFor): void;
}) {
  const data = notificationsThreadAction.useData!({ threadIds });
  const sdk = useSdk();
  const navigate = usePultNavigate();
  const panel = experimental_useAppPanel();
  useLayoutEffect(() => {
    onItem(
      (thread) =>
        notificationsThreadAction.item({
          thread,
          data,
          ...experimental_makeActionContext({ sdk, navigate, panel }),
        }),
      (threads) =>
        notificationsThreadAction.experimental_bulkItem?.({
          threads,
          data,
          ...experimental_makeActionContext({ sdk, navigate, panel }),
        }) ?? null,
    );
  });
  return null;
}

function renderNotifications(
  stored: Record<string, ThreadNotificationInputs>,
  threadIds: readonly string[],
  options: { ru?: boolean; offline?: () => boolean } = {},
) {
  let itemFor: ItemFor | null = null;
  let bulkItemFor: BulkItemFor | null = null;
  const onItem = (next: ItemFor, nextBulk: BulkItemFor) => {
    itemFor = next;
    bulkItemFor = nextBulk;
  };
  let current = stored;
  const listInput =
    pushNotificationsRpcContract["threadNotifications.keyed"].input;
  const view = renderSlot(
    { component: Probe },
    { threadIds, onItem },
    {
      experimental_rpcContract: {
        "threadNotifications.keyed":
          pushNotificationsRpcContract["threadNotifications.keyed"],
        "threadNotifications.set":
          pushNotificationsRpcContract["threadNotifications.set"],
      },
      settings: { defaultLevel: "all", childLevel: "input-only" },
      uiPreferences: { "appearance.language": options.ru ? "ru" : "en" },
      rpc: {
        "threadNotifications.keyed": async (input) => {
          if (options.offline?.()) throw new Error("offline");
          const threads = Object.fromEntries(
            listInput
              .parse(input)
              .keys.map((id) => [
                id,
                current[id] ?? { own: "inherit", ancestorCap: null },
              ]),
          );
          return threads;
        },
        "threadNotifications.set": (input) => {
          const { threadId, level } =
            pushNotificationsRpcContract["threadNotifications.set"].input.parse(
              input,
            );
          const saved = { own: level, ancestorCap: null };
          current = { ...current, [threadId]: saved };
          return saved;
        },
      },
    },
  );
  const item = (overrides: Partial<PluginThreadActionTarget> = {}) =>
    itemFor?.(makeTarget(overrides)) ?? null;
  const summary = (overrides: Partial<PluginThreadActionTarget> = {}) => {
    const action = item(overrides);
    return action === null
      ? null
      : {
          detail: action.detail ?? null,
          icon: action.icon,
          hint: action.choices?.hint ?? null,
          selected:
            action.choices?.items.find((choice) => choice.selected)?.id ?? null,
        };
  };
  const bulkItem = (targets: readonly Partial<PluginThreadActionTarget>[]) =>
    bulkItemFor?.(targets.map(makeTarget)) ?? null;
  return {
    view,
    item,
    bulkItem,
    summary,
    stored: () => current,
    show(ids: readonly string[]) {
      view.rerender(<Probe threadIds={ids} onItem={onItem} />);
    },
    restore(next: Record<string, ThreadNotificationInputs>) {
      current = next;
    },
  };
}

describe("Действие с уведомлениями треда", () => {
  it("не выдаёт настройку по умолчанию за сохранённую при загрузке и ошибке", async () => {
    let offline = true;
    const { item, summary, bulkItem } = renderNotifications(
      { thr_top: { own: "muted", ancestorCap: null } },
      ["thr_top"],
      { ru: true, offline: () => offline },
    );
    expect(summary()).toMatchObject({
      detail: "Загрузка…",
      icon: "BellDot",
      selected: null,
    });
    await waitFor(() =>
      expect(summary()?.detail).toBe("Уведомления недоступны"),
    );
    expect(item()?.choices?.items).toEqual([
      { id: "retry", label: "Повторить" },
    ]);
    expect(bulkItem([{ id: "thr_top" }])?.icon).toBe("BellDot");
    offline = false;
    await act(() => item()!.run({ value: "retry", requestRename: () => {} }));
    await waitFor(() =>
      expect(summary()).toMatchObject({
        detail: "Выключены",
        icon: "push-notifications/off",
        selected: "muted",
      }),
    );
    expect(item()?.choices?.items.some(({ id }) => id === "retry")).toBe(false);
  });

  it("показывает уровень выборки и применяет выбор ко всем активным тредам", async () => {
    const { bulkItem, stored } = renderNotifications(
      {
        thr_a: { own: "muted", ancestorCap: null },
        thr_b: { own: "muted", ancestorCap: null },
        thr_c: { own: "all", ancestorCap: null },
      },
      ["thr_a", "thr_b", "thr_c", "thr_d"],
    );
    const shared = [{ id: "thr_a" }, { id: "thr_b" }];
    await waitFor(() => expect(bulkItem(shared)?.detail).toBe("Muted"));
    expect(
      bulkItem(shared)?.choices?.items.find((choice) => choice.selected)?.id,
    ).toBe("muted");
    const mixed = bulkItem([{ id: "thr_a" }, { id: "thr_c" }]);
    expect(mixed?.detail).toBe("Mixed");
    expect(mixed?.icon).toBe("BellDot");
    expect(mixed?.choices?.items.some((choice) => choice.selected)).toBe(false);
    expect(
      bulkItem([
        { id: "thr_a", archivedAt: 1 },
        { id: "thr_b", archivedAt: 1 },
      ]),
    ).toBeNull();
    await act(() =>
      bulkItem([
        { id: "thr_a" },
        { id: "thr_c" },
        { id: "thr_d", archivedAt: 1 },
      ])!.run({ value: "input-only", requestRename: () => {} }),
    );
    expect(stored()).toMatchObject({
      thr_a: { own: "input-only" },
      thr_b: { own: "muted" },
      thr_c: { own: "input-only" },
    });
    expect(stored()).not.toHaveProperty("thr_d");
  });

  it("определяет уровень и подсказку для каждого видимого треда", async () => {
    const { summary } = renderNotifications(
      {
        thr_top: { own: "muted", ancestorCap: null },
        thr_child: {
          own: "inherit",
          ancestorCap: { level: "muted", threadId: "thr_top" },
        },
        thr_grandchild: {
          own: "inherit",
          ancestorCap: { level: "muted", threadId: "thr_top" },
        },
      },
      ["thr_child", "thr_grandchild", "thr_new", "thr_other", "thr_top"],
    );
    await waitFor(() => expect(summary()?.selected).toBe("muted"));
    expect(summary()).toEqual({
      detail: "Muted",
      icon: "push-notifications/off",
      hint: null,
      selected: "muted",
    });
    expect(summary({ id: "thr_child", parentThreadId: "thr_top" })).toEqual({
      detail: "Muted",
      icon: "push-notifications/off",
      hint: "Limited by a parent thread",
      selected: "inherit",
    });
    expect(
      summary({ id: "thr_grandchild", parentThreadId: "thr_child" }),
    ).toEqual({
      detail: "Muted",
      icon: "push-notifications/off",
      hint: "Limited by an ancestor thread",
      selected: "inherit",
    });
    expect(summary({ id: "thr_other", parentThreadId: "thr_top" })).toEqual({
      detail: "Needs input only",
      icon: "BellDot",
      hint: null,
      selected: "inherit",
    });
    expect(summary({ id: "thr_new" })).toEqual({
      detail: "All activity",
      icon: "push-notifications/ringing",
      hint: null,
      selected: "inherit",
    });
    expect(summary({ id: "thr_unshown" })).toEqual({
      detail: "All activity",
      icon: "push-notifications/ringing",
      hint: null,
      selected: "inherit",
    });
    expect(summary({ archivedAt: 1 })).toBeNull();
  });

  it("показывает сохранённый уровень восстановленного треда без перезагрузки", async () => {
    const { show, summary } = renderNotifications(
      { thr_top: { own: "muted", ancestorCap: null } },
      [],
    );
    expect(summary({ archivedAt: 1 })).toBeNull();
    show(["thr_top"]);
    await waitFor(() => expect(summary()?.selected).toBe("muted"));
  });

  it("обновляет уровни после локального и внешнего изменения", async () => {
    const { view, item, summary, restore } = renderNotifications({}, [
      "thr_top",
    ]);
    await waitFor(() => expect(summary()?.selected).toBe("inherit"));
    await act(() => item()!.run({ value: "muted", requestRename: () => {} }));
    await waitFor(() => expect(summary()?.selected).toBe("muted"));
    restore({ thr_top: { own: "all", ancestorCap: null } });
    await view.behavior.experimental_invalidateRpc(["thread:thr_top"]);
    await waitFor(() => expect(summary()?.selected).toBe("all"));
  });
  it("учитывает ограничение предка, изменённое другим клиентом", async () => {
    const { view, summary, restore } = renderNotifications({}, [
      "thr_child",
      "thr_top",
    ]);
    await waitFor(() => expect(summary()?.selected).toBe("inherit"));
    const child = { id: "thr_child", parentThreadId: "thr_top" };
    expect(summary(child)?.detail).toBe("Needs input only");

    restore({
      thr_top: { own: "muted", ancestorCap: null },
      thr_child: {
        own: "inherit",
        ancestorCap: { level: "muted", threadId: "thr_top" },
      },
    });
    await view.behavior.experimental_invalidateRpc([
      "thread:thr_top",
      "thread:thr_child",
    ]);
    expect(summary(child)).toMatchObject({
      detail: "Muted",
      hint: "Limited by a parent thread",
    });
    expect(summary()?.selected).toBe("muted");
  });
});
