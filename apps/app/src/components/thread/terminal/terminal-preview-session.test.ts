// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { attachPreviewSession } from "./terminal-preview-session";
import { makeTerminalSession } from "@/test/fixtures/terminal-sessions";

afterEach(() => vi.unstubAllGlobals());

it("подключается к заданному PTY, подтверждает разобранный вывод и закрывает только сокет", async () => {
  const send = vi.fn();
  const close = vi.fn();
  class Socket {
    static current: Socket;
    readyState = 1;
    send = send;
    close = close;
    onmessage: ((event: MessageEvent) => void) | null = null;
    onopen: ((event: Event) => void) | null = null;
    constructor(readonly url: string) {
      Socket.current = this;
    }
    receive(message: unknown) {
      this.onmessage?.(
        new MessageEvent("message", { data: JSON.stringify(message) }),
      );
    }
  }
  vi.stubGlobal("WebSocket", Socket);
  const controller = new AbortController();
  const disposeResize = vi.fn();
  const reset = vi.fn();
  const parsed: Array<() => void> = [];
  const echo = (data: string | Uint8Array, done?: () => void) => {
    input("response");
    if (done) parsed.push(done);
  };
  const terminal = {
    cols: 40,
    rows: 10,
    write: echo,
    reset,
    onResize: () => ({ dispose: disposeResize }),
  };
  const input = attachPreviewSession(
    terminal,
    "term_preview",
    controller.signal,
    vi.fn(),
  );
  try {
    const socket = Socket.current;
    expect(new URL(socket.url).pathname).toBe("/ws/terminals/term_preview");
    socket.onopen?.(new Event("open"));
    socket.receive({
      type: "attached",
      session: makeTerminalSession({ id: "term_preview" }),
      replayStartSeq: 0,
      nextSeq: 1,
    });
    send.mockClear();
    const chunk = (seq: number) => ({
      type: "output",
      chunk: { seq, dataBase64: "QQ==" },
    });
    socket.receive(chunk(0));
    expect(send).not.toHaveBeenCalled();
    parsed.shift()?.();
    await Promise.resolve();
    expect(send.mock.calls.map(([s]) => JSON.parse(s))).toEqual([
      { type: "ack", nextSeq: 1 },
    ]);
    send.mockClear();
    socket.receive(chunk(1));
    expect(send.mock.calls.map(([s]) => JSON.parse(s))).toEqual([
      { type: "input", dataBase64: btoa("response") },
    ]);
    parsed.shift()?.();
    socket.receive(chunk(1));
    expect(parsed).toHaveLength(0);
    socket.receive(chunk(3));
    expect(reset).toHaveBeenCalledOnce();
    parsed.shift()?.();
  } finally {
    controller.abort();
  }
  expect(close).toHaveBeenCalledOnce();
  expect(disposeResize).toHaveBeenCalledOnce();
});
