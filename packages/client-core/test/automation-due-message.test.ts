import { describe, expect, it } from "vitest";
import { LEGACY_MESSAGE_MARKER_TAG } from "@pult/config/legacy-names";
import { parseAutomationDueMessage } from "../src/timeline/automation-due-message.js";

describe("parseAutomationDueMessage", () => {
  it("returns the automation id and the prompt offset after the marker", () => {
    const text =
      "[pult automation due:auto_zto0dtbcxme]\n\nWeekday unread digest.";
    const parsed = parseAutomationDueMessage(text);
    expect(parsed?.automationId).toBe("auto_zto0dtbcxme");
    expect(text.slice(parsed?.bodyOffset ?? 0)).toBe("Weekday unread digest.");
  });

  it("ignores text that only mentions the marker later on", () => {
    expect(
      parseAutomationDueMessage("See [pult automation due:auto_1] for details"),
    ).toBeNull();
  });

  it("ignores other Pult prefixes and malformed markers", () => {
    expect(parseAutomationDueMessage("[pult system]\n\nhello")).toBeNull();
    expect(
      parseAutomationDueMessage("[pult automation due:]\n\nhello"),
    ).toBeNull();
    expect(parseAutomationDueMessage("[pult automation due:auto_1")).toBeNull();
  });

  it("читает старый маркер из сохранённых тредов", () => {
    const text = `[${LEGACY_MESSAGE_MARKER_TAG} automation due:auto_old]\n\nDigest.`;
    const parsed = parseAutomationDueMessage(text);
    expect(parsed?.automationId).toBe("auto_old");
    expect(text.slice(parsed?.bodyOffset ?? 0)).toBe("Digest.");
  });
});
