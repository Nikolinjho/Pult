import { describe, expect, it } from "vitest";
import { parseVisitorHost, validateLabel } from "../src/index.js";

describe("validateLabel", () => {
  it("accepts well-formed handles", () => {
    for (const h of ["sawyer", "abc", "a1b2", "my-server", "x".repeat(30)]) {
      expect(validateLabel(h)).toBeNull();
    }
  });

  it("rejects malformed and reserved handles", () => {
    expect(validateLabel("ab")).toBe("too-short");
    expect(validateLabel("x".repeat(31))).toBe("too-long");
    expect(validateLabel("-lead")).toBe("invalid-format");
    expect(validateLabel("Upper")).toBe("invalid-format");
    expect(validateLabel("has space")).toBe("invalid-format");
    expect(validateLabel("has_underscore")).toBe("invalid-format");
    expect(validateLabel("foo--bar")).toBe("invalid-format");
    expect(validateLabel("a--b")).toBe("invalid-format");
    for (const h of [
      "api",
      "www",
      "docs",
      "admin",
      "oauth",
      "origin",
      "production",
    ]) {
      expect(validateLabel(h)).toBe("reserved");
    }
  });
});

describe("parseVisitorHost", () => {
  it("extracts a bare handle", () => {
    expect(parseVisitorHost("sawyer.relay.example.test", "relay.example.test")).toEqual({
      handle: "sawyer",
      target: null,
    });
    expect(parseVisitorHost("Sawyer.relay.example.test", "relay.example.test")).toEqual({
      handle: "sawyer",
      target: null,
    });
  });

  it("extracts handle--port share hosts", () => {
    expect(parseVisitorHost("sawyer--8000.relay.example.test", "relay.example.test")).toEqual({
      handle: "sawyer",
      target: "8000",
    });
    expect(parseVisitorHost("Sawyer--5173.relay.example.test", "relay.example.test")).toEqual({
      handle: "sawyer",
      target: "5173",
    });
  });

  it("rejects invalid share targets as unroutable", () => {
    expect(parseVisitorHost("sawyer--0.relay.example.test", "relay.example.test")).toBeNull();
    expect(parseVisitorHost("sawyer--99999.relay.example.test", "relay.example.test")).toBeNull();
    expect(parseVisitorHost("sawyer--08000.relay.example.test", "relay.example.test")).toBeNull();
    expect(parseVisitorHost("sawyer--x.relay.example.test", "relay.example.test")).toBeNull();
    expect(parseVisitorHost("foo--80--00.relay.example.test", "relay.example.test")).toBeNull();
  });

  it("rejects the apex, multi-label, and foreign hosts", () => {
    expect(parseVisitorHost("relay.example.test", "relay.example.test")).toBeNull();
    expect(parseVisitorHost("a.b.relay.example.test", "relay.example.test")).toBeNull();
    expect(parseVisitorHost("evil.com", "relay.example.test")).toBeNull();
    expect(parseVisitorHost("relay.example.test.evil.com", "relay.example.test")).toBeNull();
  });
});
