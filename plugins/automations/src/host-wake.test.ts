import { describe, expect, it, vi } from "vitest";
import { createHostWakeCheck } from "./host-wake.js";

const NOW = Date.parse("2026-01-01T10:00:00.000Z");
const FULL_WAKE = "Current System Capabilities are: CPU Graphics Audio Network";
const DARK_WAKE = "Current System Capabilities are: CPU Disk Network";

function createCheck(
  state: { wokeSecondsAgo: number | null; capabilities: string | Error },
  platform: NodeJS.Platform = "darwin",
) {
  const info = vi.fn();
  const readCommand = vi.fn(async (command: string) => {
    if (command.endsWith("sysctl")) {
      const seconds =
        state.wokeSecondsAgo === null ? 0 : NOW / 1000 - state.wokeSecondsAgo;
      return `{ sec = ${seconds}, usec = 261899 } Thu Jan  1 10:00:00 2026\n`;
    }
    if (state.capabilities instanceof Error) throw state.capabilities;
    return `${state.capabilities}\nCurrent Power State: 4\n`;
  });
  const check = createHostWakeCheck({
    log: { info, warn: vi.fn() },
    platform,
    readCommand,
  });
  return { check: () => check(NOW), info, readCommand, state };
}

describe("проверка, что компьютер не спит", () => {
  it.each([
    ["полное пробуждение дольше минуты", 60, FULL_WAKE, true],
    ["полное пробуждение на полминуты", 31, FULL_WAKE, false],
    ["фоновое пробуждение", 900, DARK_WAKE, false],
    ["не спит больше часа", 3_600, DARK_WAKE, true],
    ["не засыпал после загрузки", null, DARK_WAKE, true],
    ["часы перевели назад", -600, DARK_WAKE, true],
    ["незнакомый ответ системы", 900, "", true],
  ])("%s", async (_name, wokeSecondsAgo, capabilities, awake) => {
    expect(await createCheck({ wokeSecondsAgo, capabilities }).check()).toBe(
      awake,
    );
  });

  it("не мешает запускам, если состояние прочитать не удалось", async () => {
    const { check } = createCheck({
      wokeSecondsAgo: 900,
      capabilities: new Error("pmset failed"),
    });
    expect(await check()).toBe(true);
  });

  it.each(["linux", "win32"] as const)(
    "ничего не проверяет на %s",
    async (platform) => {
      const { check, readCommand } = createCheck(
        { wokeSecondsAgo: 5, capabilities: DARK_WAKE },
        platform,
      );
      expect(await check()).toBe(true);
      expect(readCommand).not.toHaveBeenCalled();
    },
  );

  it("пишет в журнал один раз за сон", async () => {
    const { check, info, state } = createCheck({
      wokeSecondsAgo: 5,
      capabilities: FULL_WAKE,
    });
    await check();
    await check();
    expect(info).toHaveBeenCalledTimes(1);
    state.wokeSecondsAgo = 90;
    await check();
    state.wokeSecondsAgo = 5;
    await check();
    expect(info).toHaveBeenCalledTimes(2);
  });
});
