import { describe, expect, it } from "vitest";
import { sessionCookieSpec } from "./cookie-store";

const session = {
  cookie: {
    name: "__Secure-pult-connect.desktop_session",
    value: "abc.def",
    domain: ".relay.example.test",
    expiresAt: Date.UTC(2026, 7, 18, 11),
  },
};

describe("sessionCookieSpec", () => {
  it("marks the cookie Secure only for https servers", () => {
    expect(sessionCookieSpec(session, "https://bee.relay.example.test")).toEqual({
      name: "__Secure-pult-connect.desktop_session",
      value: "abc.def",
      domain: ".relay.example.test",
      path: "/",
      secure: true,
      httpOnly: true,
      expires: "2026-08-18T11:00:00.000+00:00",
    });
    expect(
      sessionCookieSpec(
        { cookie: { ...session.cookie, domain: "127.0.0.1" } },
        "http://127.0.0.1:42998",
      ),
    ).toMatchObject({ secure: false, domain: "127.0.0.1" });
  });

  it("rejects a cookie domain the server host does not domain-match", () => {
    const rogue = "https://bee.relay.example.test.evil.example";
    for (const domain of ["bee.relay.example.test", ".relay.example.test", "relay.example.test"]) {
      expect(() =>
        sessionCookieSpec({ cookie: { ...session.cookie, domain } }, rogue),
      ).toThrow(/does not match bee\.relay\.example\.test\.evil\.example/u);
    }
    expect(() =>
      sessionCookieSpec(
        { cookie: { ...session.cookie, domain: "ant.relay.example.test" } },
        "https://bee.relay.example.test",
      ),
    ).toThrow(/does not match/u);
    expect(() =>
      sessionCookieSpec(
        { cookie: { ...session.cookie, domain: "ee.relay.example.test" } },
        "https://bee.relay.example.test",
      ),
    ).toThrow(/does not match/u);
  });

  it("accepts the host itself and any parent domain", () => {
    for (const domain of [
      "bee.relay.example.test",
      ".bee.relay.example.test",
      ".relay.example.test",
      "relay.example.test",
      "Relay.Example.Test",
    ]) {
      expect(
        sessionCookieSpec(
          { cookie: { ...session.cookie, domain } },
          "https://bee.relay.example.test",
        ),
      ).toMatchObject({ domain });
    }
  });
});
