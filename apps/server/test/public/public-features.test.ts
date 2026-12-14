import { describe, expect, it } from "vitest";
import type { FeatureCatalogResponse } from "@pult/domain";
import { readJson } from "../helpers/json.js";
import {
  installTestBuiltinPlugin,
  startTestServer,
  withTestHarness,
  type RunningTestServer,
  type TestAppHarness,
} from "../helpers/test-app.js";

async function withGitPlugin(
  run: (server: RunningTestServer) => Promise<void>,
): Promise<void> {
  const server = await startTestServer();
  try {
    server.pluginService.bindSdk({ baseUrl: server.baseUrl });
    await installTestBuiltinPlugin(server, "git");
    await run(server);
  } finally {
    await server.close();
  }
}

async function listFeatures(
  harness: Pick<TestAppHarness, "app">,
): Promise<FeatureCatalogResponse> {
  const response = await harness.app.request("/api/v1/system/features");
  expect(response.status).toBe(200);
  return (await readJson(response)) as FeatureCatalogResponse;
}

async function setExplored(
  harness: Pick<TestAppHarness, "app">,
  body: unknown,
): Promise<Response> {
  return harness.app.request("/api/v1/system/features/explored", {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "PUT",
  });
}

describe("каталог фич What's in Pult", () => {
  it("собирает фичи включённых плагинов с полными id", async () => {
    await withGitPlugin(async (harness) => {
      const catalog = await listFeatures(harness);
      const diffTab = catalog.features.find(
        (feature) => feature.id === "pult--git/diff-tab",
      );
      expect(diffTab).toMatchObject({
        pluginId: "pult--git",
        section: "Code review",
        show: "plugin:pult--git/toggle-diff",
        exploredOn: "tab:pult--git/diff",
        explored: false,
      });
      expect(catalog.sections).toContain("Code review");
      expect(catalog.lastOpenedAt).toBeNull();
    });
  });

  it("убирает фичи плагина из каталога, когда плагин выключен", async () => {
    await withGitPlugin(async (harness) => {
      await harness.pluginService.setEnabled("pult--git", false);
      const catalog = await listFeatures(harness);
      expect(
        catalog.features.some((feature) => feature.pluginId === "pult--git"),
      ).toBe(false);
    });
  });

  it("отмечает фичу explored и снимает отметку, сохраняя UI-настройку", async () => {
    await withGitPlugin(async (harness) => {
      const marked = await setExplored(harness, {
        id: "pult--git/diff-tab",
        explored: true,
      });
      expect(marked.status).toBe(200);
      const catalog = (await readJson(marked)) as FeatureCatalogResponse;
      expect(
        catalog.features.find((feature) => feature.id === "pult--git/diff-tab")
          ?.explored,
      ).toBe(true);
      const preferences = (await readJson(
        await harness.app.request("/api/v1/preferences/ui"),
      )) as { preferences: Record<string, { value: unknown }> };
      expect(preferences.preferences["features.explored"]?.value).toEqual([
        "pult--git/diff-tab",
      ]);

      await setExplored(harness, { id: "pult--git/diff-tab", explored: true });
      const unmarked = await setExplored(harness, {
        id: "pult--git/diff-tab",
        explored: false,
      });
      const after = (await readJson(unmarked)) as FeatureCatalogResponse;
      expect(
        after.features.find((feature) => feature.id === "pult--git/diff-tab")
          ?.explored,
      ).toBe(false);
    });
  });

  it("отвечает 404 на неизвестную фичу и 400 на кривой запрос", async () => {
    await withTestHarness(async (harness) => {
      expect(
        (await setExplored(harness, { id: "acme/nothing", explored: true }))
          .status,
      ).toBe(404);
      expect((await setExplored(harness, { id: "acme/nothing" })).status).toBe(
        400,
      );
    });
  });
});
