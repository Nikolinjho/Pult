import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyWorktreeIncludeFiles } from "./worktree-include.js";

const execFileAsync = promisify(execFile);

describe("copyWorktreeIncludeFiles", () => {
  let root: string;
  let sourcePath: string;
  let targetPath: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "worktree-include-"));
    sourcePath = path.join(root, "source checkout");
    targetPath = path.join(root, "target worktree");
    await fs.mkdir(sourcePath);
    await fs.mkdir(targetPath);
    await execFileAsync("git", ["init", "-q"], { cwd: sourcePath });
    await fs.writeFile(path.join(sourcePath, ".env"), "TOKEN=example\n");
    await fs.writeFile(path.join(sourcePath, "local.pem"), "certificate\n");
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function writeInclude(directory: string, contents: string) {
    await fs.writeFile(path.join(directory, ".worktreeinclude"), contents);
  }

  it("uses the worktree's list when the source checkout has none", async () => {
    await writeInclude(targetPath, "/.env\n");

    const result = await copyWorktreeIncludeFiles({ sourcePath, targetPath });

    expect(result).toEqual({ ran: true, copied: [".env"], skipped: [] });
    await expect(
      fs.readFile(path.join(targetPath, ".env"), "utf8"),
    ).resolves.toBe("TOKEN=example\n");
  });

  it("prefers the worktree's list over the source checkout's", async () => {
    await writeInclude(sourcePath, "local.pem\n");
    await writeInclude(targetPath, "/.env\n");

    const result = await copyWorktreeIncludeFiles({ sourcePath, targetPath });

    expect(result.copied).toEqual([".env"]);
  });

  it("copies nothing when the worktree's list has no patterns", async () => {
    await writeInclude(sourcePath, "/.env\n");
    await writeInclude(targetPath, "# nothing to copy\n");

    const result = await copyWorktreeIncludeFiles({ sourcePath, targetPath });

    expect(result).toEqual({ ran: false, copied: [], skipped: [] });
  });

  it("falls back to the source checkout's list", async () => {
    await writeInclude(sourcePath, "/.env\n");

    const result = await copyWorktreeIncludeFiles({ sourcePath, targetPath });

    expect(result).toEqual({ ran: true, copied: [".env"], skipped: [] });
  });

  it("does nothing when neither directory has a list", async () => {
    const result = await copyWorktreeIncludeFiles({ sourcePath, targetPath });

    expect(result).toEqual({ ran: false, copied: [], skipped: [] });
  });
});
