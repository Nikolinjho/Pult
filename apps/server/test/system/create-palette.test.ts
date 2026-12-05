import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getStoredThemeId } from "@pult/db";
import { appThemeSchema } from "@pult/domain";
import { themeCatalogResponseSchema } from "@pult/server-contract";
import { readJson } from "../helpers/json.js";
import { withTestHarness } from "../helpers/test-app.js";

function createPalette(
  harness: Parameters<Parameters<typeof withTestHarness>[0]>[0],
  body: unknown,
) {
  return harness.app.request("/api/v1/settings/themes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("создание палитры", () => {
  it("записывает theme.css, возвращает палитру и не активирует её", async () => {
    await withTestHarness(async (harness) => {
      const css = ":root { --primary: #336699; }";
      const response = await createPalette(harness, { name: "harbor", css });
      expect(response.status).toBe(201);
      const created = appThemeSchema.parse(await readJson(response));
      expect(created.themeId).toBe("harbor");
      expect(created.customCss).toBe(`${css}\n`);
      expect(
        await readFile(
          join(harness.config.dataDir, "theme", "harbor", "theme.css"),
          "utf8",
        ),
      ).toBe(`${css}\n`);
      expect(getStoredThemeId(harness.db)).toBe("default");

      const catalog = themeCatalogResponseSchema.parse(
        await readJson(await harness.app.request("/api/v1/settings/themes")),
      );
      expect(catalog.custom).toContain("harbor");
    });
  });

  it("не перезаписывает существующую палитру и отвечает 409", async () => {
    await withTestHarness(async (harness) => {
      await createPalette(harness, { name: "harbor", css: ":root{}" });
      const again = await createPalette(harness, {
        name: "harbor",
        css: ".dark{}",
      });
      expect(again.status).toBe(409);
      expect(
        await readFile(
          join(harness.config.dataDir, "theme", "harbor", "theme.css"),
          "utf8",
        ),
      ).toBe(":root{}\n");
    });
  });

  it("отклоняет имя встроенной палитры, небезопасное имя и пустой CSS", async () => {
    await withTestHarness(async (harness) => {
      expect(
        (await createPalette(harness, { name: "nord", css: ":root{}" })).status,
      ).toBe(400);
      expect(
        (await createPalette(harness, { name: "../escape", css: ":root{}" }))
          .status,
      ).toBe(400);
      expect(
        (await createPalette(harness, { name: "blank", css: "   " })).status,
      ).toBe(400);
    });
  });
});
