import { expect, it } from "vitest";
import { ICON_MAP, isIconName } from "./icon-map";
import { iconImpulse } from "./icon-impulse";

it("задаёт движение для каждого значка кроме индикатора загрузки", () => {
  for (const name of Object.keys(ICON_MAP)) {
    if (!isIconName(name)) throw new Error(name);
    const { turn, shift, scale } = iconImpulse(name);
    expect(Boolean(turn || shift || scale), name).toBe(name !== "Loading");
  }
  expect(iconImpulse("Settings").turn).toBe(45);
  expect(iconImpulse("RotateCcw").turn).toBeLessThan(0);
  expect(iconImpulse("ChevronRight").shift).toBeGreaterThan(0);
});
