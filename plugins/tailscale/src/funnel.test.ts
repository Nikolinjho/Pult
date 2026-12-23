import { afterEach, describe, expect, it } from "vitest";
import {
  createFakePluginHost,
  type FakePluginHost,
} from "@pult/plugin-sdk/testing";
import type { GateProbe } from "./funnel-probe.js";
import { createTailscalePlugin } from "./plugin.js";
import type { RemoteAccessGateStatus } from "./tailscale.js";
import { FakeTailscale } from "./testing/fake-tailscale.js";
import type { TailscaleStatus } from "./types.js";

const TARGET = "http://127.0.0.1:38886";
const INGRESS = "http://127.0.0.1:45001";
const PUBLIC_URL = "https://mini.tail1234.ts.net";

const hosts: FakePluginHost[] = [];

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.harness.dispose();
});

interface Gate {
  status: RemoteAccessGateStatus;
  origins: (string | null)[];
}

function fakeGate(overrides: Partial<RemoteAccessGateStatus> = {}): Gate {
  return {
    status: {
      enabled: true,
      gateActive: true,
      ingressUrl: INGRESS,
      gateId: "gate-one",
      ...overrides,
    },
    origins: [],
  };
}

async function load(
  cli: FakeTailscale,
  gate: Gate,
  probes: {
    public?: () => GateProbe;
    ingress?: () => GateProbe;
  } = {},
) {
  const publicProbes: string[] = [];
  const host = createFakePluginHost({
    pluginId: "pult--tailscale",
    loopbackBaseUrl: TARGET,
  });
  hosts.push(host);
  await createTailscalePlugin({
    locate: async () => cli,
    fetch: async (input) => {
      const url = new URL(String(input));
      if (url.origin === TARGET) {
        return Response.json({ ok: true, launchId: "launch-1" });
      }
      throw new Error("connect ECONNREFUSED");
    },
    listening: async () => false,
    timing: {
      freshMs: 0,
      probeRetryMs: 1,
      funnelVerifyAttempts: 2,
      funnelVerifyDelayMs: 1,
    },
    pollIntervalMs: 60_000,
    remoteAccess: {
      status: async () => ({ ...gate.status }),
      setPublicOrigin: async (origin) => {
        gate.origins.push(origin);
      },
      createSignInLink: async () => ({
        id: "link-one",
        url: `${PUBLIC_URL}/remote-auth/sign-in#link=one-time`,
        expiresAt: 1_800_000_000_000,
      }),
      signInLinkState: async (linkId) => ({
        status: linkId === "link-one" ? "used" : "expired",
        deviceLabel: linkId === "link-one" ? "iPhone (Safari)" : null,
      }),
    },
    probePublic: async (url) => {
      publicProbes.push(url);
      return probes.public?.() ?? { result: "gated" };
    },
    probeIngress: async () => probes.ingress?.() ?? { result: "gated" },
  })(host.pult);
  return { host, publicProbes };
}

function funnelCalls(cli: FakeTailscale): string[][] {
  return cli.calls.filter((args) => args[0] === "funnel");
}

describe("публичный доступ через Funnel", () => {
  it("не включает Funnel, пока удалённый доступ выключен", async () => {
    const cli = new FakeTailscale();
    const { host } = await load(cli, fakeGate({ enabled: false, gateActive: false }));
    await expect(host.harness.callRpc("funnelOn", null)).rejects.toThrow(
      /Turn on remote access/u,
    );
    expect(funnelCalls(cli)).toEqual([]);
  });

  it("не включает Funnel, пока служба входа не запущена", async () => {
    const cli = new FakeTailscale();
    const { host } = await load(
      cli,
      fakeGate({ gateActive: false, ingressUrl: null }),
    );
    const result = await host.harness.runCli(["funnel-on"]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("pult remote status");
    expect(funnelCalls(cli)).toEqual([]);
  });

  it("не включает Funnel, если локальный шлюз не ответил 401", async () => {
    const cli = new FakeTailscale();
    const gate = fakeGate();
    const { host } = await load(cli, gate, {
      ingress: () => ({ result: "exposed", detail: "answered HTTP 200" }),
    });
    await expect(host.harness.callRpc("funnelOn", null)).rejects.toThrow(
      /Funnel stays off/u,
    );
    expect(funnelCalls(cli)).toEqual([]);
    expect(gate.origins.at(-1)).toBeNull();
  });

  it("направляет Funnel на порт входа и сообщает успех только после внешней проверки 401", async () => {
    const cli = new FakeTailscale();
    const gate = fakeGate();
    const { host, publicProbes } = await load(cli, gate);
    const status = (await host.harness.callRpc(
      "funnelOn",
      null,
    )) as TailscaleStatus;
    expect(cli.web.get(443)).toEqual({ proxy: INGRESS, funnel: true });
    expect(gate.origins).toContain(PUBLIC_URL);
    expect(publicProbes).toEqual([PUBLIC_URL]);
    expect(status.funnel).toMatchObject({ state: "on", url: PUBLIC_URL });
    const qr = (await host.harness.callRpc("qr", null)) as {
      url: string;
      kind: string;
    };
    expect(new URL(qr.url).origin).toBe(PUBLIC_URL);
    expect(qr.kind).toBe("public");
  });

  it("сразу выключает Funnel, если снаружи открывается без входа", async () => {
    const cli = new FakeTailscale();
    const gate = fakeGate();
    const { host } = await load(cli, gate, {
      public: () => ({ result: "exposed", detail: "answered HTTP 200 without asking to sign in" }),
    });
    await expect(host.harness.callRpc("funnelOn", null)).rejects.toThrow(
      /turned Funnel off again/u,
    );
    expect(cli.web.has(443)).toBe(false);
    expect(gate.origins.at(-1)).toBeNull();
  });

  it("не сообщает успех, пока публичный адрес не отвечает", async () => {
    const cli = new FakeTailscale();
    const { host } = await load(cli, fakeGate(), {
      public: () => ({ result: "unreachable", detail: "getaddrinfo ENOTFOUND" }),
    });
    const status = (await host.harness.callRpc(
      "funnelOn",
      null,
    )) as TailscaleStatus;
    expect(status.funnel.state).toBe("verifying");
    expect(status.funnel.message).toContain("ENOTFOUND");
    const result = await host.harness.runCli(["funnel-on"]);
    expect(result.stdout).not.toContain("got 401");
  });

  it("переносит собственный Serve Pult с 443 на порт Pult, чтобы оба маршрута работали", async () => {
    const cli = new FakeTailscale();
    const { host } = await load(cli, fakeGate());
    await host.harness.callRpc("setup", null);
    expect(cli.web.get(443)?.proxy).toBe(TARGET);
    await host.harness.callRpc("funnelOn", null);
    expect(cli.web.get(443)).toEqual({ proxy: INGRESS, funnel: true });
    expect(cli.web.get(38886)?.proxy).toBe(TARGET);
    const status = (await host.harness.callRpc("status", null)) as TailscaleStatus;
    expect(status.serve).toMatchObject({
      url: `${PUBLIC_URL}:38886`,
      owner: "pult",
      funnel: false,
    });
  });

  it("берёт 8443, если 443 занят чужим сервисом", async () => {
    const cli = new FakeTailscale();
    cli.map(443, "http://127.0.0.1:9000");
    const { host } = await load(cli, fakeGate());
    const status = (await host.harness.callRpc(
      "funnelOn",
      null,
    )) as TailscaleStatus;
    expect(cli.web.get(443)?.proxy).toBe("http://127.0.0.1:9000");
    expect(status.funnel.url).toBe(`${PUBLIC_URL}:8443`);
  });

  it("выключает Funnel сам, когда шлюз выключили", async () => {
    const cli = new FakeTailscale();
    const gate = fakeGate();
    const { host } = await load(cli, gate);
    await host.harness.callRpc("funnelOn", null);
    gate.status = { ...gate.status, enabled: false, gateActive: false };
    const service = host.harness.runService("monitor");
    await expect.poll(() => cli.web.has(443)).toBe(false);
    service.controller.abort();
    const status = (await host.harness.callRpc("status", null)) as TailscaleStatus;
    expect(status.funnel.state).toBe("off");
    expect(status.funnel.message).toContain("remote sign-in is off");
    expect(gate.origins.at(-1)).toBeNull();
  });

  it("перенаправляет Funnel на новый порт входа после перезапуска", async () => {
    const cli = new FakeTailscale();
    const gate = fakeGate();
    const { host } = await load(cli, gate);
    await host.harness.callRpc("funnelOn", null);
    gate.status = { ...gate.status, ingressUrl: "http://127.0.0.1:45777" };
    const service = host.harness.runService("monitor");
    await expect
      .poll(() => cli.web.get(443)?.proxy)
      .toBe("http://127.0.0.1:45777");
    service.controller.abort();
  });

  it("выключает Funnel при удалении через teardown", async () => {
    const cli = new FakeTailscale();
    const gate = fakeGate();
    const { host } = await load(cli, gate);
    await host.harness.callRpc("setup", null);
    await host.harness.callRpc("funnelOn", null);
    await host.harness.callRpc("teardown", null);
    expect(cli.web.size).toBe(0);
    expect(gate.origins.at(-1)).toBeNull();
  });

  it("выключает Funnel командой и показывает статус", async () => {
    const cli = new FakeTailscale();
    const { host } = await load(cli, fakeGate());
    await host.harness.runCli(["funnel-on"]);
    const on = await host.harness.runCli(["funnel-status"]);
    expect(on.stdout).toContain("funnel: on, sign-in required");
    const off = await host.harness.runCli(["funnel-off"]);
    expect(off.exitCode).toBe(0);
    expect(cli.web.has(443)).toBe(false);
    const json = await host.harness.runCli(["funnel-status", "--json"]);
    expect(JSON.parse(json.stdout)).toMatchObject({ state: "off" });
  });

  it("отдаёт одноразовый QR-код для входа, пока Funnel включён", async () => {
    const { host } = await load(new FakeTailscale(), fakeGate());
    await host.harness.callRpc("funnelOn", null);
    expect(await host.harness.callRpc("qr", null)).toMatchObject({
      kind: "public",
      url: `${PUBLIC_URL}/remote-auth/sign-in#link=one-time`,
      linkId: "link-one",
      svg: expect.stringContaining("<svg"),
    });
    expect(
      await host.harness.callRpc("qrState", { linkId: "link-one" }),
    ).toEqual({ status: "used", deviceLabel: "iPhone (Safari)" });
    const terminal = await host.harness.runCli(["qr"]);
    expect(terminal.stdout).toContain("without a password");
    await host.harness.callRpc("funnelOff", null);
    expect(await host.harness.callRpc("qr", null)).not.toMatchObject({
      kind: "public",
    });
  });
});
