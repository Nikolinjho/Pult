import { getAppSettings } from "@bb/db";
import { defaultAppSettings } from "@bb/domain";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/server.js";
import { withTestHarness } from "../helpers/test-app.js";

describe("локальный режим Пульта", () => {
  it("игнорирует включение телеметрии и оставляет каталог встроенных плагинов", async () => {
    await withTestHarness(async (harness) => {
      const capture = vi.spyOn(harness.deps.telemetry, "capture");
      const { app, pluginCatalogService } = createApp(harness.deps, {
        localOnly: true,
      });
      const saveSettings = await app.request("/api/v1/settings/general", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...defaultAppSettings, telemetryEnabled: true }),
      });
      expect(saveSettings.status).toBe(200);
      expect(getAppSettings(harness.db).telemetryEnabled).toBe(false);
      expect(await saveSettings.json()).toMatchObject({
        telemetryEnabled: false,
      });
      expect(capture).not.toHaveBeenCalled();
      expect(
        pluginCatalogService.listMarketplaces().map(({ name }) => name),
      ).toEqual(["bb-official"]);
      await expect(
        pluginCatalogService.addMarketplace({
          source: "https://example.test/marketplace.json",
          subdirectory: null,
        }),
      ).rejects.toThrow("bundled plugin catalog");
      expect(
        (await app.request("/api/v1/system/mobile-app-releases")).status,
      ).toBe(404);
    });
  });
});
