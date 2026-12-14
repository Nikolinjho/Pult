import { describe, expect, it } from "vitest";
import {
  commandDirectories,
  itemTouchedDirectories,
} from "./thread-touched-paths.js";

describe("commandDirectories", () => {
  it.each([
    ["git -C /work/ledger status", "/work/notes", ["/work/ledger"]],
    ["git -C ../ledger commit -m 'x y'", "/work/notes", ["/work/ledger"]],
    ["git -C /work/a -C sub log", null, ["/work/a", "/work/a/sub"]],
    ["cd /work/ledger && git status", "/work/notes", ["/work/ledger"]],
    ["cd sub; git -C .. diff", "/work/ledger", ["/work/ledger/sub", "/work/ledger"]],
    ["git --work-tree=/work/site --git-dir=/work/site/.git status", null, ["/work/site", "/work/site/.git"]],
    ["FOO=1 /usr/bin/git -C \"/work/with space\" push", null, ["/work/with space"]],
    ["/bin/zsh -lc 'cd /work/ledger && git add -A'", "/work/notes", ["/work/ledger"]],
    ["bash -c \"git -C /work/inner status\"", null, ["/work/inner"]],
  ])("находит каталоги в «%s»", (command, cwd, expected) => {
    expect(commandDirectories(command, cwd)).toEqual(expected);
  });

  it.each([
    ["cd ~/work && git status", "/work/notes"],
    ["cd $HOME/ledger", "/work/notes"],
    ["git -C ledger status", null],
    ["ls -la /work/ledger", "/work/notes"],
    ["echo 'git -C /work/ledger status'", null],
  ])("пропускает непредсказуемые и посторонние пути в «%s»", (command, cwd) => {
    expect(commandDirectories(command, cwd)).toEqual([]);
  });
});

describe("itemTouchedDirectories", () => {
  it("берёт рабочий каталог и цели git из команды", () => {
    expect(
      itemTouchedDirectories({
        type: "commandExecution",
        id: "run",
        command: "git -C /work/ledger status",
        cwd: "/work/notes",
        status: "completed",
        approvalStatus: null,
      }),
    ).toEqual(["/work/notes", "/work/ledger"]);
  });

  it("берёт папки изменённых, перемещённых и прочитанных файлов", () => {
    expect(
      itemTouchedDirectories({
        type: "fileChange",
        id: "edit",
        changes: [
          { path: "/work/ledger/src/a.ts", kind: "update" },
          { path: "/work/ledger/old.ts", kind: "update", movePath: "/work/site/new.ts" },
          { path: "relative/b.ts", kind: "add" },
        ],
        status: "completed",
        approvalStatus: null,
      }),
    ).toEqual(["/work/ledger/src", "/work/ledger", "/work/site"]);
    expect(
      itemTouchedDirectories({
        type: "fileRead",
        id: "read",
        path: "/work/site/readme.md",
        status: "completed",
      }),
    ).toEqual(["/work/site"]);
  });

  it("разбирает аргументы инструментов: файлы, каталоги и команды", () => {
    expect(
      itemTouchedDirectories({
        type: "toolCall",
        id: "tool",
        tool: "Edit",
        arguments: {
          file_path: "/work/ledger/src/a.ts",
          path: "/work/site",
          command: "git -C /work/inner status",
        },
        status: "completed",
      }),
    ).toEqual(["/work/ledger/src", "/work/site", "/work/inner"]);
  });

  it("не берёт пути из ответов агента", () => {
    expect(
      itemTouchedDirectories({
        type: "agentMessage",
        id: "reply",
        text: "/work/ledger/src/a.ts",
      }),
    ).toEqual([]);
  });
});
