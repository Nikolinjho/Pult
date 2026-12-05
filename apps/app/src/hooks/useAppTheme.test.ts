import { describe, expect, it } from "vitest";
import { resolveDarkPaletteId } from "./useAppTheme";

describe("resolveDarkPaletteId", () => {
  it("включает тёмную палитру только в тёмном режиме", () => {
    expect(resolveDarkPaletteId({ themeId: "nord" }, "dracula", "dark")).toBe(
      "dracula",
    );
    expect(
      resolveDarkPaletteId({ themeId: "nord" }, "dracula", "light"),
    ).toBeNull();
  });

  it("не грузит отдельную палитру, если она совпадает с основной или не задана", () => {
    expect(
      resolveDarkPaletteId({ themeId: "nord" }, "nord", "dark"),
    ).toBeNull();
    expect(resolveDarkPaletteId({ themeId: "nord" }, null, "dark")).toBeNull();
    expect(resolveDarkPaletteId(undefined, "dracula", "dark")).toBeNull();
  });
});
