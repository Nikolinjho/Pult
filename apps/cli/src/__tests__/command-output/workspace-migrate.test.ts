import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGACY_WORKSPACE_DIR } from "@pult/config/legacy-names";
import {
  collectLogLines,
  runCommand,
  setupCommandOutputTestEnvironment,
  type CommandRegistrar,
} from "../helpers/command-output-harness.js";
import { registerWorkspaceCommands } from "../../commands/workspace-migrate.js";

const execFileAsync = promisify(execFile);
const register: CommandRegistrar = (program) =>
  registerWorkspaceCommands(program);

describe("pult workspace migrate", () => {
  setupCommandOutputTestEnvironment();
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(
      roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
    );
  });

  async function makeRepository(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), "pult-workspace-migrate-"));
    roots.push(root);
    await mkdir(path.join(root, LEGACY_WORKSPACE_DIR, "skills", "review"), {
      recursive: true,
    });
    await writeFile(
      path.join(root, LEGACY_WORKSPACE_DIR, "AGENTS.md"),
      "Keep commits small.\n",
    );
    return root;
  }

  it("переносит легаси-каталог в .pult/", async () => {
    const root = await makeRepository();

    await runCommand(["workspace", "migrate", root], register);

    expect(existsSync(path.join(root, LEGACY_WORKSPACE_DIR))).toBe(false);
    expect(await readFile(path.join(root, ".pult", "AGENTS.md"), "utf8")).toBe(
      "Keep commits small.\n",
    );
    expect(existsSync(path.join(root, ".pult", "skills", "review"))).toBe(true);
  });

  it("по умолчанию переносит каталог в текущей папке и печатает JSON", async () => {
    const root = await makeRepository();
    vi.spyOn(process, "cwd").mockReturnValue(root);
    const log = vi.mocked(console.log);

    await runCommand(["workspace", "migrate", "--json"], register);

    expect(existsSync(path.join(root, ".pult", "AGENTS.md"))).toBe(true);
    expect(JSON.parse(collectLogLines(log).join("\n"))).toEqual({
      from: path.join(root, LEGACY_WORKSPACE_DIR),
      to: path.join(root, ".pult"),
      moved: true,
    });
  });

  it("отказывается, если .pult/ уже есть", async () => {
    const root = await makeRepository();
    await mkdir(path.join(root, ".pult"));

    await expect(
      runCommand(["workspace", "migrate", root], register),
    ).rejects.toThrow("process.exit:1");

    expect(existsSync(path.join(root, LEGACY_WORKSPACE_DIR, "AGENTS.md"))).toBe(
      true,
    );
    expect(vi.mocked(console.error).mock.calls.flat().join("\n")).toContain(
      "already exists",
    );
  });

  it("сообщает, что переносить нечего, если легаси-каталога нет", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "pult-workspace-empty-"));
    roots.push(root);

    await expect(
      runCommand(["workspace", "migrate", root], register),
    ).rejects.toThrow("process.exit:1");
    expect(existsSync(path.join(root, ".pult"))).toBe(false);
  });

  it("не трогает индекс git: перенос в git остаётся пользователю", async () => {
    const root = await makeRepository();
    await execFileAsync("git", ["init", "-q"], { cwd: root });
    await execFileAsync("git", ["add", "-A"], { cwd: root });
    const log = vi.mocked(console.log);

    await runCommand(["workspace", "migrate", root], register);

    const { stdout } = await execFileAsync(
      "git",
      ["diff", "--cached", "--name-status"],
      {
        cwd: root,
      },
    );
    expect(stdout).toContain(`A\t${LEGACY_WORKSPACE_DIR}/AGENTS.md`);
    expect(stdout).not.toContain(".pult/");
    expect(collectLogLines(log).join("\n")).toContain("git add -A");
  });
});
