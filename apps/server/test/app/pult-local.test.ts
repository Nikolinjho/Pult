import { getAppSettings } from "@pult/db";
import { defaultAppSettings } from "@pult/domain";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/server.js";
import { withTestHarness } from "../helpers/test-app.js";

describe("локальный режим Пульта", () => {
  it("оставляет экспорт и управление плагинами без переноса сервера и установки CLI", async () => {
    await withTestHarness(async (harness) => {
      const { app } = createApp(harness.deps, { localOnly: true });
      const paths = [
        ["GET", "/system/cli-command"],
        ["POST", "/system/cli-command/install"],
        ["POST", "/system/cli-command/remove"],
        ["GET", "/system/cli-skills"],
        ["POST", "/system/cli-skills/install"],
        ["GET", "/plugins/updates"],
        ["POST", "/plugins/updates/check"],
        ["POST", "/plugins/example/update"],
        ["GET", "/plugins/update-jobs"],
        ["GET", "/plugins/update-jobs/example"],
        ["GET", "/server/move"],
        ["POST", "/server/move/check"],
        ["POST", "/server/move"],
        ["POST", "/server/move/cancel"],
        ["DELETE", "/hosts/example/old-server-copy"],
        ["POST", "/hosts/example/old-server-copy/delete-jobs"],
        ["GET", "/hosts/example/old-server-copy/delete-jobs/example"],
      ];
      for (const [method, path] of paths) {
        const response = await app.request(`/api/v1${path}`, { method });
        expect(response.status, `${method} ${path}`).toBe(404);
      }
      expect((await app.request("/api/v1/plugins")).status).toBe(200);
      const archive = await app.request("/api/v1/server/export", {
        method: "POST",
      });
      expect(archive.status).toBe(200);
      expect(archive.headers.get("content-type")).toBe("application/gzip");
      expect((await archive.arrayBuffer()).byteLength).toBeGreaterThan(0);
    });
  });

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
      ).toEqual(["pult-official"]);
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
