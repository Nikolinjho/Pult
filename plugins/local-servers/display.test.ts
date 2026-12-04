import { describe, expect, it } from "vitest";
import type { LocalServer } from "./contract.js";
import { formatUptime, orderServers, summarizeServers } from "./display.js";

function server(
  port: number,
  source: LocalServer["source"],
  name = "node",
): LocalServer {
  return {
    pid: port,
    port,
    name,
    command: `${name} serve`,
    startedAt: 0,
    identity: String(port).padStart(64, "0"),
    source,
  };
}

describe("formatUptime", () => {
  const minute = 60_000;
  it.each([
    { elapsed: 0, text: "<1m" },
    { elapsed: 59_999, text: "<1m" },
    { elapsed: 12 * minute, text: "12m" },
    { elapsed: 60 * minute, text: "1h" },
    { elapsed: 135 * minute, text: "2h 15m" },
    { elapsed: 49 * 60 * minute, text: "2d" },
  ])("показывает $text для $elapsed мс", ({ elapsed, text }) => {
    expect(formatUptime(1_000_000, 1_000_000 + elapsed)).toBe(text);
  });

  it("не уходит в минус, если часы хоста отстают", () => {
    expect(formatUptime(2_000_000, 1_000_000)).toBe("<1m");
  });
});

describe("порядок серверов", () => {
  it("ставит серверы треда раньше процессов workspace, внутри — по порту", () => {
    const ordered = orderServers([
      server(3000, "workspace"),
      server(6006, "thread"),
      server(5173, "thread"),
      server(2000, "workspace"),
    ]);
    expect(ordered.map((row) => row.port)).toEqual([5173, 6006, 2000, 3000]);
  });

  it("в сводке показывает два порта и считает остальные", () => {
    const summary = summarizeServers([
      server(3000, "workspace"),
      server(5173, "thread", "vite"),
      server(6006, "thread", "storybook"),
    ]);
    expect(summary.shown.map((row) => row.name)).toEqual(["vite", "storybook"]);
    expect(summary.hidden).toBe(1);
  });

  it("не показывает «+0», когда все порты помещаются", () => {
    expect(summarizeServers([server(5173, "thread")]).hidden).toBe(0);
  });
});
