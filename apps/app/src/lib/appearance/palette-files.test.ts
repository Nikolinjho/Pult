import { describe, expect, it } from "vitest";
import {
  duplicatePaletteName,
  paletteFileName,
  uniquePaletteName,
} from "./palette-files";

describe("uniquePaletteName", () => {
  it("превращает имя файла в допустимое имя палитры", () => {
    expect(uniquePaletteName("My Fancy Theme.css", [])).toBe("My-Fancy-Theme");
    expect(uniquePaletteName("..hidden", [])).toBe("hidden");
    expect(uniquePaletteName("   ", [])).toBe("palette");
  });

  it("добавляет номер, если имя занято или совпадает со встроенной палитрой", () => {
    expect(uniquePaletteName("ocean", ["ocean", "ocean-2"])).toBe("ocean-3");
    expect(uniquePaletteName("nord", [])).toBe("nord-2");
  });

  it("укладывается в 64 символа вместе с номером", () => {
    const long = "a".repeat(80);
    const first = uniquePaletteName(long, []);
    expect(first).toHaveLength(64);
    const second = uniquePaletteName(long, [first]);
    expect(second).toHaveLength(64);
    expect(second.endsWith("-2")).toBe(true);
  });
});

describe("duplicatePaletteName", () => {
  it("называет копию по id палитры и не повторяет занятые имена", () => {
    expect(duplicatePaletteName("dracula", "Dracula", [])).toBe("dracula-copy");
    expect(duplicatePaletteName("ocean", "ocean", ["ocean-copy"])).toBe(
      "ocean-copy-2",
    );
  });

  it("берёт название палитры плагина вместо её служебного id", () => {
    expect(duplicatePaletteName("plugin:sample:dusk", "Dusk Glow", [])).toBe(
      "Dusk-Glow-copy",
    );
  });
});

describe("paletteFileName", () => {
  it("даёт файлу расширение .css", () => {
    expect(paletteFileName("ocean")).toBe("ocean.css");
  });
});
