import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveCliRuntimePath } from "../src/cli-runtime.js";

const posixIt = process.platform === "win32" ? it.skip : it;

describe("runtime для команды pult", () => {
  let contents: string;
  let execPath: string;
  let helperPath: string;

  beforeEach(() => {
    contents = join(
      mkdtempSync(join(tmpdir(), "pult-cli-runtime-")),
      "Sample.app",
      "Contents",
    );
    execPath = join(contents, "MacOS", "Sample");
    helperPath = join(
      contents,
      "Frameworks",
      "Sample Helper.app",
      "Contents",
      "MacOS",
      "Sample Helper",
    );
  });

  afterEach(() => {
    rmSync(dirname(dirname(contents)), { force: true, recursive: true });
  });

  function writeHelper(mode: number): void {
    mkdirSync(dirname(helperPath), { recursive: true });
    writeFileSync(helperPath, "");
    chmodSync(helperPath, mode);
  }

  posixIt("на macOS берёт Helper из того же приложения", () => {
    writeHelper(0o755);
    expect(
      resolveCliRuntimePath({ electron: true, execPath, platform: "darwin" }),
    ).toBe(helperPath);
  });

  posixIt("оставляет основной файл, если Helper нельзя запустить", () => {
    const args = { electron: true, execPath, platform: "darwin" } as const;
    expect(resolveCliRuntimePath(args)).toBe(execPath);
    writeHelper(0o644);
    expect(resolveCliRuntimePath(args)).toBe(execPath);
  });

  posixIt("не меняет runtime без Electron и на других системах", () => {
    writeHelper(0o755);
    expect(
      resolveCliRuntimePath({ electron: false, execPath, platform: "darwin" }),
    ).toBe(execPath);
    expect(
      resolveCliRuntimePath({ electron: true, execPath, platform: "linux" }),
    ).toBe(execPath);
  });
});
