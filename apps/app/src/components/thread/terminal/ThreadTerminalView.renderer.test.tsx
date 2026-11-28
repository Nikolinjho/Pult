// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import { Terminal as Ghostty } from "ghostty-web";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  terminalClientMessageSchema,
  type TerminalClientMessage,
  type TerminalServerMessage,
} from "@pult/server-contract";
import { Terminal as Xterm } from "@xterm/xterm";
import { appToast } from "@/components/ui/app-toast";
import { makeTerminalSession } from "@/test/fixtures/terminal-sessions";
import { settleLazyModules } from "@/test/lazy-modules";
import * as modules from "./terminal-modules";
import { TerminalRendererPreview } from "./TerminalRendererPreview";
import { ThreadTerminalView } from "./ThreadTerminalView";

const state = vi.hoisted(() => ({
  settings: undefined as { terminalRenderer: "ghostty" | "xterm" } | undefined,
  openFile: vi.fn(),
}));
const sockets: TerminalSocket[] = [];
class TerminalSocket {
  readonly frames: TerminalClientMessage[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor(readonly url: string) {
    sockets.push(this);
    queueMicrotask(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.();
    });
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  send(data: string) {
    this.frames.push(terminalClientMessageSchema.parse(JSON.parse(data)));
  }
  receive(message: TerminalServerMessage) {
    act(() =>
      this.onmessage?.(
        new MessageEvent("message", { data: JSON.stringify(message) }),
      ),
    );
  }
  input() {
    return this.frames
      .filter((frame) => frame.type === "input")
      .map((frame) => Buffer.from(frame.dataBase64, "base64").toString());
  }
}

vi.mock("@/hooks/queries/system-queries", () => ({
  useSystemConfig: () => ({
    data: state.settings && { generalSettings: state.settings },
  }),
}));
vi.mock("@/lib/app-navigation-host", async (load) => ({
  ...(await load<typeof import("@/lib/app-navigation-host")>()),
  useAppNavigationHost: () => ({ openFilePreview: state.openFile }),
}));
vi.mock("@xterm/addon-webgl", () => {
  throw new Error("WebGL unavailable");
});
const session = makeTerminalSession({
  status: "running",
  initialCwd: "/initial",
});

beforeEach(() => {
  vi.stubGlobal("WebSocket", TerminalSocket);
  vi.stubGlobal("pultDesktop", { platform: "macos" });
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  const ctx = new Proxy(
    {
      measureText: () => ({
        width: 8,
        actualBoundingBoxAscent: 9,
        actualBoundingBoxDescent: 3,
      }),
    },
    {
      get: (target, prop) => Reflect.get(target, prop) ?? (() => undefined),
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  state.settings = undefined;
  sockets.length = 0;
});

function pane(
  id = session.id,
  onTitleChange = vi.fn(),
  onOpenLink = vi.fn(() => true),
) {
  return (
    <ThreadTerminalView
      autoFocus={false}
      isPanelOpen
      session={{ ...session, id }}
      onTitleChange={onTitleChange}
      onOpenLink={onOpenLink}
    />
  );
}

function message(message: TerminalServerMessage) {
  sockets.at(-1)!.receive(message);
}

function output(seq: number, data: string | Uint8Array) {
  message({
    type: "output",
    chunk: { seq, dataBase64: Buffer.from(data).toString("base64") },
  });
}

it("ждёт настройки macOS, сохраняет движок открытого терминала и применяет новую настройку к следующему", async () => {
  const view = render(pane());
  await settleLazyModules();
  expect(sockets).toHaveLength(0);
  state.settings = { terminalRenderer: "ghostty" };
  view.rerender(pane());
  await waitFor(() => expect(sockets).toHaveLength(1));
  expect(view.container.querySelector("canvas")).toBeTruthy();
  state.settings = { terminalRenderer: "xterm" };
  view.rerender(pane());
  await settleLazyModules();
  expect(sockets).toHaveLength(1);
  expect(view.container.querySelector(".xterm")).toBeNull();
  view.rerender(pane("second-session"));
  await waitFor(() => expect(sockets).toHaveLength(2));
  expect(view.container.querySelector(".xterm")).toBeTruthy();
  expect(sockets[0]!.readyState).toBe(3);
  expect(sockets).toHaveLength(2);
});

it.each([null, "windows", "linux"])(
  "открывает xterm при выборе Ghostty на клиенте %s",
  async (platform) => {
    vi.stubGlobal("pultDesktop", platform && { platform });
    state.settings = { terminalRenderer: "ghostty" };
    const load = vi.spyOn(modules, "loadGhosttyRuntime");
    const view = render(pane());
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(view.container.querySelector(".xterm")).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
  },
);

it("при ошибке Ghostty показывает причину и подключает xterm к существующему terminalId ровно один раз", async () => {
  state.settings = { terminalRenderer: "ghostty" };
  vi.spyOn(modules, "loadGhosttyRuntime").mockRejectedValueOnce(
    new Error("WASM missing"),
  );
  const warn = vi.spyOn(appToast, "warning").mockReturnValue("fallback");
  const view = render(pane());
  await waitFor(() => expect(sockets).toHaveLength(1));
  expect(warn).toHaveBeenCalledOnce();
  expect(JSON.stringify(warn.mock.calls)).toContain("WASM missing");
  expect(view.container.querySelector(".xterm")).toBeTruthy();
  expect(sockets).toHaveLength(1);
  expect(sockets[0]!.url).toContain(session.id);
});

it("передаёт поток байтов, заголовок, cwd, ввод и ссылки через штатную панель Ghostty", async () => {
  const opened = vi.spyOn(Ghostty.prototype, "open");
  state.settings = { terminalRenderer: "ghostty" };
  const title = vi.fn();
  const link = vi.fn(() => true);
  const view = render(pane(session.id, title, link));
  await waitFor(() => expect(sockets).toHaveLength(1));
  expect(opened).toHaveBeenCalledOnce();
  const terminal = opened.mock.contexts[0];
  if (!(terminal instanceof Ghostty))
    throw new Error("Ожидался открытый терминал Ghostty");
  message({ type: "attached", session, nextSeq: 2, replayStartSeq: 0 });
  const replay = Buffer.from("Цена\x1b]2;прошлое\x07\x1b[6n");
  output(0, replay.subarray(0, 1));
  output(1, replay.subarray(1));
  expect(title).not.toHaveBeenCalled();
  expect(sockets[0]!.input()).toEqual([]);
  expect(terminal.buffer.active.getLine(0)?.translateToString(true)).toBe(
    "Цена",
  );
  const live = Buffer.from("\x1b]0;новый\x1b\\\x1b]7;file:///repo/subdir\x07");
  for (const [idx, byte] of live.entries())
    output(2 + idx, Uint8Array.of(byte));
  expect(title.mock.calls).toEqual([["новый"]]);
  output(
    2 + live.length,
    "\x1b[6n\r\nsrc/foo.ts:12\r\nhttps://example.org/x\r\n\x1b[?2004h",
  );
  await waitFor(() =>
    expect(sockets[0]!.frames).toContainEqual({
      type: "ack",
      nextSeq: live.length + 3,
    }),
  );
  const host = terminal.element!;
  expect(sockets[0]!.input()).toEqual(["\x1b[1;5R"]);
  fireEvent.keyDown(host, { key: "c", code: "KeyC", ctrlKey: true });
  expect(
    fireEvent.keyDown(host, { key: "v", code: "KeyV", metaKey: true }),
  ).toBe(true);
  fireEvent.paste(host, {
    clipboardData: { getData: () => "one\ntwo\x1b[31m" },
  });
  fireEvent.compositionStart(host);
  fireEvent.compositionEnd(host, { data: "я" });
  fireEvent.keyDown(host, { key: "Process", keyCode: 229 });
  fireEvent(
    host,
    new InputEvent("beforeinput", {
      inputType: "insertText",
      data: "и",
      bubbles: true,
      cancelable: true,
    }),
  );
  expect(sockets[0]!.input().slice(1)).toEqual([
    "\x03",
    "\x1b[200~one\rtwo␛[31m\x1b[201~",
    "я",
    "и",
  ]);
  fireEvent.click(terminal.element!, {
    metaKey: true,
    button: 0,
    clientX: 1,
    clientY: terminal.renderer!.charHeight + 1,
  });
  await waitFor(() =>
    expect(state.openFile).toHaveBeenCalledExactlyOnceWith({
      target: {
        kind: "host",
        hostId: session.hostId,
        path: "/repo/subdir/src/foo.ts",
      },
      location: { kind: "line", line: 12, column: null },
    }),
  );
  fireEvent.click(terminal.element!, {
    metaKey: true,
    button: 0,
    clientX: 1,
    clientY: terminal.renderer!.charHeight * 2 + 1,
  });
  await waitFor(() =>
    expect(link).toHaveBeenCalledExactlyOnceWith({
      href: "https://example.org/x",
    }),
  );
  view.unmount();
  expect(sockets[0]!.readyState).toBe(3);
});

it("закрытие панели до загрузки WASM не оставляет транспорт или терминал", async () => {
  state.settings = { terminalRenderer: "ghostty" };
  const opened = vi.spyOn(Ghostty.prototype, "open");
  const view = render(pane());
  view.unmount();
  await settleLazyModules();
  expect(opened).not.toHaveBeenCalled();
  expect(sockets).toHaveLength(0);
});

it("сохраняет фокус редактора, если пользователь перешёл в него во время загрузки настроек", async () => {
  const editor = document.createElement("input");
  document.body.appendChild(editor);
  const terminalPane = () => (
    <ThreadTerminalView autoFocus isPanelOpen session={session} />
  );
  try {
    const view = render(terminalPane());
    editor.focus();
    state.settings = { terminalRenderer: "ghostty" };
    view.rerender(terminalPane());
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(document.activeElement).toBe(editor);
  } finally {
    editor.remove();
  }
});

it.each(["xterm", "ghostty"] as const)(
  "%s восстанавливает вывод после обрыва без дубликатов и очищает историю при пропуске seq",
  async (renderer) => {
    state.settings = { terminalRenderer: renderer };
    const xterm = vi.spyOn(Xterm.prototype, "open");
    const ghostty = vi.spyOn(Ghostty.prototype, "open");
    const title = vi.fn();
    render(pane(session.id, title));
    await waitFor(() => expect(sockets).toHaveLength(1));
    const terminal = (renderer === "xterm" ? xterm : ghostty).mock.contexts[0];
    if (!(terminal instanceof Xterm || terminal instanceof Ghostty))
      throw new Error("Терминал не открылся");
    const lines = () =>
      Array.from({ length: terminal.buffer.active.length }, (_, row) =>
        terminal.buffer.active.getLine(row)?.translateToString(true),
      ).filter(Boolean);
    message({ type: "attached", session, replayStartSeq: 0, nextSeq: 0 });
    output(0, "1");
    await waitFor(() =>
      expect(sockets[0]!.frames).toContainEqual({ type: "ack", nextSeq: 1 }),
    );
    act(() => sockets[0]!.close());
    await waitFor(() => expect(sockets).toHaveLength(2));
    expect(new URL(sockets[1]!.url).searchParams.get("sinceSeq")).toBe("1");
    message({ type: "attached", session, replayStartSeq: 0, nextSeq: 2 });
    output(0, "1");
    output(1, "2\x1b[6n\x1b]2;прошлое\x07");
    output(2, "3\x1b[6n\x1b]2;сейчас\x07");
    await waitFor(() =>
      expect(sockets[1]!.frames).toContainEqual({ type: "ack", nextSeq: 3 }),
    );
    expect(lines()).toEqual(["123"]);
    expect(title.mock.calls).toEqual([["сейчас"]]);
    expect(sockets[1]!.input()).toEqual(["\x1b[1;4R"]);
    output(4, "дальше");
    await waitFor(() =>
      expect(sockets[1]!.frames).toContainEqual({ type: "ack", nextSeq: 5 }),
    );
    expect(lines()).toEqual([
      "Some terminal output was unavailable after reconnect",
      "дальше",
    ]);
  },
);

it("пример Ladle открывает разные цели с одинаковыми подписями и путь через перенос", async () => {
  const opened = vi.spyOn(Ghostty.prototype, "open");
  const preview = render(<TerminalRendererPreview />);
  await waitFor(() => expect(opened).toHaveBeenCalledTimes(2));
  const terminal = opened.mock.contexts[0];
  if (!(terminal instanceof Ghostty)) throw new Error("Терминал не открылся");
  const lines = terminal.buffer.active;
  const row = Array.from({ length: lines.length }, (_, i) => i).find((i) =>
    lines.getLine(i)?.translateToString(true).includes("OpenOpen"),
  );
  expect(row).toBeDefined();
  const host = terminal.element!;
  const clickAt = (col: number, y: number) =>
    fireEvent.click(host, {
      metaKey: true,
      button: 0,
      clientX: (col + 0.5) * terminal.renderer!.charWidth,
      clientY: (y + 0.5) * terminal.renderer!.charHeight,
    });
  clickAt(5, row!);
  await preview.findByText("https://two.example/");
  clickAt(1, row!);
  await preview.findByText("https://one.example/");
  const path = row! + 1;
  expect(lines.getLine(path)?.translateToString(true).endsWith("src/")).toBe(
    true,
  );
  expect(lines.getLine(path + 1)?.isWrapped).toBe(true);
  clickAt(1, path + 1);
  await preview.findByText("/demo/src/price.ts:12");
});

it.each(["xterm", "ghostty"] as const)(
  "%s начинает строку после LF и учитывает отключение режима приложением",
  async (renderer) => {
    state.settings = { terminalRenderer: renderer };
    const xterm = vi.spyOn(Xterm.prototype, "open");
    const ghostty = vi.spyOn(Ghostty.prototype, "open");
    render(pane());
    await waitFor(() => expect(sockets).toHaveLength(1));
    const terminal = (renderer === "xterm" ? xterm : ghostty).mock.contexts[0];
    if (!(terminal instanceof Xterm || terminal instanceof Ghostty))
      throw new Error("Терминал не открылся");
    output(0, "A\nB\x1b[20l\nC");
    await waitFor(() =>
      expect(sockets[0]!.frames).toContainEqual({ type: "ack", nextSeq: 1 }),
    );
    expect(
      [0, 1, 2].map((row) =>
        terminal.buffer.active.getLine(row)?.translateToString(true),
      ),
    ).toEqual(["A", "B", " C"]);
  },
);
