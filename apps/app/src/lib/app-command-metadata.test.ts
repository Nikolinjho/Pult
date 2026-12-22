import { describe, expect, it } from "vitest";
import { english, translateRussian } from "@/lib/i18n";
import { APP_COMMAND_GROUPS, localizeAppCommand } from "./app-command-metadata";

const COMMANDS = APP_COMMAND_GROUPS.flatMap((group) => group.commands);
const CYRILLIC = /[а-яё]/iu;

describe("localizeAppCommand", () => {
  it.each(COMMANDS.map((metadata) => [metadata.command, metadata] as const))(
    "переводит название и описание команды %s",
    (_command, metadata) => {
      const original = localizeAppCommand(metadata, english);
      const russian = localizeAppCommand(metadata, translateRussian);
      expect(russian.label).toMatch(CYRILLIC);
      expect(russian.description).toMatch(CYRILLIC);
      expect(
        [
          original.label,
          original.description,
          russian.label,
          russian.description,
        ].join(" "),
      ).not.toContain("{");
      expect(russian.keywords).toContain(original.label);
      expect(original.keywords).toContain(russian.label);
    },
  );

  it("подставляет номер в общий перевод", () => {
    const metadata = COMMANDS.find(
      (candidate) => candidate.command === "thread.jump.3",
    )!;
    expect(localizeAppCommand(metadata, english).label).toBe("Open thread 3");
    expect(localizeAppCommand(metadata, translateRussian).label).toBe(
      "Открыть тред 3",
    );
  });

  it("переводит названия групп, а термин Workspace оставляет английским", () => {
    for (const group of APP_COMMAND_GROUPS) {
      if (group.label === "Workspace") {
        expect(translateRussian(group.label)).toBe("Workspace");
        continue;
      }
      expect(translateRussian(group.label)).toMatch(CYRILLIC);
    }
  });
});
