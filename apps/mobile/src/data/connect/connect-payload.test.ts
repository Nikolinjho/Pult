import { describe, expect, it } from "vitest";
import {
  parseConnectPairingPayload,
  resolveEnrollmentTarget,
} from "./connect-payload";

describe("parseConnectPairingPayload", () => {
  it("reads the web/CLI JSON payload, normalizing the code and validating URLs", () => {
    expect(
      parseConnectPairingPayload(
        JSON.stringify({
          code: " abcd-efgh ",
          serverUrl: "https://bee.relay.example.test/",
          apex: "https://relay.example.test",
          expiresAt: "2026-08-19T10:00:00Z",
        }),
      ),
    ).toEqual({
      code: "ABCD-EFGH",
      serverUrl: "https://bee.relay.example.test",
      apexUrl: "https://relay.example.test",
      expiresAt: Date.UTC(2026, 7, 19, 10),
    });
    expect(
      parseConnectPairingPayload(
        '{"code":"ABCD-EFGH","expiresAt":1700000000000}',
      ),
    ).toEqual({
      code: "ABCD-EFGH",
      serverUrl: null,
      apexUrl: null,
      expiresAt: 1700000000000,
    });
    expect(parseConnectPairingPayload('{"serverUrl":"https://x.y"}')).toBe(
      null,
    );
    expect(parseConnectPairingPayload("{not json")).toBe(null);
  });

  it.each([
    '{"code":"ABCD-EFGH","serverUrl":"not a url","expiresAt":1700000000000}',
    '{"code":"ABCD-EFGH","apex":"ftp://relay.example.test"}',
    "pult://connect?code=ABCD-EFGH&apexUrl=invalid",
  ])(
    "не подставляет прежний адрес вместо повреждённого адреса из QR",
    (raw) => {
      expect(parseConnectPairingPayload(raw)).toBeNull();
    },
  );

  it("reads a pairing URL and a bare code; rejects arbitrary QR contents", () => {
    expect(
      parseConnectPairingPayload(
        "pult://connect?code=abcd-efgh&serverUrl=https%3A%2F%2Fbee.relay.example.test",
      ),
    ).toEqual({
      code: "ABCD-EFGH",
      serverUrl: "https://bee.relay.example.test",
      apexUrl: null,
      expiresAt: null,
    });
    expect(parseConnectPairingPayload("  abcd-efgh\n")).toEqual({
      code: "ABCD-EFGH",
      serverUrl: null,
      apexUrl: null,
      expiresAt: null,
    });
    expect(parseConnectPairingPayload("https://example.com/menu")).toBe(null);
    expect(parseConnectPairingPayload("hello world")).toBe(null);
    expect(parseConnectPairingPayload("")).toBe(null);
  });
});

describe("resolveEnrollmentTarget", () => {
  it("без адреса ретранслятора требует его для кода и для handle", () => {
    expect(
      resolveEnrollmentTarget({
        code: "abcd-efgh",
        server: "bee",
        apexUrl: "",
      }),
    ).toMatchObject({ ok: false, field: "apexUrl" });
    expect(
      resolveEnrollmentTarget({ code: "ABCD-EFGH", server: "", apexUrl: "" }),
    ).toMatchObject({ ok: false, field: "apexUrl" });
  });

  it("derives the apex from a server URL or an explicit override", () => {
    expect(
      resolveEnrollmentTarget({
        code: "ABCD-EFGH",
        server: "https://stub.localhost:42998/",
        apexUrl: "",
      }),
    ).toEqual({
      ok: true,
      code: "ABCD-EFGH",
      apexUrl: "https://localhost:42998",
      serverUrl: "https://stub.localhost:42998",
    });
    expect(
      resolveEnrollmentTarget({
        code: "ABCD-EFGH",
        server: "bee",
        apexUrl: "https://connect.example.com",
      }),
    ).toEqual({
      ok: true,
      code: "ABCD-EFGH",
      apexUrl: "https://connect.example.com",
      serverUrl: "https://bee.connect.example.com",
    });
    expect(
      resolveEnrollmentTarget({
        code: "ABCD-EFGH",
        server: "",
        apexUrl: "https://relay.example.test",
      }),
    ).toEqual({
      ok: true,
      code: "ABCD-EFGH",
      apexUrl: "https://relay.example.test",
      serverUrl: null,
    });
  });

  it("reports the offending field", () => {
    expect(
      resolveEnrollmentTarget({ code: "  ", server: "bee", apexUrl: "" }),
    ).toMatchObject({ ok: false, field: "code" });
    expect(
      resolveEnrollmentTarget({ code: "ab", server: "bee", apexUrl: "" }),
    ).toMatchObject({ ok: false, field: "code" });
    expect(
      resolveEnrollmentTarget({
        code: "ABCD-EFGH",
        server: "bee server",
        apexUrl: "",
      }),
    ).toMatchObject({ ok: false, field: "server" });
    expect(
      resolveEnrollmentTarget({
        code: "ABCD-EFGH",
        server: "ftp://bee",
        apexUrl: "",
      }),
    ).toMatchObject({ ok: false, field: "server" });
    expect(
      resolveEnrollmentTarget({
        code: "ABCD-EFGH",
        server: "bee",
        apexUrl: "relay.example.test",
      }),
    ).toMatchObject({ ok: false, field: "apexUrl" });
  });
});
