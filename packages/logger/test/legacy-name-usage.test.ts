import { describe, expect, it, vi } from "vitest";
import {
  reportLegacyNameUsed,
  setLegacyNameUsageListener,
} from "@pult/config/legacy-names";
import { logLegacyNameUsage } from "../src/index.js";

describe("logLegacyNameUsage", () => {
  it("пишет одну debug-строку на каждое использованное легаси-имя", () => {
    const debug = vi.fn();
    logLegacyNameUsage({ debug });
    try {
      reportLegacyNameUsed("legacy-logger-name");
      reportLegacyNameUsed("legacy-logger-name");

      expect(
        debug.mock.calls.filter(
          ([fields]) => fields.legacyName === "legacy-logger-name",
        ),
      ).toEqual([
        [{ legacyName: "legacy-logger-name" }, "Legacy pre-rename name in use"],
      ]);
    } finally {
      setLegacyNameUsageListener(null);
    }
  });
});
