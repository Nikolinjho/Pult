import { describe, expect, it } from "vitest";
import { paletteNameFromPath } from "./theme.js";

describe("paletteNameFromPath", () => {
  it("берёт имя палитры из имени CSS-файла", () => {
    expect(paletteNameFromPath("/downloads/harbor.css")).toBe("harbor");
  });

  it("берёт имя папки для файла theme.css", () => {
    expect(paletteNameFromPath("/themes/harbor/theme.css")).toBe("harbor");
  });
});
