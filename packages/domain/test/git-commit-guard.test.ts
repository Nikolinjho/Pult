import { describe, expect, it } from "vitest";
import {
  classifyGitInvocation,
  gitGuardTargetsDefaultBranch,
  guardBranchNameParts,
  resolvePushTargetBranches,
  suggestGuardBranchName,
} from "../src/git-commit-guard.js";
import {
  DEFAULT_PROJECT_GIT_SETTINGS,
  parseProjectGitSettingValue,
  projectGitSettingsSchema,
} from "../src/project-git-settings.js";

interface BranchFacts {
  currentBranch: string | null;
  upstreamBranch: string | null;
}

const onMain: BranchFacts = { currentBranch: "main", upstreamBranch: "main" };
const onFeature: BranchFacts = {
  currentBranch: "feat/cart",
  upstreamBranch: null,
};

function guarded(argv: string[], facts: BranchFacts = onMain): boolean {
  const invocation = classifyGitInvocation(argv);
  if (invocation === null) return false;
  return gitGuardTargetsDefaultBranch(invocation, {
    ...facts,
    defaultBranch: "main",
  });
}

describe("classifyGitInvocation", () => {
  it.each([
    [["commit", "-m", "fix: round totals"]],
    [["-C", "/work/app", "commit", "-am", "wip"]],
    [["-c", "user.name=Robin", "--no-pager", "commit"]],
    [["merge", "feat/cart"]],
    [["push"]],
    [["push", "origin", "main"]],
    [["push", "-u", "origin", "HEAD:main"]],
    [["push", "--force", "origin", "+feat/cart:refs/heads/main"]],
    [["push", "--all", "origin"]],
  ])("ловит %j на основной ветке", (argv) => {
    expect(guarded(argv)).toBe(true);
  });

  it.each([
    [["commit", "--help"]],
    [["commit", "-h"]],
    [["help", "commit"]],
    [["--help"]],
    [["commit", "--dry-run"]],
    [["merge", "--abort"]],
    [["merge", "--continue"]],
    [["push", "--dry-run", "origin", "main"]],
    [["push", "origin", "--delete", "main"]],
    [["push", "--tags"]],
    [["status"]],
    [["log", "--grep", "commit"]],
    [["switch", "-c", "push"]],
  ])("не трогает %j", (argv) => {
    expect(guarded(argv)).toBe(false);
  });

  it("не ловит коммит и мерж на рабочей ветке", () => {
    expect(guarded(["commit", "-m", "feat: cart"], onFeature)).toBe(false);
    expect(guarded(["merge", "main"], onFeature)).toBe(false);
  });

  it("не ловит push рабочей ветки, даже если стоишь на ней с явным remote", () => {
    expect(guarded(["push", "-u", "origin", "feat/cart"], onFeature)).toBe(
      false,
    );
    expect(guarded(["push", "origin", "HEAD"], onFeature)).toBe(false);
    expect(guarded(["push"], onFeature)).toBe(false);
  });

  it("ловит push рабочей ветки в main через refspec", () => {
    expect(guarded(["push", "origin", "feat/cart:main"], onFeature)).toBe(
      true,
    );
  });

  it("не ловит ничего, если основная ветка неизвестна", () => {
    const invocation = classifyGitInvocation(["commit", "-m", "x"]);
    expect(invocation).not.toBeNull();
    expect(
      gitGuardTargetsDefaultBranch(invocation!, {
        ...onMain,
        defaultBranch: null,
      }),
    ).toBe(false);
  });

  it("достаёт сообщение коммита во всех формах", () => {
    expect(classifyGitInvocation(["commit", "-m", "a"])?.commitMessage).toBe(
      "a",
    );
    expect(classifyGitInvocation(["commit", "-mb"])?.commitMessage).toBe("b");
    expect(
      classifyGitInvocation(["commit", "--message=c"])?.commitMessage,
    ).toBe("c");
    expect(classifyGitInvocation(["commit"])?.commitMessage).toBeNull();
  });

  it("собирает рабочие каталоги из -C", () => {
    expect(
      classifyGitInvocation(["-C", "a", "-C", "b", "commit"])
        ?.workingDirectories,
    ).toEqual(["a", "b"]);
  });

  it("пропускает значения опций push", () => {
    const invocation = classifyGitInvocation([
      "push",
      "-o",
      "ci.skip",
      "origin",
      "main",
    ]);
    expect(invocation?.push).toEqual({
      remote: "origin",
      refspecs: ["main"],
      allBranches: false,
    });
  });
});

describe("resolvePushTargetBranches", () => {
  it("без refspec берёт upstream, иначе текущую ветку", () => {
    const push = { remote: null, refspecs: [], allBranches: false };
    expect(
      resolvePushTargetBranches(
        push,
        { currentBranch: "topic", upstreamBranch: "main" },
        "main",
      ),
    ).toEqual(["main"]);
    expect(
      resolvePushTargetBranches(
        push,
        { currentBranch: "topic", upstreamBranch: null },
        "main",
      ),
    ).toEqual(["topic"]);
  });

  it("пропускает удаление через пустой источник", () => {
    expect(
      resolvePushTargetBranches(
        { remote: "origin", refspecs: [":main"], allBranches: false },
        onFeature,
        "main",
      ),
    ).toEqual(["main"]);
    expect(
      resolvePushTargetBranches(
        { remote: "origin", refspecs: ["main:"], allBranches: false },
        onFeature,
        "main",
      ),
    ).toEqual([]);
  });
});

describe("имя ветки", () => {
  it("берёт тип и описание из Conventional Commits", () => {
    expect(guardBranchNameParts("fix(cart): Round totals once", null)).toEqual(
      { type: "fix", slug: "round-totals-once" },
    );
  });

  it("падает на chore и заголовок треда без префикса", () => {
    expect(guardBranchNameParts(null, "Обновить README и docs")).toEqual({
      type: "chore",
      slug: "readme-docs",
    });
    expect(guardBranchNameParts("", "")).toEqual({
      type: "chore",
      slug: "changes",
    });
  });

  it("применяет шаблон и обрезает длинные описания", () => {
    const name = suggestGuardBranchName({
      pattern: "agent/<type>-<slug>",
      subject:
        "feat: add a very long description that keeps going well beyond the limit",
      fallbackTitle: null,
    });
    expect(name.startsWith("agent/feat-add-a-very-long")).toBe(true);
    expect(name.length).toBeLessThanOrEqual("agent/feat-".length + 48);
  });
});

describe("настройки проекта", () => {
  it("значения по умолчанию проходят схему", () => {
    expect(projectGitSettingsSchema.parse(DEFAULT_PROJECT_GIT_SETTINGS)).toEqual(
      DEFAULT_PROJECT_GIT_SETTINGS,
    );
  });

  it("разбирает строковые значения из CLI", () => {
    expect(parseProjectGitSettingValue("keepDefaultBranchFresh", "off")).toEqual(
      { keepDefaultBranchFresh: false },
    );
    expect(parseProjectGitSettingValue("defaultBranchCommits", "branch")).toEqual(
      { defaultBranchCommits: "branch" },
    );
    expect(() =>
      parseProjectGitSettingValue("defaultBranchCommits", "never"),
    ).toThrow();
  });

  it("отклоняет шаблон без <slug> и с недопустимыми символами", () => {
    expect(() =>
      parseProjectGitSettingValue("branchNamePattern", "<type>/fixed"),
    ).toThrow();
    expect(() =>
      parseProjectGitSettingValue("branchNamePattern", "bad name/<slug>"),
    ).toThrow();
  });
});
