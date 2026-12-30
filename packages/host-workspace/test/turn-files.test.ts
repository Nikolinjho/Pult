import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { initRepo, makeTempDir } from "@pult/test-helpers";
import { runGit } from "pult-environment-provider-host/workspace-git";
import {
  captureTurnFiles,
  listChangedTurnFiles,
  pruneTurnFiles,
  restoreTurnFiles,
  type TurnFilesStep,
} from "../src/turn-files.js";

let refCounter = 0;

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await runGit(args, { cwd })).stdout;
}

async function capture(cwd: string): Promise<string> {
  refCounter += 1;
  const snapshot = await captureTurnFiles({
    cwd,
    refName: `thread/${refCounter}`,
  });
  if (snapshot === null) throw new Error("Expected a snapshot");
  return snapshot.commit;
}

async function runTurn(
  cwd: string,
  work: () => Promise<void>,
): Promise<TurnFilesStep> {
  const before = await capture(cwd);
  await work();
  return { before, after: await capture(cwd) };
}

async function restore(
  cwd: string,
  steps: TurnFilesStep[],
  options: Partial<Parameters<typeof restoreTurnFiles>[0]> = {},
) {
  refCounter += 1;
  return restoreTurnFiles({
    cwd,
    refPrefix: `thread/restore-${refCounter}`,
    steps,
    overlapping: [],
    apply: true,
    ...options,
  });
}

async function write(
  cwd: string,
  name: string,
  content: string | Buffer,
): Promise<void> {
  const target = path.join(cwd, name);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

const read = (cwd: string, name: string) =>
  fs.readFile(path.join(cwd, name), "utf8");

const exists = (cwd: string, name: string) =>
  fs.lstat(path.join(cwd, name)).then(
    () => true,
    () => false,
  );

async function repositoryState(cwd: string) {
  return {
    head: await git(cwd, "rev-parse", "HEAD"),
    index: await git(cwd, "ls-files", "-s"),
    stash: await git(cwd, "stash", "list"),
    branches: await git(cwd, "for-each-ref", "refs/heads", "refs/tags"),
  };
}

async function createRepo(): Promise<string> {
  return fs.realpath(await initRepo(await makeTempDir("pult-turn-files-")));
}

describe("снимок и возврат файлов хода", () => {
  it("возвращает точные файлы и не трогает ветку, index и stash", async () => {
    const repo = await createRepo();
    await write(repo, "removed.txt", "keep\n");
    await write(repo, "run.sh", "#!/bin/sh\n");
    await fs.chmod(path.join(repo, "run.sh"), 0o755);
    await fs.symlink("README.md", path.join(repo, "link"));
    await write(repo, ".gitignore", "ignored\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "files");
    await write(repo, "README.md", "stashed\n");
    await git(repo, "stash", "push", "-q");
    await write(repo, "staged.txt", "staged\n");
    await git(repo, "add", "staged.txt");
    await write(repo, "README.md", "local edit\n");
    const state = await repositoryState(repo);

    const names = [
      "с пробелом и кириллицей.txt",
      "new\nline.txt",
      ":colon.txt",
    ];
    const turn = await runTurn(repo, async () => {
      await write(repo, "README.md", "agent\n");
      await fs.rm(path.join(repo, "removed.txt"));
      await fs.chmod(path.join(repo, "run.sh"), 0o644);
      await fs.rm(path.join(repo, "link"));
      await fs.symlink("run.sh", path.join(repo, "link"));
      await write(repo, "deep/folder/new.bin", Buffer.from([0, 255, 13, 10]));
      await write(repo, "ignored", "secret\n");
      for (const name of names) await write(repo, name, "x\n");
    });
    expect(await listChangedTurnFiles({ cwd: repo, ...turn })).toEqual(
      [
        "README.md",
        "deep/folder/new.bin",
        "link",
        "removed.txt",
        "run.sh",
        ...names,
      ].sort(),
    );

    const result = await restore(repo, [turn]);

    expect(result.skipped).toEqual([]);
    expect(result.restored).toHaveLength(8);
    expect(await read(repo, "README.md")).toBe("local edit\n");
    expect(await read(repo, "removed.txt")).toBe("keep\n");
    expect((await fs.stat(path.join(repo, "run.sh"))).mode & 0o111).toBe(0o111);
    expect(await fs.readlink(path.join(repo, "link"))).toBe("README.md");
    expect(await exists(repo, "deep")).toBe(false);
    expect(await read(repo, "ignored")).toBe("secret\n");
    for (const name of names) expect(await exists(repo, name)).toBe(false);
    expect(await repositoryState(repo)).toEqual(state);

    const undone = await restore(repo, [
      { before: result.before!, after: result.after! },
    ]);
    expect(undone.skipped).toEqual([]);
    expect(await read(repo, "README.md")).toBe("agent\n");
    expect(await fs.readFile(path.join(repo, "deep/folder/new.bin"))).toEqual(
      Buffer.from([0, 255, 13, 10]),
    );
    expect(await fs.readlink(path.join(repo, "link"))).toBe("run.sh");
    expect(await repositoryState(repo)).toEqual(state);
  });

  it("предпросмотр ничего не меняет и не создаёт ссылок", async () => {
    const repo = await createRepo();
    const turn = await runTurn(repo, () => write(repo, "README.md", "agent\n"));
    const refs = await git(repo, "for-each-ref");
    const result = await restore(repo, [turn], { apply: false });
    expect(result).toEqual({
      restored: ["README.md"],
      skipped: [],
      before: null,
      after: null,
    });
    expect(await read(repo, "README.md")).toBe("agent\n");
    expect(await git(repo, "for-each-ref")).toBe(refs);
  });

  it("пропускает файл, который меняли между ходами или после хода", async () => {
    const repo = await createRepo();
    const first = await runTurn(repo, async () => {
      await write(repo, "between.txt", "1\n");
      await write(repo, "after.txt", "1\n");
      await write(repo, "mine.txt", "1\n");
    });
    await write(repo, "between.txt", "person\n");
    const second = await runTurn(repo, async () => {
      await write(repo, "between.txt", "2\n");
      await write(repo, "mine.txt", "2\n");
    });
    await write(repo, "after.txt", "person\n");

    const result = await restore(repo, [first, second]);

    expect(result.restored).toEqual(["mine.txt"]);
    expect(result.skipped).toEqual([
      { path: "after.txt", reason: "contested" },
      { path: "between.txt", reason: "contested" },
    ]);
    expect(await read(repo, "after.txt")).toBe("person\n");
    expect(await read(repo, "between.txt")).toBe("2\n");
    expect(await exists(repo, "mine.txt")).toBe(false);
  });

  it("возвращает более ранний ход после возврата и отмены позднего", async () => {
    const repo = await createRepo();
    const first = await runTurn(repo, () => write(repo, "a.txt", "1\n"));
    const second = await runTurn(repo, () => write(repo, "a.txt", "2\n"));
    const back = await restore(repo, [second]);
    expect(await read(repo, "a.txt")).toBe("1\n");
    const restoreStep = { before: back.before!, after: back.after! };
    const undo = await restore(repo, [restoreStep]);
    expect(await read(repo, "a.txt")).toBe("2\n");
    const undoStep = { before: undo.before!, after: undo.after! };

    const result = await restore(repo, [first, second, restoreStep, undoStep]);

    expect(result.restored).toEqual(["a.txt"]);
    expect(result.skipped).toEqual([]);
    expect(await exists(repo, "a.txt")).toBe(false);
  });

  it("не трогает файлы, которые менялись и в пересекающемся ходе", async () => {
    const repo = await createRepo();
    const before = await capture(repo);
    await write(repo, "early.txt", "ours\n");
    const otherBefore = await capture(repo);
    await write(repo, "shared.txt", "someone\n");
    const other = { before: otherBefore, after: await capture(repo) };
    const turn = { before, after: other.after };

    const result = await restore(repo, [turn], { overlapping: [other] });

    expect(result.restored).toEqual(["early.txt"]);
    expect(result.skipped).toEqual([
      { path: "shared.txt", reason: "contested" },
    ]);
    expect(await read(repo, "shared.txt")).toBe("someone\n");
  });

  it("пропускает файлы, байты которых меняет Git", async () => {
    const repo = await createRepo();
    await write(repo, ".gitattributes", "*.txt text\n*.dat filter=pack\n");
    await write(repo, "crlf.txt", "a\r\nb\r\n");
    await write(repo, "lf.txt", "a\nb\n");
    await write(repo, "file.dat", "raw\n");
    await write(repo, "raw.bin", "a\r\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "attributes");
    const turn = await runTurn(repo, async () => {
      await write(repo, "crlf.txt", "agent\r\n");
      await write(repo, "lf.txt", "agent\n");
      await write(repo, "file.dat", "agent\n");
      await write(repo, "raw.bin", "agent\r\n");
    });
    const result = await restore(repo, [turn]);
    expect(result.restored).toEqual(["lf.txt", "raw.bin"]);
    expect(result.skipped).toEqual([
      { path: "crlf.txt", reason: "conversion" },
      { path: "file.dat", reason: "conversion" },
    ]);
    expect(await read(repo, "raw.bin")).toBe("a\r\n");
    expect(await read(repo, "crlf.txt")).toBe("agent\r\n");
  });

  it("помнит CRLF файла, который изменили до хода, а агент переписал с LF", async () => {
    const repo = await createRepo();
    await write(repo, ".gitattributes", "*.txt text\n");
    await write(repo, "note.txt", "a\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "attributes");
    await write(repo, "note.txt", "person\r\n");
    const turn = await runTurn(repo, () => write(repo, "note.txt", "agent\n"));
    const result = await restore(repo, [turn]);
    expect(result.skipped).toEqual([
      { path: "note.txt", reason: "conversion" },
    ]);
    expect(await read(repo, "note.txt")).toBe("agent\n");
  });

  it("помнит CRLF файла, который до хода не отличался от коммита", async () => {
    const repo = await createRepo();
    await write(repo, ".gitattributes", "*.txt text\n");
    await write(repo, "sub/note.txt", "a\r\nb\r\n");
    await write(repo, "sub/plain.txt", "a\nb\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "attributes");
    const cwd = path.join(repo, "sub");
    const turn = await runTurn(cwd, async () => {
      await write(cwd, "note.txt", "agent\n");
      await write(cwd, "plain.txt", "agent\n");
      await git(repo, "commit", "-qam", "agent");
    });
    const result = await restore(cwd, [turn]);
    expect(result.restored).toEqual(["plain.txt"]);
    expect(result.skipped).toEqual([
      { path: "note.txt", reason: "conversion" },
    ]);
    expect(await read(cwd, "note.txt")).toBe("agent\n");
  });

  it("не снимает новые файлы больше 10 МБ и сообщает о них", async () => {
    const repo = await createRepo();
    const turn = await runTurn(repo, async () => {
      await write(repo, "large.bin", Buffer.alloc(10 * 1024 * 1024 + 1));
      await write(repo, "limit.bin", Buffer.alloc(10 * 1024 * 1024));
    });
    expect(await listChangedTurnFiles({ cwd: repo, ...turn })).toEqual([
      "large.bin",
      "limit.bin",
    ]);
    const result = await restore(repo, [turn]);
    expect(result.restored).toEqual(["limit.bin"]);
    expect(result.skipped).toEqual([
      { path: "large.bin", reason: "too_large" },
    ]);
    expect(await exists(repo, "large.bin")).toBe(true);
  });

  it("работает только в папке окружения и не создаёт файлы sparse checkout", async () => {
    const repo = await createRepo();
    await write(repo, "app/a.txt", "a\n");
    await write(repo, "docs/d.txt", "d\n");
    await write(repo, "other/o.txt", "o\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "folders");
    await git(repo, "sparse-checkout", "set", "app", "docs");
    const app = path.join(repo, "app");
    const turn = await runTurn(app, async () => {
      await write(repo, "app/a.txt", "agent\n");
      await write(repo, "docs/d.txt", "agent\n");
    });
    const result = await restore(app, [turn]);
    expect(result.restored).toEqual(["a.txt"]);
    expect(await read(repo, "app/a.txt")).toBe("a\n");
    expect(await read(repo, "docs/d.txt")).toBe("agent\n");
    expect(await exists(repo, "other")).toBe(false);
  });

  it("не выходит из папки через symlink и не удаляет посторонние файлы", async () => {
    const repo = await createRepo();
    const outside = await fs.realpath(
      await makeTempDir("pult-turn-files-outside-"),
    );
    await write(outside, "x.txt", "outside\n");
    await write(repo, ".gitignore", "cache\n");
    await write(repo, "dir/x.txt", "x\n");
    await write(repo, "swap", "file\n");
    await write(repo, "folder", "file\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "files");
    const turn = await runTurn(repo, async () => {
      await fs.rm(path.join(repo, "dir"), { recursive: true });
      await fs.rm(path.join(repo, "swap"));
      await write(repo, "swap/inner.txt", "agent\n");
      await fs.rm(path.join(repo, "folder"));
      await write(repo, "folder/inner.txt", "agent\n");
      await write(repo, "folder/cache", "keep\n");
    });
    await fs.symlink(outside, path.join(repo, "dir"));

    const result = await restore(repo, [turn]);

    expect(result.restored).toEqual([
      "folder/inner.txt",
      "swap",
      "swap/inner.txt",
    ]);
    expect(result.skipped).toEqual([
      { path: "dir/x.txt", reason: "blocked" },
      { path: "folder", reason: "blocked" },
    ]);
    expect(await read(outside, "x.txt")).toBe("outside\n");
    expect(await read(repo, "folder/cache")).toBe("keep\n");
    expect(await read(repo, "swap")).toBe("file\n");
  });

  it("возвращает папку, которую агент заменил на symlink", async () => {
    const repo = await createRepo();
    await write(repo, "dir/x.txt", "x\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "files");
    const turn = await runTurn(repo, async () => {
      await fs.rm(path.join(repo, "dir"), { recursive: true });
      await fs.symlink("README.md", path.join(repo, "dir"));
    });
    const result = await restore(repo, [turn]);
    expect(result.skipped).toEqual([]);
    expect(await read(repo, "dir/x.txt")).toBe("x\n");
  });

  it("при остановке откатывает только записанное и сохраняет чужую правку", async () => {
    const repo = await createRepo();
    for (const name of ["a.txt", "b.txt", "c.txt"]) {
      await write(repo, name, "old\n");
    }
    const turn = await runTurn(repo, async () => {
      for (const name of ["a.txt", "b.txt", "c.txt"]) {
        await write(repo, name, "agent\n");
      }
    });
    const abort = new AbortController();
    await expect(
      restore(repo, [turn], {
        signal: abort.signal,
        async onWritten(filePath) {
          if (filePath !== "b.txt") return;
          await write(repo, "a.txt", "person\n");
          abort.abort();
        },
      }),
    ).rejects.toThrow();
    expect(await read(repo, "a.txt")).toBe("person\n");
    expect(await read(repo, "b.txt")).toBe("agent\n");
    expect(await read(repo, "c.txt")).toBe("agent\n");
  });

  it("не перезаписывает файл, который сохранили во время возврата", async () => {
    const repo = await createRepo();
    const turn = await runTurn(repo, async () => {
      await write(repo, "README.md", "agent\n");
      await write(repo, "a.txt", "agent\n");
    });
    const result = await restore(repo, [turn], {
      async onWritten(filePath) {
        if (filePath === "a.txt") await write(repo, "README.md", "person\n");
      },
    });
    expect(result.restored).toEqual(["a.txt"]);
    expect(result.skipped).toEqual([
      { path: "README.md", reason: "contested" },
    ]);
    expect(await read(repo, "README.md")).toBe("person\n");
  });

  it("снимает папку с конфликтом слияния и с вложенным репозиторием", async () => {
    const repo = await createRepo();
    await git(repo, "checkout", "-qb", "side");
    await write(repo, "README.md", "side\n");
    await git(repo, "commit", "-qam", "side");
    await git(repo, "checkout", "-q", "main");
    await write(repo, "README.md", "main\n");
    await git(repo, "commit", "-qam", "main");
    await runGit(["merge", "side"], { cwd: repo, allowFailure: true });
    await fs.mkdir(path.join(repo, "nested"));
    await initRepo(path.join(repo, "nested"));
    const conflicted = await read(repo, "README.md");
    const index = await git(repo, "ls-files", "-s");
    const turn = await runTurn(repo, async () => {
      await write(repo, "README.md", "resolved\n");
      await write(repo, "nested/README.md", "agent\n");
    });
    const result = await restore(repo, [turn]);
    expect(result.restored).toEqual(["README.md"]);
    expect(await read(repo, "README.md")).toBe(conflicted);
    expect(await read(repo, "nested/README.md")).toBe("agent\n");
    expect(await git(repo, "ls-files", "-s")).toBe(index);
  });

  it("сообщает о папке без Git, пропавшем снимке и занятой папке", async () => {
    const folder = await makeTempDir("pult-turn-files-plain-");
    expect(await captureTurnFiles({ cwd: folder, refName: "t/1" })).toBeNull();
    await expect(
      restore(folder, [{ before: "a", after: "b" }]),
    ).rejects.toMatchObject({ code: "not_git_repository" });

    const repo = await createRepo();
    await expect(
      restore(repo, [{ before: "0".repeat(40), after: "1".repeat(40) }]),
    ).rejects.toMatchObject({ code: "snapshot_unavailable" });

    const turn = await runTurn(repo, () => write(repo, "a.txt", "agent\n"));
    await expect(
      restore(repo, [turn], {
        assertIdle() {
          throw new Error("busy");
        },
      }),
    ).rejects.toThrow("busy");
    expect(await read(repo, "a.txt")).toBe("agent\n");
  });

  it("удаляет только свои просроченные ссылки", async () => {
    const repo = await createRepo();
    await capture(repo);
    await git(repo, "update-ref", "refs/pult/other", "HEAD");
    const day = 24 * 60 * 60 * 1000;
    expect(
      await pruneTurnFiles({ cwd: repo, olderThanMs: day, now: Date.now() }),
    ).toBe(0);
    expect(
      await pruneTurnFiles({
        cwd: repo,
        olderThanMs: day,
        now: Date.now() + 2 * day,
      }),
    ).toBe(1);
    expect(
      (
        await git(repo, "for-each-ref", "--format=%(refname)", "refs/pult")
      ).trim(),
    ).toBe("refs/pult/other");
  });
});
