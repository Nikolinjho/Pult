// @vitest-environment jsdom
import { Ghostty } from "ghostty-web";
import { describe, expect, it } from "vitest";

describe("условия включения Ghostty в правой панели", () => {
  it("теряет различие между переносом и Enter в истории версии 0.4.0", async () => {
    const ghostty = await Ghostty.load();
    function scroll(text: string) {
      const terminal = ghostty.createTerminal(5, 2);
      try {
        terminal.write(text);
        const continuation = terminal.isRowWrapped(1);
        terminal.write("\r\n1\r\n2\r\n3");
        return {
          continuation,
          rows: [terminal.getScrollbackLine(0), terminal.getScrollbackLine(1)],
        };
      } finally {
        terminal.free();
      }
    }
    const soft = scroll("abcdefghij");
    const hard = scroll("abcde\r\nfghij");
    expect(soft.continuation).toBe(true);
    expect(hard.continuation).toBe(false);
    expect(soft.rows[0]?.[0]?.codepoint).toBe(97);
    expect(soft.rows).toEqual(hard.rows);
  });

  it("не восстанавливает адреса двух разных ссылок OSC 8 по их ячейкам", async () => {
    const ghostty = await Ghostty.load();
    const terminal = ghostty.createTerminal(24, 3);
    try {
      for (const url of ["https://one.invalid", "https://two.invalid"]) {
        terminal.write(`\x1b]8;;${url}\x07open\x1b]8;;\x07 `);
      }
      const cells = terminal.getLine(0);
      for (const col of [0, 5]) {
        const id = cells?.[col]?.hyperlink_id;
        expect(id).toBeGreaterThan(0);
        expect(terminal.getHyperlinkUri(id!)).toBeNull();
      }
    } finally {
      terminal.free();
    }
  });
});
