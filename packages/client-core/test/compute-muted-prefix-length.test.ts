import { describe, expect, it } from "vitest";
import { LEGACY_MESSAGE_MARKER_TAG } from "@pult/config/legacy-names";
import { computeMutedPrefixLength } from "../src/timeline/compute-muted-prefix-length.js";

describe("computeMutedPrefixLength", () => {
  it("returns 0 for user-initiated text", () => {
    expect(computeMutedPrefixLength("user", "[pult system]\n\nhello")).toBe(0);
  });

  it("returns 0 when text does not start with [pult", () => {
    expect(computeMutedPrefixLength("system", "hello world")).toBe(0);
    expect(computeMutedPrefixLength("agent", "[other] body")).toBe(0);
  });

  it("returns 0 when there is no closing ]", () => {
    expect(computeMutedPrefixLength("system", "[pult system unclosed")).toBe(0);
  });

  it("eats \\n\\n after ] for block-form messages", () => {
    const text = "[pult system]\n\nWelcome!";
    expect(computeMutedPrefixLength("system", text)).toBe(15);
    expect(text.slice(15)).toBe("Welcome!");
  });

  it("eats a single space after ] for inline-form messages", () => {
    const text = "[pult system] Thread completed.";
    expect(computeMutedPrefixLength("system", text)).toBe(14);
    expect(text.slice(14)).toBe("Thread completed.");
  });

  it("returns text.length when the entire text is the prefix", () => {
    const text = "[pult system]";
    expect(computeMutedPrefixLength("system", text)).toBe(text.length);
  });

  it("handles the agent prefix shape", () => {
    const prefix = "[pult message from thread:thr_sender]";
    const text = `${prefix}\n\nHi`;
    expect(computeMutedPrefixLength("agent", text)).toBe(prefix.length + 2);
    expect(text.slice(prefix.length + 2)).toBe("Hi");
  });

  it("глушит и старый маркер из сохранённых тредов", () => {
    const text = `[${LEGACY_MESSAGE_MARKER_TAG} workflow finished · run_1]\n\nDone`;
    const prefixLength = computeMutedPrefixLength("system", text);
    expect(text.slice(prefixLength)).toBe("Done");
  });
});
