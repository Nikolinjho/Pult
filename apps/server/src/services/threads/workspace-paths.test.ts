import { describe, expect, it } from "vitest";
import { isPultManagedWorkspacePath } from "./workspace-paths.js";

const dataDir = "/home/user/.pult";

describe("isPultManagedWorkspacePath", () => {
  it("recognises a worktree under a plugin's host data directory", () => {
    expect(
      isPultManagedWorkspacePath({
        dataDir,
        path: `${dataDir}/plugins/environment-git-worktree/host-data/worktrees/thr_abc-1/repo`,
      }),
    ).toBe(true);
  });

  it("recognises a personal workspace under a plugin's host data directory", () => {
    expect(
      isPultManagedWorkspacePath({
        dataDir,
        path: `${dataDir}/plugins/environment-personal-workspace/host-data/personal-workspaces/thr_abc`,
      }),
    ).toBe(true);
  });

  it("recognises the pre-plugin workspace roots", () => {
    expect(
      isPultManagedWorkspacePath({
        dataDir,
        path: `${dataDir}/worktrees/env_abc/repo`,
      }),
    ).toBe(true);
    expect(
      isPultManagedWorkspacePath({
        dataDir,
        path: `${dataDir}/personal-workspaces/env_abc`,
      }),
    ).toBe(true);
  });

  it("leaves plugin storage that is not process data alone", () => {
    expect(
      isPultManagedWorkspacePath({
        dataDir,
        path: `${dataDir}/plugins/some-plugin/source/index.ts`,
      }),
    ).toBe(false);
    expect(
      isPultManagedWorkspacePath({ dataDir, path: `${dataDir}/plugins` }),
    ).toBe(false);
  });

  it("leaves paths outside the data directory alone", () => {
    expect(
      isPultManagedWorkspacePath({ dataDir, path: "/home/user/code/repo" }),
    ).toBe(false);
    expect(
      isPultManagedWorkspacePath({
        dataDir,
        path: "/home/user/.pult-other/worktrees/env_abc",
      }),
    ).toBe(false);
  });

  it("recognises managed roots on a Windows host in any spelling", () => {
    const windowsDataDir = "C:\\Users\\me\\.pult";
    expect(
      isPultManagedWorkspacePath({
        dataDir: windowsDataDir,
        path: "c:/users/me/.pult/plugins/environment-git-worktree/host-data/worktrees/thr_abc-1/repo",
      }),
    ).toBe(true);
    expect(
      isPultManagedWorkspacePath({
        dataDir: windowsDataDir,
        path: "C:\\Users\\me\\.pult\\worktrees\\env_abc\\repo",
      }),
    ).toBe(true);
    expect(
      isPultManagedWorkspacePath({
        dataDir: windowsDataDir,
        path: "C:\\Users\\me\\.pult\\plugins\\some-plugin\\source\\index.ts",
      }),
    ).toBe(false);
    expect(
      isPultManagedWorkspacePath({
        dataDir: windowsDataDir,
        path: "C:\\Users\\me\\code\\repo",
      }),
    ).toBe(false);
  });

  it("does not treat a sibling prefix as a managed root", () => {
    expect(
      isPultManagedWorkspacePath({
        dataDir,
        path: `${dataDir}/worktrees-backup/env_abc`,
      }),
    ).toBe(false);
  });
});
