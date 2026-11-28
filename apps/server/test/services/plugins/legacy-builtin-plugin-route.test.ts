import { describe, expect, it } from "vitest";
import { LEGACY_BUILTIN_PLUGIN_PREFIX } from "@pult/config/legacy-names";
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
    } finally {
      await server.close();
    }
  });
});
