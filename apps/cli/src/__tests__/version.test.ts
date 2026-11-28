import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LEGACY_APP_PACKAGE_NAME,
  LEGACY_APP_SOURCE_PACKAGE_DIR,
} from "@pult/config/legacy-names";
import { resolvePultAppVersion } from "../version.js";

describe("resolvePultAppVersion", () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), "pult-cli-version-"));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it("trims whitespace around PULT_APP_VERSION", () => {
    expect(
      resolvePultAppVersion({
        env: { PULT_APP_VERSION: "  4.5.6  " },
        fromDir: tempRoot,
      }),
    ).toBe("4.5.6");
  });

  it("reads the pult-app package.json adjacent to the binary", async () => {
    const packageRoot = join(tempRoot, "package-root");
    const binDir = join(packageRoot, "host-daemon", "dist");
    await mkdir(binDir, { recursive: true });
    await writeFile(
      join(packageRoot, "package.json"),
      JSON.stringify({ name: "pult-app", version: "0.0.7" }),
    );
    expect(
      resolvePultAppVersion({
        env: {},
        fromDir: binDir,
      }),
    ).toBe("0.0.7");
  });

  it("читает версию пакета с легаси-именем", async () => {
    const packageRoot = join(tempRoot, "legacy-package-root");
    const binDir = join(packageRoot, "host-daemon", "dist");
    await mkdir(binDir, { recursive: true });
    await writeFile(
      join(packageRoot, "package.json"),
      JSON.stringify({ name: LEGACY_APP_PACKAGE_NAME, version: "0.0.8" }),
    );
    expect(resolvePultAppVersion({ env: {}, fromDir: binDir })).toBe("0.0.8");
  });

  it("находит версию в легаси-каталоге пакета в исходниках", async () => {
    const repoRoot = join(tempRoot, "legacy-repo");
    const cliDistDir = join(repoRoot, "apps", "cli", "dist");
    await mkdir(cliDistDir, { recursive: true });
    const legacyDir = join(repoRoot, LEGACY_APP_SOURCE_PACKAGE_DIR);
    await mkdir(legacyDir, { recursive: true });
    await writeFile(
      join(legacyDir, "package.json"),
      JSON.stringify({ name: LEGACY_APP_PACKAGE_NAME, version: "0.1.3" }),
    );
    expect(resolvePultAppVersion({ env: {}, fromDir: cliDistDir })).toBe(
      "0.1.3",
    );
  });

  it("ignores adjacent package.json files that are not pult-app", async () => {
    const repoRoot = join(tempRoot, "repo");
    const cliDistDir = join(repoRoot, "apps", "cli", "dist");
    await mkdir(cliDistDir, { recursive: true });
    await writeFile(
      join(repoRoot, "package.json"),
      JSON.stringify({ name: "pult", version: "0.0.0", private: true }),
    );
    await writeFile(
      join(repoRoot, "apps", "cli", "package.json"),
      JSON.stringify({ name: "@pult/cli", version: "0.0.1" }),
    );
    const pultAppDir = join(repoRoot, "packages", "pult-app");
    await mkdir(pultAppDir, { recursive: true });
    await writeFile(
      join(pultAppDir, "package.json"),
      JSON.stringify({ name: "pult-app", version: "0.1.2" }),
    );
    expect(
      resolvePultAppVersion({
        env: {},
        fromDir: cliDistDir,
      }),
    ).toBe("0.1.2");
  });

  it("falls back to the dev sentinel when no pult-app package.json is found", () => {
    expect(
      resolvePultAppVersion({
        env: {},
        fromDir: tempRoot,
      }),
    ).toBe("0.0.0-dev");
  });
});
