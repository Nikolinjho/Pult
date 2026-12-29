import { describe, expect, it } from "vitest";
import {
  annotation,
  candidateNotes,
  isShippedPath,
  planCandidate,
  unexpectedFailures,
  unreleasedNotes,
} from "../../../scripts/release-candidate.mjs";

describe("номер RC", () => {
  it("начинает с rc.1 и сравнивает код с обычным релизом", () => {
    expect(planCandidate({ version: "1.4.2", tags: ["v1.4.2"] })).toEqual({
      version: "1.5.0-rc.1",
      previousTag: "v1.4.2",
    });
  });

  it("продолжает нумерацию по числу и не путает RC других версий", () => {
    const tags = [
      "v1.4.0",
      "v1.4.0-rc.30",
      "v1.5.0-rc.9",
      "v1.5.0-rc.10",
      "v1.5.0-rc.x",
      "v1.50.0-rc.40",
    ];
    expect(planCandidate({ version: "1.4.0", tags })).toEqual({
      version: "1.5.0-rc.11",
      previousTag: "v1.5.0-rc.10",
    });
  });

  it("собирает RC без сравнения, если тега ещё нет, и отклоняет предварительную базу", () => {
    expect(
      planCandidate({ version: "1.4.0", tags: [] }).previousTag,
    ).toBeNull();
    expect(() => planCandidate({ version: "1.5.0-rc.1", tags: [] })).toThrow();
  });
});

it.each([
  ["docs/pult.md", false],
  ["CHANGELOG.md", false],
  ["plugins/sample/README.md", false],
  [".github/workflows/ci.yml", false],
  ["apps/server/test/system/version.test.ts", false],
  ["apps/app/src/components/Card.test.tsx", false],
  ["apps/app/src/components/Card.stories.tsx", false],
  ["apps/app/src/components/Card.tsx", true],
  ["plugins/sample/skills/sample/SKILL.md", true],
  ["packages/templates/src/templates/guide.md", true],
  ["scripts/update-pult.mjs", true],
  ["pnpm-lock.yaml", true],
])("для %s решает, меняет ли файл приложение: %s", (path, shipped) => {
  expect(isShippedPath(path)).toBe(shipped);
});

describe("описание RC", () => {
  const changelog =
    "# Changelog\n\n## Unreleased\n\n### Карточки\n\n- **Новая карточка.** Текст.\n\n## 1.4.0\n\n- Старое.\n";

  it("берёт только невыпущенные изменения", () => {
    const notes = candidateNotes({
      version: "1.5.0-rc.2",
      sha: "0123456789abcdef",
      repository: "example/app",
      changelog,
    });
    expect(notes).toContain("войдёт в Pult 1.5.0.");
    expect(notes).toContain("https://github.com/example/app/commit/0123456789");
    expect(notes).toContain("#### Карточки\n\n- **Новая карточка.** Текст.");
    expect(notes).not.toContain("Старое");
  });

  it("после релиза видит пустой раздел", () => {
    expect(unreleasedNotes("## Unreleased\n\n## 1.5.0\n\n- Готово.\n")).toBe(
      "",
    );
    expect(() => unreleasedNotes("## 1.5.0\n")).toThrow();
  });
});

describe("новые падения тестов", () => {
  const known = ["@sample/app src/a.test.ts > форма > старое падение"];
  const log = (...names) =>
    [
      ...names.map(
        (name) =>
          `@sample/app:test: \u001b[31m FAIL \u001b[39m  @sample/app:isolated  src/a.test.ts > форма > ${name}`,
      ),
      "",
      " Tasks:    1 successful, 2 total",
      ...(names.length > 0 ? ["Failed:    @sample/app#test"] : []),
    ].join("\n");

  it("пропускает известные падения и называет новые", () => {
    expect(unexpectedFailures([log("старое падение")], known)).toEqual([]);
    expect(unexpectedFailures([log("старое падение", "новое")], known)).toEqual(
      ["@sample/app src/a.test.ts > форма > новое"],
    );
  });

  it("не считает падением тест, который прошёл при повторе", () => {
    expect(
      unexpectedFailures(
        [log("старое падение", "новое"), log("старое падение")],
        known,
      ),
    ).toEqual([]);
    expect(
      unexpectedFailures([log("новое"), log("новое")], known),
    ).toHaveLength(1);
  });

  it("останавливает выпуск, если прогон оборвался или задача упала без имени теста", () => {
    expect(unexpectedFailures(["@sample/app:test: ok"], known)).toEqual([
      "Turbo did not finish",
    ]);
    expect(
      unexpectedFailures(
        [
          " Tasks:    1 successful, 2 total\nFailed:    @sample/app#test, @sample/db#build",
        ],
        known,
      ),
    ).toEqual([
      "@sample/app failed without a named test",
      "@sample/db#build failed without a named test",
    ]);
  });
});

describe("аннотация на GitHub", () => {
  it("сохраняет переносы строк и проценты в одной команде", () => {
    expect(annotation("error", "Новые:\nсжатие 50%")).toBe(
      "::error title=Release candidate tests::Новые:%0Aсжатие 50%25",
    );
  });
});
