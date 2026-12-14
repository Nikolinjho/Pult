import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveRepositoryRoots } from "./repository-roots.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "Tester",
  GIT_AUTHOR_EMAIL: "tester@example.test",
  GIT_COMMITTER_NAME: "Tester",
  GIT_COMMITTER_EMAIL: "tester@example.test",
  GIT_CONFIG_GLOBAL: "/dev/null",
};

function git(cwd: string, args: string[]): void {
  execFileSync("git", args, { cwd, env: gitEnv, stdio: "ignore" });
}

async function fixture() {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "pult-git-repository-roots-")),
  );
  roots.push(root);
  const ledger = join(root, "ledger");
  await mkdir(join(ledger, "src"), { recursive: true });
  git(root, ["init", "-q", "-b", "main", ledger]);
  await writeFile(join(ledger, "src", "total.ts"), "export const total = 1;\n");
  git(ledger, ["add", "."]);
  git(ledger, ["commit", "-q", "-m", "init"]);
  const linked = join(root, "ledger-feature");
  git(ledger, ["worktree", "add", "-q", "-b", "feat/total", linked]);
  const plain = join(root, "notes");
  await mkdir(plain);
  return { root, ledger, linked, plain };
}

describe("resolveRepositoryRoots", () => {
  it("находит корень репозитория из подкаталога, файла и несуществующего файла", async () => {
    const { ledger, linked } = await fixture();
    const results = await resolveRepositoryRoots([
      join(ledger, "src"),
      join(ledger, "src", "total.ts"),
      join(ledger, "src", "removed", "gone.ts"),
    ]);
    const expected = {
      toplevel: ledger,
      commonDir: join(ledger, ".git"),
      isLinkedWorktree: false,
      worktreePaths: [ledger, linked],
    };
    expect(results.map((entry) => entry.root)).toEqual([
      expected,
      expected,
      expected,
    ]);
  });

  it("отмечает связанный worktree и отдаёт общий каталог git", async () => {
    const { ledger, linked } = await fixture();
    const [result] = await resolveRepositoryRoots([linked]);
    expect(result?.root).toEqual({
      toplevel: linked,
      commonDir: join(ledger, ".git"),
      isLinkedWorktree: true,
      worktreePaths: [ledger, linked],
    });
  });

  it("возвращает null для каталога вне репозитория и пути без существующих предков", async () => {
    const { plain } = await fixture();
    const results = await resolveRepositoryRoots([
      plain,
      join(plain, "draft.md"),
    ]);
    expect(results).toEqual([
      { path: plain, root: null },
      { path: join(plain, "draft.md"), root: null },
    ]);
  });
});
