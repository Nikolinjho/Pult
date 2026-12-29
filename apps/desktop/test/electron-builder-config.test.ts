import { spawn } from "node:child_process";
import {
  access,
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { z } from "zod";
import { describe, expect, it } from "vitest";
const desktopPackageRoot = process.cwd();
const require = createRequire(resolve(desktopPackageRoot, "package.json"));
const nativeModulesScript: {
  parseStandaloneArguments(argv: string[]): {
    appOutDir: string | undefined;
    options: {
      arch: string;
      electronVersion?: string;
      platform: string;
    };
  };
  resolveBetterSqlite3PrebuildArguments(options: {
    arch: string;
    electronVersion: string;
    platform: string;
  }): string[];
} = require("./scripts/prepare-native-modules.cjs");

const macConfigSchema = z
  .object({
    entitlements: z.string().min(1),
    entitlementsInherit: z.string().min(1),
    gatekeeperAssess: z.literal(false),
    hardenedRuntime: z.literal(true),
    icon: z.string().min(1),
    identity: z.string().nullable().optional(),
    notarize: z.boolean(),
    target: z.tuple([
      z
        .object({
          arch: z.tuple([z.literal("arm64")]),
          target: z.literal("dmg"),
        })
        .passthrough(),
    ]),
  })
  .passthrough();

const electronBuilderFileSetSchema = z
  .object({
    filter: z.array(z.string().min(1)),
    from: z.string().min(1),
    to: z.string().min(1),
  })
  .passthrough();

const electronBuilderFilePatternSchema = z.union([
  z.string().min(1),
  electronBuilderFileSetSchema,
]);

const electronBuilderConfigSchema = z
  .object({
    afterPack: z.string().min(1),
    asarUnpack: z.array(z.string().min(1)),
    dmg: z
      .object({
        title: z.string().min(1),
        icon: z.string().min(1),
        background: z.string().min(1),
        sign: z.boolean(),
      })
      .passthrough(),
    files: z.array(electronBuilderFilePatternSchema),
    mac: macConfigSchema,
    electronLanguages: z.array(z.string().min(1)),
    npmRebuild: z.literal(false),
    appId: z.string().min(1),
    artifactName: z.string().min(1),
    productName: z.string().min(1),
    publish: z.never().optional(),
    linux: z.never().optional(),
    win: z.never().optional(),
  })
  .passthrough();

const desktopPackageJsonSchema = z
  .object({
    main: z.literal("dist/main.js"),
    optionalDependencies: z.record(z.string(), z.string()).optional(),
    type: z.never().optional(),
  })
  .passthrough();

const workspacePackageJsonSchema = z
  .object({
    pnpm: z.object({
      supportedArchitectures: z.object({
        cpu: z.array(z.string().min(1)),
        os: z.array(z.string().min(1)),
      }),
    }),
  })
  .passthrough();

const audioInputEntitlementPattern =
  /<key>com\.apple\.security\.device\.audio-input<\/key>\s*<true\s*\/>/u;

type ElectronBuilderConfig = z.infer<typeof electronBuilderConfigSchema>;
type ScriptRunResult = {
  exitCode: number | null;
  stderr: string;
  stdout: string;
};
type RunNativePrepScript = (
  appOutDir: string,
  args?: string[],
) => Promise<ScriptRunResult>;

const runNativePrepScript: RunNativePrepScript = async (
  appOutDir,
  args = [],
) => {
  const child = spawn(
    process.execPath,
    ["scripts/prepare-native-modules.cjs", appOutDir, ...args],
    {
      cwd: desktopPackageRoot,
    },
  );
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];

  child.stdout.on("data", (chunk) => {
    stdoutChunks.push(String(chunk));
  });
  child.stderr.on("data", (chunk) => {
    stderrChunks.push(String(chunk));
  });

  const exitCode = await new Promise<number | null>((resolveExitCode) => {
    child.on("close", resolveExitCode);
  });

  return {
    exitCode,
    stderr: stderrChunks.join(""),
    stdout: stdoutChunks.join(""),
  };
};

async function readStaticConfig(): Promise<ElectronBuilderConfig> {
  const configText = await readFile(
    resolve(desktopPackageRoot, "electron-builder.config.json"),
    "utf8",
  );
  return electronBuilderConfigSchema.parse(JSON.parse(configText));
}

describe("electron-builder signing config", () => {
  it("keeps package metadata compatible with electron universal's CJS entry asar", async () => {
    const packageJsonText = await readFile(
      resolve(desktopPackageRoot, "package.json"),
      "utf8",
    );
    const packageJson = desktopPackageJsonSchema.parse(
      JSON.parse(packageJsonText),
    );

    expect(packageJson.main).toBe("dist/main.js");
    expect(packageJson).not.toHaveProperty("type");
  });

  it("ships no plugin build toolchain binaries", async () => {
    const packageJsonText = await readFile(
      resolve(desktopPackageRoot, "package.json"),
      "utf8",
    );
    const packageJson = desktopPackageJsonSchema.parse(
      JSON.parse(packageJsonText),
    );

    expect(Object.keys(packageJson.optionalDependencies ?? {})).not.toEqual(
      expect.arrayContaining(["@esbuild/darwin-arm64", "@esbuild/darwin-x64"]),
    );
  });

  it("unpacks the ESM pult-app bridge with an explicit module extension", async () => {
    const config = await readStaticConfig();

    expect(config.asarUnpack).toContain("dist/pult-app-bridge.mjs");
    expect(config.asarUnpack).not.toContain("dist/pult-app-bridge.js");
  });

  it("runs a native module preparation hook after packaging", async () => {
    const config = await readStaticConfig();
    const hookPath = "scripts/prepare-native-modules.cjs";

    expect(config.afterPack).toBe(hookPath);
    await expect(
      access(resolve(desktopPackageRoot, hookPath)),
    ).resolves.toBeUndefined();
  });

  it("passes the standalone platform through to better-sqlite3 prebuild-install", () => {
    const { options } = nativeModulesScript.parseStandaloneArguments([
      "/tmp/linux-unpacked",
      "--electron-version=44.9.3",
      "--arch=x64",
      "--platform=linux",
    ]);
    const electronVersion = options.electronVersion;
    if (electronVersion === undefined) {
      throw new Error("Expected the standalone Electron version argument");
    }

    expect(
      nativeModulesScript.resolveBetterSqlite3PrebuildArguments({
        arch: options.arch,
        electronVersion,
        platform: options.platform,
      }),
    ).toEqual([
      "--runtime=electron",
      "--target=44.9.3",
      "--arch=x64",
      "--platform=linux",
    ]);
  });

  it("preserves the macOS better-sqlite3 prebuild-install arguments", () => {
    expect(
      nativeModulesScript.resolveBetterSqlite3PrebuildArguments({
        arch: "arm64",
        electronVersion: "44.9.3",
        platform: "darwin",
      }),
    ).toEqual([
      "--runtime=electron",
      "--target=44.9.3",
      "--arch=arm64",
      "--platform=darwin",
    ]);
  });

  it("installs native plugin build packages for arm64 and x64", async () => {
    const packageJsonText = await readFile(
      resolve(desktopPackageRoot, "..", "..", "package.json"),
      "utf8",
    );
    const packageJson = workspacePackageJsonSchema.parse(
      JSON.parse(packageJsonText),
    );

    expect(packageJson.pnpm.supportedArchitectures).toEqual({
      cpu: ["arm64", "x64"],
      os: ["current"],
    });
  });

  it("disables in-place native rebuilds so the shared pnpm store is not mutated", async () => {
    const config = await readStaticConfig();

    expect(config.npmRebuild).toBe(false);
  });

  it("excludes source maps from packaged app files", async () => {
    const config = await readStaticConfig();

    expect(config.files).toContain("!**/*.map");
  });

  it("lists every string pattern before the file sets so exclusions apply after node_modules", async () => {
    const config = await readStaticConfig();
    const firstFileSetIndex = config.files.findIndex(
      (pattern) => typeof pattern !== "string",
    );
    const patterns = config.files.filter(
      (pattern) => typeof pattern === "string",
    );
    const firstExclusionIndex = patterns.findIndex((pattern) =>
      pattern.startsWith("!"),
    );

    expect(firstFileSetIndex).toBe(patterns.length);
    expect(patterns.indexOf("node_modules/**")).toBeLessThan(
      firstExclusionIndex,
    );
    expect(
      patterns
        .slice(firstExclusionIndex)
        .every((pattern) => pattern.startsWith("!")),
    ).toBe(true);
  });

  it("ships the installer background at normal and Retina sizes", async () => {
    const config = await readStaticConfig();
    const readPngSize = async (fileName: string) => {
      const png = await readFile(
        resolve(desktopPackageRoot, "assets", fileName),
      );
      return { height: png.readUInt32BE(20), width: png.readUInt32BE(16) };
    };
    const normal = await readPngSize(config.dmg.background);
    const retina = await readPngSize(
      config.dmg.background.replace(".png", "@2x.png"),
    );

    expect(retina).toEqual({
      height: normal.height * 2,
      width: normal.width * 2,
    });
  });

  it("keeps only the locales that the interface supports", async () => {
    const config = await readStaticConfig();

    expect(config.electronLanguages).toEqual(["en", "ru"]);
  });

  it("copies the app scaffold template as a dedicated file set", async () => {
    const config = await readStaticConfig();

    expect(config.files).toContainEqual({
      filter: ["**/*"],
      from: "node_modules/pult-app/server/dist/app-scaffold-template",
      to: "node_modules/pult-app/server/dist/app-scaffold-template",
    });
  });

  it("patches packaged node-pty helper path handling", async () => {
    const appOutDir = await mkdtemp(
      resolve(tmpdir(), "pult-desktop-native-modules-"),
    );
    const nodePtyPackageDir = resolve(
      appOutDir,
      "pult.app",
      "Contents",
      "Resources",
      "app.asar.unpacked",
      "node_modules",
      "node-pty",
    );
    const rebuiltNativeDir = resolve(nodePtyPackageDir, "build", "Release");
    const unixTerminalPath = resolve(
      nodePtyPackageDir,
      "lib",
      "unixTerminal.js",
    );
    const helperPath = resolve(
      nodePtyPackageDir,
      "prebuilds",
      "darwin-arm64",
      "spawn-helper",
    );
    const rebuiltHelperPath = resolve(rebuiltNativeDir, "spawn-helper");

    try {
      await mkdir(rebuiltNativeDir, { recursive: true });
      await writeFile(resolve(rebuiltNativeDir, "pty.node"), "rebuilt");
      await writeFile(rebuiltHelperPath, "rebuilt-helper");
      await chmod(rebuiltHelperPath, 0o644);
      await mkdir(dirname(unixTerminalPath), { recursive: true });
      await writeFile(
        unixTerminalPath,
        "helperPath = helperPath.replace('app.asar', 'app.asar.unpacked');",
      );
      await mkdir(dirname(helperPath), { recursive: true });
      await writeFile(helperPath, "helper");
      await chmod(helperPath, 0o644);
      const result = await runNativePrepScript(appOutDir);

      expect(result.exitCode).toBe(0);
      await expect(
        access(resolve(rebuiltNativeDir, "pty.node")),
      ).resolves.toBeUndefined();
      await expect(readFile(unixTerminalPath, "utf8")).resolves.toContain(
        "helperPath.replace(/app\\.asar(?!\\.unpacked)/g, 'app.asar.unpacked')",
      );
      if (process.platform !== "win32") {
        expect((await stat(helperPath)).mode & 0o777).toBe(0o755);
        expect((await stat(rebuiltHelperPath)).mode & 0o777).toBe(0o755);
      }
    } finally {
      await rm(appOutDir, { force: true, recursive: true });
    }
  });

  it("validates bundled N-API SQLite without using the legacy prebuild installer", async () => {
    const appOutDir = await mkdtemp(resolve(tmpdir(), "pult-desktop-napi-"));
    const nodeModules = resolve(appOutDir, "node_modules");
    const requireFromRuntime = createRequire(
      resolve(desktopPackageRoot, "../../packages/pult-app/package.json"),
    );
    try {
      const ptyLib = resolve(nodeModules, "node-pty/lib");
      await mkdir(ptyLib, { recursive: true });
      await writeFile(
        resolve(ptyLib, "unixTerminal.js"),
        "helperPath = helperPath.replace('app.asar', 'app.asar.unpacked');",
      );
      await cp(
        dirname(requireFromRuntime.resolve("better-sqlite3/package.json")),
        resolve(nodeModules, "better-sqlite3"),
        { recursive: true },
      );
      await mkdir(resolve(nodeModules, "@parcel/watcher"), { recursive: true });
      const result = await runNativePrepScript(appOutDir, [
        "--electron-version=44.10.2",
      ]);
      expect(result.stderr).toBe("");
      expect(result.exitCode).toBe(0);
      const binaryPath = resolve(
        nodeModules,
        "better-sqlite3/prebuilds",
        `${process.platform}-${process.arch}.node`,
      );
      await writeFile(binaryPath, "invalid native binary");
      const invalidResult = await runNativePrepScript(appOutDir, [
        "--electron-version=44.10.2",
      ]);
      expect(invalidResult.exitCode).not.toBe(0);
      expect(invalidResult.stderr).toContain(binaryPath);
      expect(invalidResult.stderr).not.toContain("prebuild-install");
    } finally {
      await rm(appOutDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("points mac signing entitlements at checked-in plist files", async () => {
    const config = await readStaticConfig();

    expect(config.mac.entitlements).toBe("build/entitlements.mac.plist");
    expect(config.mac.entitlementsInherit).toBe(
      "build/entitlements.mac.inherit.plist",
    );

    await expect(
      access(resolve(desktopPackageRoot, config.mac.entitlements)),
    ).resolves.toBeUndefined();
    await expect(
      access(resolve(desktopPackageRoot, config.mac.entitlementsInherit)),
    ).resolves.toBeUndefined();
  });

  it("packages macOS artifacts for arm64 only", async () => {
    const config = await readStaticConfig();

    expect(config.mac.target).toEqual([{ arch: ["arm64"], target: "dmg" }]);
  });

  it("grants audio input to the signed app and helper processes", async () => {
    const config = await readStaticConfig();
    const entitlementPaths = [
      config.mac.entitlements,
      config.mac.entitlementsInherit,
    ];

    for (const entitlementPath of entitlementPaths) {
      const entitlements = await readFile(
        resolve(desktopPackageRoot, entitlementPath),
        "utf8",
      );

      expect(entitlements).toMatch(audioInputEntitlementPattern);
    }
  });

  it("permits computer-use cleanup Apple Events from the signed app", async () => {
    const config = await readStaticConfig();
    const entitlements = await readFile(
      resolve(desktopPackageRoot, config.mac.entitlements),
      "utf8",
    );

    expect(entitlements).toMatch(
      /<key>com\.apple\.security\.automation\.apple-events<\/key>\s*<true\s*\/>/u,
    );
  });

  it("includes the usage description required for macOS Automation permission", async () => {
    const config = await readStaticConfig();

    z.object({ NSAppleEventsUsageDescription: z.string().trim().min(1) }).parse(
      config.mac.extendInfo,
    );
  });

  it("кладёт в приложение все файлы, которые импортирует установщик обновлений", async () => {
    const config = z
      .object({
        extraResources: z.array(
          z.object({
            to: z.string(),
            filter: z.array(z.string()).default([]),
          }),
        ),
      })
      .parse(await readStaticConfig());
    const packaged =
      config.extraResources.find(({ to }) => to === "updater")?.filter ?? [];
    const scripts = resolve(desktopPackageRoot, "../../scripts");
    const imported = new Set<string>();
    const pending = ["update-pult.mjs"];
    for (let file = pending.pop(); file; file = pending.pop()) {
      if (imported.has(file)) continue;
      imported.add(file);
      const path = resolve(scripts, file);
      const source = await readFile(path, "utf8");
      for (const [, specifier] of source.matchAll(/from "(\.[^"]+)"/gu)) {
        pending.push(relative(scripts, resolve(dirname(path), specifier!)));
      }
    }

    expect([...imported].sort()).toEqual([...packaged].sort());
  });

  it("пакует Pult без рабочих каналов распространения Pult", async () => {
    const config = await readStaticConfig();
    expect(config.appId).toBe("dev.pult.desktop");
    expect(config.productName).toBe("Pult");
    expect(config.dmg.title).toBe(config.productName);
    expect(config.dmg.icon).toBe("pult-icon.icns");
    expect(config.mac.icon).toBe("assets/AppIcon.icon");
    // Ad-hoc, без сертификата Pult. Без подписи остаётся подпись линковщика
    // Electron, и macOS отклоняет уведомления как чужие для dev.pult.desktop.
    expect(config.mac.identity).toBe("-");
    expect(config.mac.notarize).toBe(false);
    expect(config.publish).toBeUndefined();
    expect(config.extraResources).toContainEqual({
      from: "../../LICENSE",
      to: "LICENSE",
    });
  });
});
