import { describe, expect, it } from "vitest";
import { resolveConnectBaseUrl } from "../src/index.js";

describe("resolveConnectBaseUrl", () => {
  it("без настроенного адреса возвращает null и никуда не подключается", () => {
    expect(resolveConnectBaseUrl({})).toBeNull();
    expect(resolveConnectBaseUrl({ PULT_CONNECT_BASE_URL: "  " })).toBeNull();
  });

  it("принимает голый https-origin и локальный адрес для разработки", () => {
    expect(
      resolveConnectBaseUrl({
        PULT_CONNECT_BASE_URL: "https://relay.example.com/",
      }),
    ).toBe("https://relay.example.com");
    expect(
      resolveConnectBaseUrl({
        PULT_CONNECT_BASE_URL: "http://relay.localhost:4100",
      }),
    ).toBe("http://relay.localhost:4100");
  });

  it("отклоняет адрес с путём, учётными данными или открытым http", () => {
    for (const value of [
      "https://relay.example.com/app",
      "https://user:pass@relay.example.com",
      "http://relay.example.com",
      "http://relay.localhost",
      "not a url",
    ]) {
      expect(() =>
        resolveConnectBaseUrl({ PULT_CONNECT_BASE_URL: value }),
      ).toThrow(/PULT_CONNECT_BASE_URL/);
    }
  });
});
