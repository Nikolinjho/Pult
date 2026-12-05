import { describe, expect, it } from "vitest";
import { mcpAccessProblem } from "./access.js";

function problem(headers: Record<string, string>) {
  return mcpAccessProblem(new Headers(headers));
}

describe("mcpAccessProblem", () => {
  it("lets a local caller with no gate headers through", () => {
    expect(problem({})).toBeNull();
  });

  it("refuses a local request that comes from a web page", () => {
    expect(problem({ origin: "https://evil.example" })).toMatchObject({
      status: 403,
    });
    expect(problem({ origin: "http://127.0.0.1:38886" })).toMatchObject({
      status: 403,
    });
  });

  it.each(["session", "machine", "", "OAuth"])(
    "refuses a gate request authenticated as %j",
    (kind) => {
      expect(
        problem({ "x-pult-gate-auth": kind, "x-pult-gate-oauth-scope": "pult" }),
      ).toMatchObject({ status: 403 });
    },
  );

  it("lets a gate request with an OAuth token for Pult through", () => {
    expect(
      problem({ "x-pult-gate-auth": "oauth", "x-pult-gate-oauth-scope": "pult" }),
    ).toBeNull();
    expect(
      problem({
        "x-pult-gate-auth": "oauth",
        "x-pult-gate-oauth-scope": "openid pult",
      }),
    ).toBeNull();
  });

  it("refuses an OAuth request without the Pult scope", () => {
    for (const scope of ["", "openid", "pultx", "pult:all"]) {
      expect(
        problem({ "x-pult-gate-auth": "oauth", "x-pult-gate-oauth-scope": scope }),
      ).toMatchObject({ status: 403 });
    }
  });
});
