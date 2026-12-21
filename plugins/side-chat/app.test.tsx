// @vitest-environment jsdom
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@pult/plugin-sdk/testing/app";

const app = await loadPluginApp(() => import("./app"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SideChatPanel", () => {
  const params = {
    threadId: "thr_fork",
    sourceThreadId: "thr_src",
    sourceMessageText: "the **anchor** message",
    sourceSeqEnd: 7,
  };

  it.each([
    ["en", "Show full message", "Collapse"],
    ["ru", "Показать сообщение целиком", "Свернуть"],
  ] as const)(
    "раскрывает цитату после сужения панели и убирает кнопку после расширения (%s)",
    (language, show, hide) => {
      let resize = () => {};
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: (entries: ResizeObserverEntry[]) => void) {
            resize = () => callback([]);
          }
          observe() {}
          disconnect() {}
        },
      );
      const view = renderSlot(
        app.threadPanelActions[0]!,
        { threadId: "thr_src", environment: null, params },
        { uiPreferences: { "appearance.language": language } },
      );
      expect(view.queryByRole("button", { name: show })).toBeNull();
      const quote = view.getByText(params.sourceMessageText).parentElement!;
      let height = 120;
      Object.defineProperty(quote, "scrollHeight", { get: () => height });
      Object.defineProperty(quote, "clientHeight", { value: 80 });
      act(resize);
      const toggle = view.getByRole("button", { name: show });
      expect(toggle.getAttribute("aria-controls")).toBe(quote.id);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(toggle);
      expect(
        view.getByRole("button", { name: hide }).getAttribute("aria-expanded"),
      ).toBe("true");
      fireEvent.click(quote);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      height = 55;
      act(resize);
      expect(view.queryByRole("button", { name: show })).toBeNull();
    },
  );

  it("не показывает пустую цитату в чате без исходного сообщения", () => {
    const view = renderSlot(
      app.threadPanelActions[0]!,
      {
        threadId: "thr_src",
        environment: null,
        params: { ...params, sourceMessageText: "  " },
      },
      { uiPreferences: { "appearance.language": "ru" } },
    );
    expect(view.queryByText("В ответ на сообщение")).toBeNull();
  });

  it("send-to-main sends the message text to the source thread, queueing it if that thread is busy", async () => {
    const send = vi.fn(async () => ({ ok: true, delivery: "sent" }) as never);
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      { threadId: "thr_src", environment: null, params },
      { rpc: {}, sdk: { threads: { send } } },
    );

    fireEvent.click(slot.getByTestId("pult-thread-chat-action-send-to-main"));

    await waitFor(() => {
      expect(send).toHaveBeenCalledWith({
        threadId: "thr_src",
        mode: "queue-if-active",
        input: [{ type: "text", text: "test message text", mentions: [] }],
        senderThreadId: "thr_fork",
      });
    });
    expect(slot.rpcCalls).toEqual([]);
  });

  it("reports a missing thread reference for malformed params", () => {
    const slot = renderSlot(
      app.threadPanelActions[0]!,
      { threadId: "thr_src", environment: null, params: { bogus: true } },
      { rpc: {} },
    );
    expect(slot.getByRole("alert").textContent).toContain(
      "missing its thread reference",
    );
  });
});
