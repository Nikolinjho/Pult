import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_useUiPreference,
  useRealtimeConnectionState,
  usePultNavigate,
  usePultContext,
  useRealtime,
  useRpc,
  useSettings,
  useSidebarSplitLayout,
} from "@pult/plugin-sdk/app";
import {
  CLIENT_NOTIFICATION_CHANNEL,
  CLIENT_NOTIFICATION_DISMISS_CHANNEL,
  foregroundModeSchema,
  macSoundSettingSchema,
  type pushNotificationsRpcContract,
} from "./contract.js";
import {
  clientChannel,
  createClientDelivery,
  notificationPermission,
} from "./client.js";
import { Button } from "@/components/ui/button";
import { EventSoundSettings } from "./EventSoundSettings.js";
import { notificationsThreadAction } from "./notificationsAction.js";

function NotificationDelivery() {
  const navigate = usePultNavigate();
  const rpc = useRpc<typeof pushNotificationsRpcContract>();
  const { values } = useSettings();
  const { threadId } = usePultContext();
  const layout = useSidebarSplitLayout();
  const focusedThreadId =
    threadId && layout
      ? (layout.panes.find((pane) => pane.isFocused)?.threadId ?? null)
      : (threadId ?? null);
  const currentThreadId = useRef(focusedThreadId);
  const rpcRef = useRef(rpc);
  useLayoutEffect(() => {
    rpcRef.current = rpc;
  }, [rpc]);
  const delivery = useRef<ReturnType<typeof createClientDelivery> | null>(null);
  useEffect(() => {
    const next = createClientDelivery(
      (id) => navigate.toThread(id),
      () => currentThreadId.current,
      {
        async answer(threadId, interactionId, answer) {
          await rpcRef.current.call("notifications.answer", {
            threadId,
            interactionId,
            answer,
          });
        },
        reportPresence(report) {
          void rpcRef.current
            .call("presence.report", report)
            .catch(() => undefined);
        },
      },
    );
    delivery.current = next;
    return () => {
      delivery.current = null;
      next.dispose();
    };
  }, [navigate]);
  useLayoutEffect(() => {
    currentThreadId.current = focusedThreadId;
    delivery.current?.syncFocus();
  }, [focusedThreadId]);
  useRealtime(CLIENT_NOTIFICATION_CHANNEL, (payload) => {
    const channel = clientChannel();
    const enabled = channel !== null && values?.[`${channel}Enabled`] === true;
    const sound = macSoundSettingSchema.safeParse(values?.macSound);
    const foreground = foregroundModeSchema.safeParse(values?.foregroundMode);
    void delivery.current
      ?.deliver(payload, enabled, sound.data, foreground.data)
      .catch(() => undefined);
  });
  useRealtime(CLIENT_NOTIFICATION_DISMISS_CHANNEL, (payload) => {
    delivery.current?.dismiss(payload);
  });
  return null;
}

function NotificationSettings() {
  const rpc = useRpc<typeof pushNotificationsRpcContract>();
  const { values, isLoading } = useSettings();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const connection = useRealtimeConnectionState();
  const channel = clientChannel();
  const [permission, setPermission] = useState(notificationPermission);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<
    "permission-error" | "test-error" | "sent" | null
  >(null);
  useEffect(() => {
    const refresh = () => {
      const current = notificationPermission();
      if (current !== permission) {
        setPermission(current);
        setResult(null);
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [permission]);
  if (channel === null) return null;
  if (isLoading) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {ru
          ? "Загрузка настроек уведомлений…"
          : "Loading notification settings…"}
      </p>
    );
  }
  if (values === undefined) {
    return (
      <p role="alert" className="text-sm text-destructive-text">
        {ru
          ? "Настройки уведомлений недоступны. Проверь подключение и открой настройки снова."
          : "Notification settings are unavailable. Check your connection and reopen settings."}
      </p>
    );
  }
  const enabled = values[`${channel}Enabled`] === true;
  const status = {
    unsupported: ru
      ? "Системные уведомления недоступны. Открой Pult в браузере с поддержкой уведомлений через HTTPS или localhost."
      : "System notifications are unavailable here. Use a supported browser over HTTPS or localhost.",
    denied: ru
      ? "Уведомления заблокированы. Разреши их в браузере или системных настройках и вернись сюда."
      : "Notifications are blocked. Allow them in your browser or system notification settings, then return here.",
    granted: ru
      ? "Уведомления разрешены. Системные настройки тоже действуют."
      : "Notifications allowed. Your system notification settings also apply.",
    default: ru
      ? "Разреши уведомления на этом устройстве, чтобы получать обновления тредов."
      : "Allow notifications on this device to receive thread updates.",
  }[permission];

  async function requestPermission() {
    setBusy(true);
    setResult(null);
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      setResult("permission-error");
    } finally {
      setBusy(false);
    }
  }

  async function testNotification() {
    if (channel === null) return;
    setBusy(true);
    setResult(null);
    try {
      await rpc.call("notifications.test", { channel });
      setResult("sent");
    } catch {
      setResult("test-error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground" role="status">
        {status}
      </p>
      {enabled && permission === "granted" && connection !== "connected" ? (
        <p role="status" className="text-muted-foreground">
          {ru
            ? "Ждём подключения к серверу. Пока соединения нет, это устройство не получит уведомления."
            : "Waiting for the server connection. This device cannot receive notifications until it connects."}
        </p>
      ) : null}
      {permission === "default" || permission === "granted" ? (
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-9 max-w-full whitespace-normal"
          disabled={busy || !enabled}
          onClick={() =>
            void (permission === "default"
              ? requestPermission()
              : testNotification())
          }
        >
          {permission === "default"
            ? ru
              ? "Разрешить уведомления"
              : "Allow notifications"
            : ru
              ? "Отправить тестовое уведомление"
              : "Send test notification"}
        </Button>
      ) : null}
      {!enabled ? (
        <p className="text-muted-foreground">
          {channel === "web"
            ? ru
              ? "Включи уведомления браузера в настройках выше."
              : "Enable web notifications above to receive updates."
            : ru
              ? "Включи уведомления приложения в настройках выше."
              : "Enable desktop notifications above to receive updates."}
        </p>
      ) : null}
      {enabled && result === "sent" ? (
        <p role="status" className="text-muted-foreground">
          {channel === "web"
            ? ru
              ? "Тест отправлен в подключённые браузеры, где разрешены уведомления."
              : "Test sent to connected browsers with notification permission."
            : ru
              ? "Тест отправлен в подключённые приложения, где разрешены уведомления."
              : "Test sent to connected desktop apps with notification permission."}
        </p>
      ) : null}
      {enabled && (result === "permission-error" || result === "test-error") ? (
        <p role="alert" className="text-destructive-text">
          {result === "permission-error"
            ? ru
              ? "Не удалось запросить разрешение. Проверь настройки уведомлений на устройстве и повтори попытку."
              : "Could not request permission. Check this device’s notification settings and try again."
            : ru
              ? "Не удалось отправить тестовое уведомление. Проверь подключение и повтори отправку."
              : "Could not send the test notification. Check your connection and try again."}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {ru
          ? "Настройки каналов действуют на этом сервере Pult. Каждому браузеру нужно отдельное разрешение. Нажми на уведомление, чтобы открыть тред. На Mac можно подтвердить действие или ответить на одиночный вопрос прямо в уведомлении."
          : "Channel settings apply to this Pult server. Each browser needs permission. Select a notification to open its thread. On a Mac, answer approvals and single questions from the desktop notification."}
      </p>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "delivery",
    component: NotificationDelivery,
  });
  app.slots.settingsSection({
    id: "device",
    title: "Notifications on this device",
    description:
      "Allow notifications or send a test notification to this browser or desktop app.",
    component: NotificationSettings,
  });
  app.slots.settingsSection({
    id: "notification-sounds",
    title: "Background event sounds on macOS",
    description:
      "Choose sounds for input requests, completed turns and errors. The speaker plays a preview on this device.",
    component: EventSoundSettings,
  });
  app.slots.experimental_threadAction(notificationsThreadAction);
});
