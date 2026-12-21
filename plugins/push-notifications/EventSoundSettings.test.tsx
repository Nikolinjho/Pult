// @vitest-environment jsdom
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";
import { afterEach, describe, expect, it, vi } from "vitest";
import { macEventSoundSchema } from "@pult/desktop-contract";
import {
  DEFAULT_EVENT_SOUNDS,
  pushNotificationsRpcContract,
} from "./contract.js";
import { toneSamples } from "./event-tones.js";

const app = await loadPluginApp(() => import("./app.js"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function mountSounds(language: "ru" | "en", refuse = false) {
  let sounds = { ...DEFAULT_EVENT_SOUNDS };
  return renderSlot(
    app.settingsSections.find(
      (section) => section.id === "notification-sounds",
    )!,
    {},
    {
      uiPreferences: { "appearance.language": language },
      settings: { macSound: "Auto" },
      experimental_rpcContract: pushNotificationsRpcContract,
      rpc: {
        "notificationSounds.get": () => sounds,
        "notificationSounds.set": (input) => {
          if (refuse) throw new Error("offline");
          const { kind, sound } =
            pushNotificationsRpcContract["notificationSounds.set"].input.parse(
              input,
            );
          sounds = { ...sounds, [kind]: sound };
          return { ok: true };
        },
      },
    },
  );
}

describe("Настройка звуков событий", () => {
  it("сохраняет выбор без воспроизведения и отключает динамик в режиме без звука", async () => {
    const createAudio = vi.fn();
    vi.stubGlobal("AudioContext", createAudio);
    const view = mountSounds("ru");
    const trigger = await view.findByRole("button", {
      name: "Нужен ответ – Две ноты",
    });
    expect(trigger.textContent).toBe("Две ноты");
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(
      await view.findByRole("menuitemradio", { name: "Без звука" }),
    );
    await waitFor(() => expect(trigger.textContent).toBe("Без звука"));
    expect(view.getByRole("button", { name: "Нужен ответ – Без звука" })).toBe(
      trigger,
    );
    expect(
      view
        .getByRole("button", { name: "Послушать – Нужен ответ" })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(
      view.getByRole("button", { name: "Ошибка – Спуск" }).textContent,
    ).toBe("Спуск");
    expect(
      view.getByRole("button", { name: "Работа завершена – Звон" }).textContent,
    ).toBe("Звон");
    expect(view.inspection.rpcCalls).toContainEqual({
      method: "notificationSounds.set",
      input: { kind: "pending-interaction", sound: "Silent" },
    });
    expect(createAudio).not.toHaveBeenCalled();
  });

  it("проигрывает выбранный сигнал только локально и закрывает аудиоконтекст", async () => {
    const start = vi.fn();
    const close = vi.fn(async () => undefined);
    const copyToChannel = vi.fn();
    vi.stubGlobal(
      "AudioContext",
      class {
        resume = async () => undefined;
        close = close;
        createBuffer = () => ({ copyToChannel });
        createBufferSource = () => ({ connect: vi.fn(), start });
      },
    );
    const view = mountSounds("en");
    const trigger = await view.findByRole("button", {
      name: "Error – Descending",
    });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Chime" }));
    await waitFor(() => expect(trigger.textContent).toBe("Chime"));
    expect(start).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Preview – Error" }));
    });
    expect(start).toHaveBeenCalledOnce();
    expect(copyToChannel).toHaveBeenCalledWith(toneSamples("Chime"), 0);
    expect(
      view.inspection.rpcCalls.some(
        ({ method }) => method === "notifications.test",
      ),
    ).toBe(false);
    view.unmount();
    expect(close).toHaveBeenCalledOnce();
  });

  it("возвращает прежний звук при ошибке записи и сообщает о блокировке воспроизведения", async () => {
    vi.stubGlobal(
      "AudioContext",
      class {
        resume = async () => {
          throw new Error("blocked");
        };
        close = async () => undefined;
      },
    );
    const view = mountSounds("ru", true);
    const trigger = await view.findByRole("button", { name: "Ошибка – Спуск" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await view.findByRole("menuitemradio", { name: "Звон" }));
    await view.findByText(/Не удалось сохранить звук/);
    expect(trigger.textContent).toBe("Спуск");
    fireEvent.click(view.getByRole("button", { name: "Послушать – Ошибка" }));
    await view.findByText(/Не удалось воспроизвести звук/);
  });
});

describe("Звуки уведомлений на Mac", () => {
  it.each([
    { kind: "pending-interaction", eventSound: "Chime", expected: "Chime" },
    { kind: "thread-error", eventSound: "Silent", expected: "Silent" },
    { kind: "thread-error", eventSound: null, expected: "Descending" },
    { kind: "turn-finished", eventSound: "TwoNotes", expected: "TwoNotes" },
    { kind: "message", eventSound: null, expected: "Glass" },
    {
      kind: "turn-finished",
      eventSound: "Chime",
      macSound: "Silent",
      expected: "Silent",
    },
    {
      kind: "thread-error",
      eventSound: "Descending",
      macSound: "Tick",
      expected: "Tick",
    },
    {
      kind: "pending-interaction",
      eventSound: "TwoNotes",
      legacy: true,
      expected: "Ripple",
    },
  ])(
    "передаёт $expected для $kind при выборе $eventSound",
    async ({ kind, eventSound, expected, macSound, legacy }) => {
      vi.stubGlobal("Notification", { permission: "granted" });
      vi.stubGlobal("isSecureContext", true);
      const showActionableNotification = vi.fn(async () => ({
        kind: "closed",
      }));
      const showNotification = vi.fn(async () => false);
      vi.stubGlobal("pultDesktop", {
        platform: "macos",
        showNotification,
        showActionableNotification,
        notificationEventSounds: legacy
          ? undefined
          : macEventSoundSchema.options,
      });
      const view = renderSlot(
        app.appOverlays[0]!,
        {},
        {
          settings: { desktopEnabled: true, macSound: macSound ?? "Auto" },
        },
      );
      const actions =
        kind === "pending-interaction"
          ? {
              interactionId: "question",
              buttons: [],
              reply: { placeholder: "Reply" },
            }
          : null;
      await view.emitRealtime("notification", {
        id: "event",
        kind,
        eventSound,
        title: "Test",
        body: "",
        threadId: "thread",
        channels: ["desktop"],
        actions,
      });
      const show = actions ? showActionableNotification : showNotification;
      await waitFor(() =>
        expect(show).toHaveBeenCalledWith(
          expect.objectContaining({ sound: expected }),
        ),
      );
      expect(
        showActionableNotification.mock.calls.length +
          showNotification.mock.calls.length,
      ).toBe(1);
    },
  );
});
