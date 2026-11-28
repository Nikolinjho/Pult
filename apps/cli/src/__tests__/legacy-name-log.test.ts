import { afterEach, describe, expect, it, vi } from "vitest";
import {
  reportLegacyNameUsed,
  setLegacyNameUsageListener,
} from "@pult/config/legacy-names";
import { installLegacyNameUsageLog } from "../legacy-name-log.js";

afterEach(() => {
  setLegacyNameUsageListener(null);
});

describe("installLegacyNameUsageLog", () => {
  it("при уровне debug пишет в stderr одну строку на легаси-имя", () => {
    const write = vi.fn();
    installLegacyNameUsageLog({ PULT_LOG_LEVEL: "debug" }, write);

    reportLegacyNameUsed("legacy-cli-name");
    reportLegacyNameUsed("legacy-cli-name");

    expect(
      write.mock.calls.filter(([line]) =>
        String(line).includes("legacy-cli-name"),
      ),
    ).toEqual([["debug: legacy pre-rename name in use: legacy-cli-name\n"]]);
  });

  it("без уровня debug молчит", () => {
    const write = vi.fn();
    installLegacyNameUsageLog({}, write);

    reportLegacyNameUsed("legacy-cli-quiet-name");

    expect(write).not.toHaveBeenCalled();
  });
});
