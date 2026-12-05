import fs from "node:fs/promises";
import path from "node:path";
import { initRepo, makeTempDir } from "@pult/test-helpers";
import { describe, expect, it } from "vitest";
import { refreshDefaultBranch } from "../src/default-branch-refresh.js";
import { runGit } from "../src/workspace-git.js";

async function git(cwd: string, args: string[]): Promise<string> {
  return (await runGit(args, { cwd })).stdout.trim();
}

async function commitFile(cwd: string, name: string, body = name) {
  await fs.writeFile(path.join(cwd, name), `${body}\n`);
  await git(cwd, ["add", name]);
  await git(cwd, ["commit", "-q", "-m", `add ${name}`]);
}

async function setupClone() {
  const upstream = await initRepo(await makeTempDir("pult-refresh-up-"));
  const parent = await makeTempDir("pult-refresh-clone-");
  const checkout = path.join(parent, "checkout");
  await git(parent, ["clone", "-q", upstream, checkout]);
  await git(checkout, ["config", "user.name", "Pult Tests"]);
  await git(checkout, ["config", "user.email", "pult@example.com"]);
  return { upstream, checkout };
}

describe("refreshDefaultBranch", () => {
  it("перематывает main, когда он выбран и чистый", async () => {
    const { upstream, checkout } = await setupClone();
    await commitFile(upstream, "a.txt");
    await commitFile(upstream, "b.txt");

    await expect(refreshDefaultBranch(checkout)).resolves.toEqual({
      defaultBranch: "main",
      outcome: "updated",
      newCommits: 2,
      message: null,
    });
    expect(await git(checkout, ["rev-parse", "main"])).toBe(
      await git(upstream, ["rev-parse", "main"]),
    );
    await expect(fs.readFile(path.join(checkout, "b.txt"), "utf8")).resolves
      .toBe("b.txt\n");
  });

  it("сообщает, что всё актуально, без изменений", async () => {
    const { checkout } = await setupClone();
    const before = await git(checkout, ["rev-parse", "main"]);
    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "up_to_date",
      newCommits: 0,
    });
    expect(await git(checkout, ["rev-parse", "main"])).toBe(before);
  });

  it("не трогает main с незакоммиченными изменениями", async () => {
    const { upstream, checkout } = await setupClone();
    await commitFile(upstream, "a.txt");
    await fs.writeFile(path.join(checkout, "README.md"), "local edit\n");
    const before = await git(checkout, ["rev-parse", "main"]);

    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "skipped_dirty",
    });
    expect(await git(checkout, ["rev-parse", "main"])).toBe(before);
    await expect(
      fs.readFile(path.join(checkout, "README.md"), "utf8"),
    ).resolves.toBe("local edit\n");
  });

  it("не трогает main с локальными коммитами", async () => {
    const { checkout } = await setupClone();
    await commitFile(checkout, "local.txt");
    const before = await git(checkout, ["rev-parse", "main"]);
    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "skipped_ahead",
    });
    expect(await git(checkout, ["rev-parse", "main"])).toBe(before);
  });

  it("не трогает разошедшийся main", async () => {
    const { upstream, checkout } = await setupClone();
    await commitFile(upstream, "remote.txt");
    await commitFile(checkout, "local.txt");
    const before = await git(checkout, ["rev-parse", "main"]);
    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "skipped_diverged",
      newCommits: 0,
    });
    expect(await git(checkout, ["rev-parse", "main"])).toBe(before);
  });

  it("двигает ссылку main без касания файлов, когда выбрана другая ветка", async () => {
    const { upstream, checkout } = await setupClone();
    await git(checkout, ["switch", "-q", "-c", "feat/topic"]);
    await fs.writeFile(path.join(checkout, "README.md"), "work in progress\n");
    await commitFile(upstream, "a.txt");

    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "updated",
      newCommits: 1,
    });
    expect(await git(checkout, ["rev-parse", "main"])).toBe(
      await git(upstream, ["rev-parse", "main"]),
    );
    expect(await git(checkout, ["branch", "--show-current"])).toBe(
      "feat/topic",
    );
    await expect(
      fs.readFile(path.join(checkout, "README.md"), "utf8"),
    ).resolves.toBe("work in progress\n");
    await expect(fs.stat(path.join(checkout, "a.txt"))).rejects.toThrow();
  });

  it("обновляет main в worktree, где он выбран, если тот чистый", async () => {
    const { upstream, checkout } = await setupClone();
    await git(checkout, ["switch", "-q", "-c", "feat/topic"]);
    const worktree = path.join(path.dirname(checkout), "main-wt");
    await git(checkout, ["worktree", "add", "-q", worktree, "main"]);
    await commitFile(upstream, "a.txt");

    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "updated",
    });
    await expect(fs.readFile(path.join(worktree, "a.txt"), "utf8")).resolves
      .toBe("a.txt\n");
  });

  it("пропускает main в грязном worktree", async () => {
    const { upstream, checkout } = await setupClone();
    await git(checkout, ["switch", "-q", "-c", "feat/topic"]);
    const worktree = path.join(path.dirname(checkout), "main-wt");
    await git(checkout, ["worktree", "add", "-q", worktree, "main"]);
    await fs.writeFile(path.join(worktree, "README.md"), "dirty\n");
    await commitFile(upstream, "a.txt");

    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "skipped_dirty",
    });
  });

  it("пропускает main во время незавершённого слияния", async () => {
    const { upstream, checkout } = await setupClone();
    await git(checkout, ["switch", "-q", "-c", "side"]);
    await commitFile(checkout, "README.md", "side");
    await git(checkout, ["switch", "-q", "main"]);
    await commitFile(upstream, "a.txt");
    await runGit(["merge", "--no-ff", "--no-commit", "side"], {
      cwd: checkout,
      allowFailure: true,
    });

    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "skipped_dirty",
    });
  });

  it("сообщает об отсутствии remote", async () => {
    const repo = await initRepo(await makeTempDir("pult-refresh-local-"));
    await expect(refreshDefaultBranch(repo)).resolves.toMatchObject({
      outcome: "no_remote_branch",
      defaultBranch: null,
    });
  });

  it("сообщает об отсутствии локальной основной ветки", async () => {
    const { checkout } = await setupClone();
    await git(checkout, ["switch", "-q", "-c", "feat/topic"]);
    await git(checkout, ["branch", "-q", "-D", "main"]);
    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "no_local_branch",
      defaultBranch: "main",
    });
  });

  it("сообщает об ошибке fetch и ничего не меняет", async () => {
    const { upstream, checkout } = await setupClone();
    await fs.rm(upstream, { recursive: true, force: true });
    const before = await git(checkout, ["rev-parse", "main"]);
    await expect(refreshDefaultBranch(checkout)).resolves.toMatchObject({
      outcome: "failed",
    });
    expect(await git(checkout, ["rev-parse", "main"])).toBe(before);
  });
});
