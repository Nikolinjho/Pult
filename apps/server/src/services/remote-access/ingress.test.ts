import { createAdaptorServer } from "@hono/node-server";
import { createMigratedConnection } from "@pult/db/testing";
import { Hono } from "hono";
import type { AddressInfo } from "node:net";
import { request, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createRemoteAccessGate } from "./gate.js";
import { createIngressController } from "./ingress.js";
import { RemoteAccessService } from "./service.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function startMain(app: Hono): Promise<number> {
  const server = createAdaptorServer({ fetch: app.fetch }) as Server;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(
    () => new Promise((resolve) => server.close(() => resolve())),
  );
  return (server.address() as AddressInfo).port;
}

function statusOf(url: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(url, { headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    req.once("error", reject);
    req.end();
  });
}

describe("удалённый слушатель", () => {
  it("закрывает запросы с loopback на удалённом порту и не трогает основной", async () => {
    const service = new RemoteAccessService({ db: createMigratedConnection() });
    const app = new Hono();
    app.use("*", createRemoteAccessGate(service));
    app.get("/api/v1/ping", (context) => context.json({ ok: true }));
    const mainPort = await startMain(app);
    await service.attachIngress(
      createIngressController({ fetch: app.fetch, injectWebSocket: () => undefined }),
    );
    cleanups.push(() => service.detachIngress());
    await service.setPassword("a long enough passphrase");
    const status = await service.setEnabled(true);
    service.setPublicOrigin("tailscale", "https://box.example-tailnet.ts.net");
    expect(status.gateActive).toBe(true);
    expect(status.ingressUrl).not.toBeNull();

    const remote = await statusOf(
      `${status.ingressUrl}/api/v1/ping`,
      "box.example-tailnet.ts.net",
    );
    expect(remote).toBe(401);
    const local = await fetch(`http://127.0.0.1:${mainPort}/api/v1/ping`);
    expect(local.status).toBe(200);

    const disabled = await service.setEnabled(false);
    expect(disabled.listening).toBe(false);
    await expect(fetch(`${status.ingressUrl}/api/v1/ping`)).rejects.toThrow();
  });

  it("переезжает на свободный порт, если сохранённый занят", async () => {
    const blocker = new Hono();
    const busyPort = await startMain(blocker);
    const controller = createIngressController({
      fetch: blocker.fetch,
      injectWebSocket: () => undefined,
    });
    const port = await controller.start(busyPort);
    cleanups.push(() => controller.stop());
    expect(port).not.toBe(busyPort);
  });
});
