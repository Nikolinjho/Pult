import { describe, expect, it } from "vitest";
import { formatHomePathForDisplay } from "@pult/shared-ui/lib/utils";

describe("formatHomePathForDisplay", () => {
  it.each([
    ["/Users/you", "~"],
    ["/Users/you/.pult/plugins/github", "~/.pult/plugins/github"],
    ["/home/u/.pult/skills/review", "~/.pult/skills/review"],
    ["/root/.pult/automations/run.sh", "~/.pult/automations/run.sh"],
    ["C:\\Users\\you\\.pult\\plugins", "~\\.pult\\plugins"],
  ])("compacts a conventional home path %s", (path, expected) => {
    expect(formatHomePathForDisplay(path)).toBe(expected);
  });

  it.each([
    "/managed/plugins/github",
    "/Volumes/work/plugins/github",
    "skills.sh/example/writing-voice",
    "SKILL.md",
  ])("preserves a path outside a conventional home %s", (path) => {
    expect(formatHomePathForDisplay(path)).toBe(path);
  });
});
