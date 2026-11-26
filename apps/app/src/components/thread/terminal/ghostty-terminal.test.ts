// @vitest-environment jsdom
import { Ghostty } from "ghostty-web";
import { settleLazyModules } from "@/test/lazy-modules";
import { describe, expect, it, vi } from "vitest";
import { loadGhosttyRuntime } from "./terminal-modules";

describe("загрузка Ghostty", () => {
  it("повторяет загрузку после ошибки и делит один WASM между панелями", async () => {
    const fetchLocal = globalThis.fetch;
    const requests: string[] = [];
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((url, options) => {
        const protocol = new URL(String(url)).protocol;
        requests.push(protocol);
        if (protocol !== "data:") throw new Error("Офлайн");
        return fetchLocal(url, options);
      });
    const load = vi
      .spyOn(Ghostty, "load")
      .mockRejectedValueOnce(new Error("WASM"));
    try {
      await expect(settleLazyModules(loadGhosttyRuntime())).rejects.toThrow(
        "WASM",
      );
      const [a, b] = await settleLazyModules(
        Promise.all([loadGhosttyRuntime(), loadGhosttyRuntime()]),
      );
      expect(a).toBe(b);
      expect(requests).toEqual(["data:"]);
      expect(load).toHaveBeenCalledTimes(2);
      const first = a.ghostty.createTerminal(8, 3);
      const second = b.ghostty.createTerminal(6, 2);
      try {
        const bytes = new TextEncoder().encode("Цена");
        first.write(bytes.subarray(0, 1));
        first.write(bytes.subarray(1));
        second.write("B");
        first.resize(12, 4);
        expect(
          first
            .getLine(0)
            ?.slice(0, 4)
            .map((cell) => cell.codepoint),
        ).toEqual(Array.from("Цена", (ch) => ch.codePointAt(0)));
        expect(second.getLine(0)?.[0]?.codepoint).toBe(66);
        expect(second.cols).toBe(6);
      } finally {
        first.free();
        second.free();
      }
    } finally {
      load.mockRestore();
      fetch.mockRestore();
    }
  });
});

it("новый терминал получает пустые строки после закрытия другого терминала того же размера", async () => {
  const runtime = await settleLazyModules(loadGhosttyRuntime());
  const first = runtime.ghostty.createTerminal(80, 24);
  first.write("Цена\r\nsrc/foo.ts:12");
  first.free();
  const second = runtime.ghostty.createTerminal(80, 24);
  try {
    second.write("123");
    const text = (row: number) =>
      (second.getLine(row) ?? [])
        .filter((cell) => cell.codepoint !== 0)
        .map((cell) => String.fromCodePoint(cell.codepoint))
        .join("")
        .trimEnd();
    expect([text(0), text(1)]).toEqual(["123", ""]);
  } finally {
    second.free();
  }
});
