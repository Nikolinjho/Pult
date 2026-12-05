import { describe, expect, it } from "vitest";
import {
  classifyRequestOrigin,
  forwardedClientAddress,
  requestSocketInfo,
} from "./request-origin.js";

const noHeaders = () => undefined;

describe("классификация источника запроса", () => {
  it("считает удалённым всё, что пришло на порт удалённого доступа, даже с loopback", () => {
    expect(
      classifyRequestOrigin({
        socket: { localPort: 45_000, remoteAddress: "127.0.0.1" },
        isIngressPort: (port) => port === 45_000,
        header: noHeaders,
      }),
    ).toEqual({ kind: "remote", via: "ingress" });
  });

  it("считает удалённым запрос с заголовком Funnel на основном порту", () => {
    expect(
      classifyRequestOrigin({
        socket: { localPort: 38_886, remoteAddress: "127.0.0.1" },
        isIngressPort: (port) => port === 45_000,
        header: (name) =>
          name === "tailscale-funnel-request" ? "?1" : undefined,
      }),
    ).toEqual({ kind: "remote", via: "funnel-header" });
  });

  it("считает удалённым запрос с не-loopback адреса", () => {
    expect(
      classifyRequestOrigin({
        socket: { localPort: 38_886, remoteAddress: "100.64.0.9" },
        isIngressPort: () => false,
        header: noHeaders,
      }),
    ).toEqual({ kind: "remote", via: "network" });
  });

  it("не доверяет IPv4-mapped адресу как loopback", () => {
    expect(
      classifyRequestOrigin({
        socket: { localPort: 38_886, remoteAddress: "::ffff:10.0.0.5" },
        isIngressPort: () => false,
        header: noHeaders,
      }).kind,
    ).toBe("remote");
  });

  it("оставляет локальным loopback-запрос на основной порт", () => {
    expect(
      classifyRequestOrigin({
        socket: { localPort: 38_886, remoteAddress: "::1" },
        isIngressPort: (port) => port === 45_000,
        header: (name) =>
          name === "x-forwarded-for" ? "203.0.113.1" : undefined,
      }),
    ).toEqual({ kind: "local" });
  });

  it("считает локальным loopback-запрос, когда удалённый слушатель не запускался", () => {
    expect(
      classifyRequestOrigin({
        socket: { localPort: 38_886, remoteAddress: "127.0.0.1" },
        isIngressPort: () => false,
        header: noHeaders,
      }),
    ).toEqual({ kind: "local" });
  });

  it("читает сокет из окружения узла", () => {
    expect(
      requestSocketInfo({
        incoming: { socket: { localPort: 1, remoteAddress: "127.0.0.1" } },
      }),
    ).toEqual({ localPort: 1, remoteAddress: "127.0.0.1" });
    expect(requestSocketInfo(undefined)).toBeNull();
  });

  it("берёт последний адрес из X-Forwarded-For", () => {
    expect(
      forwardedClientAddress(
        (name) =>
          name === "x-forwarded-for" ? "10.9.9.9, 203.0.113.4" : undefined,
        "127.0.0.1",
      ),
    ).toBe("203.0.113.4");
    expect(forwardedClientAddress(noHeaders, "127.0.0.1")).toBe("127.0.0.1");
  });
});
