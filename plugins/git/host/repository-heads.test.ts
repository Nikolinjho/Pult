import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseRemoteUrls, resolveRepositoryHeads } from "./repository-heads.js";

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

async function repository(name: string): Promise<string> {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "pult-git-repository-heads-")),
  );
  roots.push(root);
  const path = join(root, name);
  git(root, ["init", "-q", "-b", "main", path]);
  await writeFile(join(path, "readme.md"), "notes\n");
  git(path, ["add", "."]);
  git(path, ["commit", "-q", "-m", "init"]);
  return path;
}

describe("ветка и удалённые адреса репозиториев", () => {
  it("возвращает текущую ветку и адреса, origin первым", async () => {
    const path = await repository("ledger");
    git(path, ["checkout", "-q", "-b", "feat/totals"]);
    git(path, ["remote", "add", "backup", "git@git.example.test:team/ledger-backup.git"]);
    git(path, ["remote", "add", "origin", "https://git.example.test/team/ledger.git"]);
    const [head] = await resolveRepositoryHeads([path]);
    expect(head).toEqual({
      path,
      branch: "feat/totals",
      remoteUrls: [
        "https://git.example.test/team/ledger.git",
        "git@git.example.test:team/ledger-backup.git",
      ],
    });
  });

  it("на отсоединённом HEAD ветки нет, без удалённых адресов список пуст", async () => {
    const path = await repository("ledger");
    git(path, ["checkout", "-q", "--detach"]);
    const [head] = await resolveRepositoryHeads([path]);
    expect(head).toEqual({ path, branch: null, remoteUrls: [] });
  });

  it("для пути вне репозитория отдаёт пустой результат, а не ошибку", async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), "pult-git-repository-heads-")),
    );
    roots.push(root);
    const [head] = await resolveRepositoryHeads([join(root, "missing")]);
    expect(head).toEqual({
      path: join(root, "missing"),
      branch: null,
      remoteUrls: [],
    });
  });

  it("разбирает вывод git config и убирает повторы", () => {
    expect(
      parseRemoteUrls(
        [
          "remote.mirror.url https://git.example.test/team/app.git",
          "remote.origin.url https://git.example.test/team/app.git",
          "remote.fork.url git@git.example.test:me/app.git",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      "https://git.example.test/team/app.git",
      "git@git.example.test:me/app.git",
    ]);
  });
});
