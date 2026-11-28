import { describe, expect, it } from "vitest";
import {
  LEGACY_BUILTIN_PLUGIN_PREFIX,
  setLegacyNameUsageListener,
} from "@pult/config/legacy-names";
import {
  installTestBuiltinPlugin,
  startTestServer,
} from "../../helpers/test-app.js";

describe("легаси-id встроенного плагина в пути HTTP", () => {
  it("запрос к /api/v1/plugins/bb--mcp/http/mcp доходит до плагина MCP", async () => {
    const server = await startTestServer();
    try {
      server.pluginService.bindSdk({ baseUrl: server.baseUrl });
      await installTestBuiltinPlugin(server, "mcp");
      const reported: string[] = [];
      setLegacyNameUsageListener((name) => reported.push(name));

      const legacy = await server.app.request(
        `/api/v1/plugins/${LEGACY_BUILTIN_PLUGIN_PREFIX}mcp/http/mcp`,
        { method: "POST", headers: { "content-type": "application/json" } },
      );
      const current = await server.app.request(
        "/api/v1/plugins/pult--mcp/http/mcp",
        { method: "POST", headers: { "content-type": "application/json" } },
      );

      expect(legacy.status).toBe(current.status);
      expect(await legacy.json()).toEqual(await current.json());
      expect(legacy.status).not.toBe(404);
      expect(reported).toContain(`${LEGACY_BUILTIN_PLUGIN_PREFIX}mcp`);
    } finally {
      setLegacyNameUsageListener(null);
      await server.close();
    }
  });

  it("запросы к несуществующим легаси-id не пополняют реестр и не пишут debug-строк", async () => {
    const server = await startTestServer();
    const reported: string[] = [];
    setLegacyNameUsageListener((name) => reported.push(name));
    try {
      for (let index = 0; index < 25; index += 1) {
        const response = await server.app.request(
          `/api/v1/plugins/${LEGACY_BUILTIN_PLUGIN_PREFIX}missing-${index}/http/mcp`,
          { method: "POST", headers: { "content-type": "application/json" } },
        );
        expect(response.status).toBe(404);
      }
      expect(
        reported.filter((name) =>
          name.startsWith(`${LEGACY_BUILTIN_PLUGIN_PREFIX}missing-`),
        ),
      ).toEqual([]);
    } finally {
      setLegacyNameUsageListener(null);
      await server.close();
    }
  });
});
