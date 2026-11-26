// @vitest-environment jsdom
import type { ILink } from "@xterm/xterm";
import { Ghostty, Terminal } from "ghostty-web";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createGhosttySearch } from "./ghostty-search";
import { createTerminalFileLinkProvider } from "./terminal-file-links";

const cleanup: Array<() => void> = [];
let runtime: Ghostty;

beforeEach(async () => {
  runtime = await Ghostty.load();
  const context = new Proxy(
    { measureText: () => ({ width: 8 }) },
    { get: (target, prop) => Reflect.get(target, prop) ?? (() => undefined) },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
});

afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose();
  vi.restoreAllMocks();
});

function openTerminal(cols: number, rows: number, output: string) {
  const terminal = new Terminal({
    ghostty: runtime,
    cols,
    rows,
    focusOnOpen: false,
  });
  const host = document.createElement("div");
  document.body.append(host);
  cleanup.push(() => {
    terminal.dispose();
    host.remove();
  });
  terminal.open(host);
  terminal.write(output);
  const search = createGhosttySearch(terminal);
  cleanup.push(() => search.dispose());
  const changed = vi.fn();
  search.onDidChangeResults(changed);
  return { terminal, search, changed };
}

it("сохраняет снимок строки с составным символом, пустыми ячейками до табуляции и широким символом", () => {
  const { terminal } = openTerminal(15, 2, "e\u0301\t界Z");
  const snapshot = terminal.buffer.active.getLine(0)!;
  terminal.write("\rX\u0301");
  expect(snapshot.getCell(0)?.getChars()).toBe("e\u0301");
  expect(snapshot.getCell(9)?.getChars()).toBe("");
  expect(snapshot.translateToString(true)).toBe("e\u0301       界Z");
  expect(snapshot.translateToString(false, 8, 12)).toBe("界Z ");
});

it("считает совпадения в истории и переходит по ним в обе стороны с учётом регистра", () => {
  const { terminal, search, changed } = openTerminal(
    8,
    2,
    "до\r\nЦЕНА\r\nцена\r\nпосле\r\n1\r\n2\r\n3",
  );
  expect(search.findNext("цена", { incremental: true })).toBe(true);
  expect(terminal.getSelection()).toBe("ЦЕНА");
  expect(terminal.viewportY).toBeGreaterThan(0);
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: 0, resultCount: 2 });
  search.findPrevious("цена");
  expect(terminal.getSelection()).toBe("цена");
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: 1, resultCount: 2 });
  search.findNext("цена");
  expect(terminal.getSelection()).toBe("ЦЕНА");
  search.findNext("цена", { incremental: true, caseSensitive: true });
  expect(terminal.getSelection()).toBe("цена");
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: 0, resultCount: 1 });
  expect(search.findNext("другое")).toBe(false);
  expect(terminal.hasSelection()).toBe(false);
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: -1, resultCount: 0 });
});

it("находит графемы через мягкий перенос в истории и сохраняет границу после Enter", () => {
  const { terminal, search, changed } = openTerminal(
    5,
    2,
    "1234界e\u0301🚀\r\n1234\r\n界e\u0301🚀\r\n1\r\n2\r\n3",
  );
  expect(search.findNext("4界e\u0301🚀")).toBe(true);
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: 0, resultCount: 1 });
  expect(terminal.viewportY).toBe(terminal.getScrollbackLength());
  expect(terminal.getSelectionPosition()).toEqual({
    start: { x: 3, y: 0 },
    end: { x: 4, y: 1 },
  });
  expect(terminal.getSelection()).toBe("4界e\u0301🚀");
});

it("выделяет одну ячейку после символов переменной ширины и очищает только свою панель", () => {
  const a = openTerminal(20, 3, "界🚀e\u0301.X");
  const b = openTerminal(20, 3, "X");
  a.search.findNext(".");
  b.search.findNext("X");
  expect(a.terminal.getSelectionPosition()).toEqual({
    start: { x: 5, y: 0 },
    end: { x: 5, y: 0 },
  });
  expect(a.terminal.getSelection()).toBe(".");
  expect(a.terminal.hasSelection()).toBe(true);
  a.search.clearDecorations();
  expect(a.terminal.getSelection()).toBe("");
  expect(b.terminal.getSelection()).toBe("X");
});

it("переходит между вхождениями одного символа внутри общей графемы", () => {
  const { terminal, search, changed } = openTerminal(12, 3, "e\u0301\u0301");
  search.findNext("\u0301");
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: 0, resultCount: 2 });
  search.findNext("\u0301");
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: 1, resultCount: 2 });
  expect(terminal.getSelection()).toBe("e\u0301\u0301");
});

it("обновляет счётчик во время вывода, сохраняя найденное место и позицию прокрутки", async () => {
  const { terminal, search, changed } = openTerminal(
    12,
    3,
    "цена\r\n1\r\n2\r\n3",
  );
  search.findNext("цена");
  const topRow = terminal.getScrollbackLength() - terminal.viewportY;
  terminal.write("\r\nцена\r\n4");
  search.refresh();
  await vi.waitFor(() =>
    expect(changed).toHaveBeenLastCalledWith({
      resultIndex: 0,
      resultCount: 2,
    }),
  );
  expect(terminal.getScrollbackLength() - terminal.viewportY).toBe(topRow);
  expect(terminal.getSelection()).toBe("цена");
  search.findNext("цена");
  expect(changed).toHaveBeenLastCalledWith({ resultIndex: 1, resultCount: 2 });
});

it("открывает перенесённую файловую ссылку в истории до последней колонки широкого символа", async () => {
  const { terminal } = openTerminal(12, 2, "x\t./e\u0301/界\r\n1\r\n2\r\n3");
  const openFile = vi.fn();
  const provider = createTerminalFileLinkProvider({
    terminal,
    getCwd: () => "/repo",
    hostId: "host",
    openFile,
  });
  const links = await new Promise<ILink[]>((resolve) =>
    provider.provideLinks(2, (value) => resolve(value ?? [])),
  );
  expect(links).toHaveLength(1);
  expect(links[0]!.text).toBe("./e\u0301/界");
  expect(links[0]!.range).toEqual({
    start: { x: 9, y: 1 },
    end: { x: 2, y: 2 },
  });
  links[0]!.activate(
    new MouseEvent("click", { ctrlKey: true }),
    links[0]!.text,
  );
  expect(openFile).toHaveBeenCalledWith({
    target: { kind: "host", hostId: "host", path: "/repo/e\u0301/界" },
    location: null,
  });
});
