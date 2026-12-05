import { describe, expect, it } from "vitest";
import { serverCredentialFromHeaders } from "../src/index.js";

describe("serverCredentialFromHeaders", () => {
  it("reads either the bearer token or the machine header", () => {
    expect(
      serverCredentialFromHeaders(
        new Headers({ authorization: "Bearer pultcred_a" }),
      ),
    ).toBe("pultcred_a");
    expect(
      serverCredentialFromHeaders(
        new Headers({ "x-pult-connect-machine": "pultcred_b" }),
      ),
    ).toBe("pultcred_b");
    expect(
      serverCredentialFromHeaders(
        new Headers({
          authorization: "Bearer pultcred_a",
          "x-pult-connect-machine": "pultcred_a",
        }),
      ),
    ).toBe("pultcred_a");
    expect(
      serverCredentialFromHeaders(new Headers({ authorization: "Basic abc" })),
    ).toBe("");
    expect(serverCredentialFromHeaders(new Headers())).toBe("");
  });
});
