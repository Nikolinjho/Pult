import { describe, expect, it } from "vitest";

import { connectReturnTo } from "./connect-return-to";

describe("connect return-to URLs", () => {
  it("accepts immediate connect subdomains for the current app domain", () => {
    expect(
      connectReturnTo(
        "https://sawyer.relay.example.test/projects?tab=threads",
        "https://relay.example.test",
      ),
    ).toBe("https://sawyer.relay.example.test/projects?tab=threads");
  });

  it("accepts staging connect subdomains", () => {
    expect(
      connectReturnTo(
        "https://sawyer.relay-staging.example.test/",
        "https://relay-staging.example.test",
      ),
    ).toBe("https://sawyer.relay-staging.example.test/");
  });

  it("accepts local Cloud handles under the shared cookie domain", () => {
    expect(
      connectReturnTo(
        "http://sawyer.pult.localhost:42745/threads/thr_1",
        "http://pult.localhost:42745",
      ),
    ).toBe("http://sawyer.pult.localhost:42745/threads/thr_1");
  });

  it("rejects nested subdomains and off-domain return targets", () => {
    expect(
      connectReturnTo("https://a.b.relay.example.test/", "https://relay.example.test"),
    ).toBeNull();
    expect(
      connectReturnTo("https://evil.test/", "https://relay.example.test"),
    ).toBeNull();
  });

  it("rejects protocol downgrades", () => {
    expect(
      connectReturnTo("http://sawyer.relay.example.test/", "https://relay.example.test"),
    ).toBeNull();
  });

  it("treats absent and the literal 'null'/'undefined' strings as no return target", () => {
    expect(connectReturnTo(null, "https://relay.example.test")).toBeNull();
    expect(connectReturnTo(undefined, "https://relay.example.test")).toBeNull();
    expect(connectReturnTo("", "https://relay.example.test")).toBeNull();
    expect(connectReturnTo("null", "https://relay.example.test")).toBeNull();
    expect(connectReturnTo("undefined", "https://relay.example.test")).toBeNull();
  });
});
