import { describe, expect, it } from "vitest";
import {
  diffNavigatorLayout,
  diffNavigatorLimits,
  resolveDiffNavigatorSize,
} from "./diff-navigator-size";

const NO_SIZE = { stackedHeight: null, sideWidth: null };

describe("размер навигатора файлов", () => {
  it("с 540px навигатор встаёт сбоку, уже — над диффом", () => {
    expect(diffNavigatorLayout({ width: 539, height: 600, remPx: 16 })).toBe(
      "stacked",
    );
    expect(diffNavigatorLayout({ width: 540, height: 600, remPx: 16 })).toBe(
      "side",
    );
  });

  it("умолчания и пределы считаются от rem, поэтому следуют размеру интерфейса", () => {
    const view = { width: 400, height: 1000, remPx: 20 };
    expect(resolveDiffNavigatorSize("stacked", NO_SIZE, view)).toBe(360);
    expect(diffNavigatorLimits("stacked", view)).toEqual({
      min: 120,
      max: 700,
    });
  });

  it("сбоку по умолчанию 45% вида, но не шире 27rem", () => {
    expect(
      resolveDiffNavigatorSize("side", NO_SIZE, {
        width: 600,
        height: 500,
        remPx: 16,
      }),
    ).toBe(270);
    expect(
      resolveDiffNavigatorSize("side", NO_SIZE, {
        width: 1600,
        height: 500,
        remPx: 16,
      }),
    ).toBe(432);
  });

  it("в низком виде умолчание ужимается до 70% высоты, но не ниже 6rem", () => {
    expect(
      resolveDiffNavigatorSize("stacked", NO_SIZE, {
        width: 400,
        height: 300,
        remPx: 16,
      }),
    ).toBe(210);
    expect(
      resolveDiffNavigatorSize("stacked", NO_SIZE, {
        width: 400,
        height: 50,
        remPx: 16,
      }),
    ).toBe(96);
  });

  it("сохранённый размер каждого расположения применяется только к нему", () => {
    const stored = { stackedHeight: 150, sideWidth: 300 };
    const view = { width: 1000, height: 800, remPx: 16 };
    expect(resolveDiffNavigatorSize("stacked", stored, view)).toBe(150);
    expect(resolveDiffNavigatorSize("side", stored, view)).toBe(300);
  });
});
