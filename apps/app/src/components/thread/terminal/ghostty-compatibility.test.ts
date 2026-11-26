// @vitest-environment jsdom
import {
  Ghostty,
  LinkDetector,
  OSC8LinkProvider,
  Terminal,
  UrlRegexProvider,
} from "ghostty-web";
import { describe, expect, it, vi } from "vitest";

describe("метаданные буфера Ghostty", () => {
  it("различает продолжение строки и Enter после прокрутки", async () => {
    const ghostty = await Ghostty.load();
    function scroll(text: string) {
      const terminal = new Terminal({ ghostty, cols: 5, rows: 2 });
      const core = ghostty.createTerminal(5, 2);
      terminal.wasmTerm = core;
      try {
        core.write(text);
        expect(core.isRowWrapped(1)).toBe(!text.includes("\r"));
        core.write("\r\n1\r\n2\r\n3");
        const lines = terminal.buffer.active;
        expect(lines.getLine(1)?.translateToString(true)).toBe("fghij");
        return lines.getLine(1)?.isWrapped;
      } finally {
        terminal.dispose();
      }
    }
    expect(scroll("abcdefghij")).toBe(true);
    expect(scroll("abcde\r\nfghij")).toBe(false);
  });

  it("открывает адрес под курсором на экране и в истории при одинаковых подписях", async () => {
    const ghostty = await Ghostty.load();
    const activate = vi.fn();
    const terminal = new Terminal({
      ghostty,
      cols: 8,
      rows: 3,
      linkActivation: activate,
    });
    const core = ghostty.createTerminal(8, 3);
    terminal.wasmTerm = core;
    const detector = new LinkDetector(terminal);
    detector.registerProvider(new OSC8LinkProvider(terminal));
    detector.registerProvider(new UrlRegexProvider(terminal));
    const targets = ["https://one.invalid", "https://два.invalid/путь"];
    try {
      for (const url of targets) {
        const sequence = new TextEncoder().encode(
          `\x1b]8;;${url}\x1b\\open\x1b]8;;\x07`,
        );
        for (const byte of sequence) core.write(Uint8Array.of(byte));
      }
      for (const output of ["", "\r\n1\r\n2\r\n3\r\n4"]) {
        if (output) core.write(output);
        detector.invalidateCache();
        for (const col of [5, 1]) {
          const link = await detector.getLinkAt(col, 0);
          expect(link?.text).toBe(targets[col > 3 ? 1 : 0]);
          const event = new MouseEvent("click", { metaKey: true });
          link?.activate(event);
          expect(activate).toHaveBeenLastCalledWith(
            event,
            targets[col > 3 ? 1 : 0],
            "osc8",
          );
        }
      }
    } finally {
      detector.dispose();
      terminal.dispose();
    }
  });
  it("выбирает адрес из активного буфера, когда подпись сама похожа на URL", async () => {
    const ghostty = await Ghostty.load();
    const terminal = new Terminal({ ghostty, cols: 32, rows: 3 });
    const core = ghostty.createTerminal(32, 3);
    terminal.wasmTerm = core;
    const detector = new LinkDetector(terminal);
    detector.registerProvider(new OSC8LinkProvider(terminal));
    detector.registerProvider(new UrlRegexProvider(terminal));
    const label = "https://label.invalid";
    const osc8 = (url: string) => `\x1b]8;;${url}\x07${label}\x1b]8;;\x07`;
    try {
      for (const [output, target] of [
        [osc8("https://main.invalid"), "https://main.invalid"],
        [
          "\x1b[?1049h\x1b[H" + osc8("https://alt.invalid"),
          "https://alt.invalid",
        ],
        ["\x1b[?1049l", "https://main.invalid"],
      ]) {
        core.write(output);
        detector.invalidateCache();
        expect((await detector.getLinkAt(3, 0))?.text).toBe(target);
      }
    } finally {
      detector.dispose();
      terminal.dispose();
    }
  });
});
