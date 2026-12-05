import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { probeIngressGate, probePublicGate } from "./funnel-probe.js";

const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise((resolve) => server.close(resolve));
  }
});

async function serve(
  status: number,
  gate: string | null,
  hosts: string[] = [],
): Promise<string> {
  const server = createServer((request, response) => {
    hosts.push(request.headers.host ?? "");
    if (gate !== null) response.setHeader("x-pult-gate", gate);
    response.statusCode = status;
    response.end("{}");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("проверка шлюза снаружи", () => {
  it("засчитывает только 401 с идентификатором своего шлюза", async () => {
    const gated = await serve(401, "gate-one");
    expect(await probePublicGate(fetch, gated, "gate-one", 2_000)).toEqual({
      result: "gated",
    });
    expect(
      (await probePublicGate(fetch, gated, "gate-two", 2_000)).result,
    ).toBe("exposed");
  });

  it("считает открытым ответ 200 без входа", async () => {
    const open = await serve(200, null);
    expect(await probePublicGate(fetch, open, "gate-one", 2_000)).toMatchObject({
      result: "exposed",
    });
  });

  it("отличает недоступный адрес от открытого", async () => {
    expect(
      (await probePublicGate(fetch, "http://127.0.0.1:1", "gate-one", 2_000))
        .result,
    ).toBe("unreachable");
  });

  it("передаёт публичный Host на порт входа", async () => {
    const hosts: string[] = [];
    const ingress = await serve(401, "gate-one", hosts);
    expect(
      await probeIngressGate(ingress, "mini.tail1234.ts.net", "gate-one", 2_000),
    ).toEqual({ result: "gated" });
    expect(hosts).toEqual(["mini.tail1234.ts.net"]);
  });
});
