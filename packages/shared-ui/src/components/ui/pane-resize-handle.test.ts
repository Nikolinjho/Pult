import { describe, expect, it } from "vitest";
import { paneSizeFromDrag, paneSizeFromKey } from "./pane-resize-handle";

const LIMITS = { min: 100, max: 500 };

describe("размер панели при перетаскивании", () => {
  it("панель до ручки растёт по ходу указателя, панель после — навстречу", () => {
    const drag = {
      startSize: 200,
      startPointer: 50,
      pointer: 80,
      limits: LIMITS,
    };
    expect(paneSizeFromDrag({ ...drag, pane: "before" })).toBe(230);
    expect(paneSizeFromDrag({ ...drag, pane: "after" })).toBe(170);
  });

  it("не выходит за пределы и при максимуме меньше минимума держит минимум", () => {
    const drag = { startSize: 200, startPointer: 0, pane: "before" as const };
    expect(paneSizeFromDrag({ ...drag, pointer: 900, limits: LIMITS })).toBe(
      500,
    );
    expect(paneSizeFromDrag({ ...drag, pointer: -900, limits: LIMITS })).toBe(
      100,
    );
    expect(
      paneSizeFromDrag({ ...drag, pointer: 10, limits: { min: 100, max: 40 } }),
    ).toBe(100);
  });
});

describe("размер панели с клавиатуры", () => {
  it("стрелки своей оси меняют размер на шаг, чужие игнорируются", () => {
    const base = { size: 200, pane: "before" as const, limits: LIMITS };
    expect(paneSizeFromKey({ ...base, key: "ArrowDown", axis: "y" })).toBe(216);
    expect(paneSizeFromKey({ ...base, key: "ArrowUp", axis: "y" })).toBe(184);
    expect(
      paneSizeFromKey({ ...base, key: "ArrowRight", axis: "y" }),
    ).toBeNull();
    expect(paneSizeFromKey({ ...base, key: "Enter", axis: "x" })).toBeNull();
  });

  it("панель после ручки растёт от стрелки назад и упирается в предел", () => {
    expect(
      paneSizeFromKey({
        key: "ArrowLeft",
        axis: "x",
        size: 490,
        pane: "after",
        limits: LIMITS,
      }),
    ).toBe(500);
  });
});
