import { describe, expect, it } from "vitest";
import {
  formatCommitCount,
  formatCommitDate,
  groupCommitsByDay,
} from "./commit-days.js";

const NOW = new Date(2026, 5, 15, 13, 0).getTime();

function at(day: number, hour: number, year = 2026): number {
  return new Date(year, 5, day, hour, 5).getTime();
}

function commit(value: string, authoredAt: number) {
  return { value, authoredAt };
}

describe("groupCommitsByDay", () => {
  it("делит коммиты на сегодня, вчера и более ранние дни", () => {
    const groups = groupCommitsByDay(
      [
        commit("c5", at(15, 12)),
        commit("c4", at(15, 0)),
        commit("c3", at(14, 23)),
        commit("c2", at(10, 9)),
        commit("c1", at(10, 9, 2025)),
      ],
      NOW,
      "ru",
    );
    expect(
      groups.map((group) => [
        group.label,
        group.isToday,
        group.commits.map((entry) => entry.value),
      ]),
    ).toEqual([
      ["Сегодня, 15 июня", true, ["c5", "c4"]],
      ["Вчера, 14 июня", false, ["c3"]],
      ["10 июня", false, ["c2"]],
      ["10 июня 2025 г.", false, ["c1"]],
    ]);
  });

  it("собирает день в одну группу, если после rebase даты идут не по порядку", () => {
    const groups = groupCommitsByDay(
      [
        commit("c3", at(14, 10)),
        commit("c2", at(15, 9)),
        commit("c1", at(14, 18)),
      ],
      NOW,
      "en",
    );
    expect(
      groups.map((group) => [
        group.label,
        group.commits.map((entry) => entry.value),
      ]),
    ).toEqual([
      ["Today, June 15", ["c2"]],
      ["Yesterday, June 14", ["c3", "c1"]],
    ]);
  });

  it("не создаёт групп без коммитов", () => {
    expect(groupCommitsByDay([], NOW, "en")).toEqual([]);
  });
});

it.each([
  [1, "1 коммит", "1 commit"],
  [3, "3 коммита", "3 commits"],
  [11, "11 коммитов", "11 commits"],
])("согласует число коммитов (%i)", (count, ru, en) => {
  expect(formatCommitCount(count, "ru")).toBe(ru);
  expect(formatCommitCount(count, "en")).toBe(en);
});

it("показывает дату выбранного коммита без слов «сегодня» и «вчера»", () => {
  expect(formatCommitDate(at(14, 21), "ru")).toBe("14 июн., 21:05");
});
