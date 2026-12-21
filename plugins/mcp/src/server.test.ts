import { createFakePluginHost } from "@pult/plugin-sdk/testing";
import { describe, expect, it } from "vitest";
import plugin from "./server.js";

interface RpcCall {
  pluginId: string;
  method: string;
  input?: unknown;
}

interface AccountBehaviour {
  serverUrl: string | null;
  fetch: (input: { method: string; path: string; body: unknown }) => {
    status: number;
    body: unknown;
  };
}

async function load(account: AccountBehaviour) {
  const calls: RpcCall[] = [];
  const host = createFakePluginHost({
    pluginId: "pult--mcp",
    loopbackBaseUrl: "http://127.0.0.1:4000",
    sdk: {
      plugins: {
        callRpc: async (args: RpcCall) => {
          calls.push(args);
          if (args.method === "pult-account.v1.status") {
            return account.serverUrl === null
              ? { state: "signed-out", account: null }
              : {
                  state: "signed-in",
                  account: { serverUrl: account.serverUrl },
                };
          }
          return account.fetch(
            args.input as { method: string; path: string; body: unknown },
          );
        },
      },
    },
  });
  await plugin(host.pult);
  return { host, calls };
}

const SIGNED_OUT: AccountBehaviour = {
  serverUrl: null,
  fetch: () => ({ status: 401, body: null }),
};

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  },
});

function mcpRequest(headers: Record<string, string>): RequestInit {
  return {
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: INITIALIZE,
  };
}

describe("MCP route", () => {
  it("answers a local caller and a gate caller holding an OAuth token for Pult", async () => {
    const { host } = await load(SIGNED_OUT);
    const accepted: Record<string, string>[] = [
      {},
      { "x-pult-gate-auth": "oauth", "x-pult-gate-oauth-scope": "pult" },
    ];
    for (const headers of accepted) {
      const response = await host.harness.fetchHttp(
        "POST",
        "/mcp",
        mcpRequest(headers),
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('"name":"pult"');
    }
  });

  it("refuses web pages and gate callers that are not OAuth clients before any MCP handling", async () => {
    const { host } = await load(SIGNED_OUT);
    const refused: Record<string, string>[] = [
      { origin: "https://evil.example" },
      { "x-pult-gate-auth": "session" },
      { "x-pult-gate-auth": "machine" },
      { "x-pult-gate-auth": "oauth", "x-pult-gate-oauth-scope": "openid" },
    ];
    for (const headers of refused) {
      const response = await host.harness.fetchHttp(
        "POST",
        "/mcp",
        mcpRequest(headers),
      );
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: "forbidden" });
    }
  });
});

describe("Pult mcp", () => {
  it("prints the local address, and the remote one only when signed in", async () => {
    const signedOut = await load(SIGNED_OUT);
    expect(
      JSON.parse(
        (await signedOut.host.harness.runCli(["status", "--json"])).stdout,
      ),
    ).toEqual({
      remoteUrl: null,
      localUrl: "http://127.0.0.1:4000/api/v1/plugins/pult--mcp/http/mcp",
      accountError: null,
    });

    const signedIn = await load({
      serverUrl: "https://sawyer.relay.example.test/",
      fetch: () => ({ status: 200, body: { grants: [] } }),
    });
    expect(
      JSON.parse(
        (await signedIn.host.harness.runCli(["status", "--json"])).stdout,
      ).remoteUrl,
    ).toBe("https://sawyer.relay.example.test/mcp");
  });

  it("показывает следующий шаг для пустого списка, сохраняя пустой массив в JSON", async () => {
    const { host } = await load({
      serverUrl: "https://relay.example.test",
      fetch: () => ({ status: 200, body: { grants: [] } }),
    });
    const text = await host.harness.runCli(["clients"]);
    expect(text.stdout).toContain("No remote apps are connected.");
    expect(text.stdout).toContain("pult mcp status");
    expect((await host.harness.runCli(["clients", "--json"])).stdout).toBe(
      "[]",
    );
  });

  it("предлагает добавить адрес только при наличии удалённого подключения", async () => {
    const { host } = await load(SIGNED_OUT);
    const offline = await host.harness.runCli(["status"]);
    expect(offline.stdout).toContain("pult account login");
    expect(offline.stdout).toContain("Local:");
    expect(offline.stdout).not.toContain("Add the remote address");
    const online = await load({
      serverUrl: "https://relay.example.test",
      fetch: () => ({ status: 200, body: { grants: [] } }),
    });
    const status = await online.host.harness.runCli(["status"]);
    expect(status.stdout).toContain("https://relay.example.test/mcp");
    expect(status.stdout).toContain("Add the remote address");
  });

  it("подсказывает, как повторить запрос при ошибке сервиса аккаунтов", async () => {
    const { host } = await load({
      serverUrl: "https://relay.example.test",
      fetch: () => ({ status: 503, body: null }),
    });
    expect(await host.harness.runCli(["clients"])).toMatchObject({
      exitCode: 1,
      stderr: expect.stringMatching(/503.*try again/),
    });
  });

  it("lists connected apps through the account service", async () => {
    const { host, calls } = await load({
      serverUrl: "https://sawyer.relay.example.test",
      fetch: () => ({
        status: 200,
        body: {
          grants: [
            {
              id: "grant_1",
              clientId: "https://claude.ai/oauth/client.json",
              clientName: "Claude",
              serverId: "srv_1",
              serverHandle: "sawyer",
              scope: "pult",
              createdAt: Date.UTC(2026, 9, 11),
              lastUsedAt: null,
            },
          ],
        },
      }),
    });
    const listed = await host.harness.runCli(["clients"]);
    expect(listed.exitCode).toBe(0);
    expect(listed.stdout).toBe(
      "grant_1  Claude  connected 2026-10-11T00:00:00.000Z  never used",
    );
    expect(calls.at(-1)).toMatchObject({
      pluginId: "pult-account",
      method: "pult-account.v1.fetch",
      input: {
        target: "api",
        method: "GET",
        path: "/api/mcp/grants",
        body: null,
      },
    });
  });

  it("revokes a grant and reports an unknown id as a failure", async () => {
    const revoked: unknown[] = [];
    const { host } = await load({
      serverUrl: "https://sawyer.relay.example.test",
      fetch: (input) => {
        revoked.push(input.body);
        return {
          status: 200,
          body: {
            revoked: (input.body as { grantId: string }).grantId === "grant_1",
          },
        };
      },
    });
    expect((await host.harness.runCli(["revoke", "grant_1"])).exitCode).toBe(0);
    const unknown = await host.harness.runCli(["revoke", "grant_x", "--json"]);
    expect(unknown.exitCode).not.toBe(0);
    expect(JSON.parse(unknown.stdout)).toMatchObject({
      ok: false,
      error: { code: "unknown_grant" },
    });
    expect(revoked).toEqual([{ grantId: "grant_1" }, { grantId: "grant_x" }]);
  });

  it("tells a signed-out Pult to sign in instead of failing obscurely", async () => {
    const { host } = await load(SIGNED_OUT);
    const result = await host.harness.runCli(["clients", "--json"]);
    expect(result.exitCode).not.toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      error: { code: "not_signed_in" },
    });
  });
});
