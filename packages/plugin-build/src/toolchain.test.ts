import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LEGACY_PLUGIN_TOOLCHAIN_MARKER_FILE_NAME } from "@pult/config/legacy-names";
import { buildPluginApp } from "./build-plugin-app.js";
import {
  PLUGIN_TOOLCHAIN_PINS,
  resolvePluginBuildToolchain,
  toolchainCacheDir,
} from "./toolchain.js";

describe("plugin build toolchain", () => {
  let baseDir: string;

  beforeEach(async () => {
    baseDir = await mkdtemp(join(tmpdir(), "pult-toolchain-"));
  });

  afterEach(async () => {
    await rm(baseDir, { recursive: true, force: true });
  });

  it("keys the cache directory on the pinned versions", () => {
    const dir = toolchainCacheDir("/data");
    for (const version of Object.values(PLUGIN_TOOLCHAIN_PINS)) {
      expect(basename(dir)).toContain(version);
    }
    expect(dir.startsWith(`${join("/data")}${sep}`)).toBe(true);
  });

  it("prefers a locally resolvable toolchain over fetching", async () => {
    const toolchain = await resolvePluginBuildToolchain(baseDir, {
      onFetchStart: () => {
        throw new Error("fetched despite a locally resolvable toolchain");
      },
    });

    expect(toolchain.esbuild).toMatch(/^file:\/\//);
    expect(toolchain.esbuild).toContain("esbuild");
    expect(toolchain.tailwindNode).toContain("@tailwindcss/node");
    expect(toolchain.tailwindOxide).toContain("@tailwindcss/oxide");
    expect(
      await rm(toolchainCacheDir(baseDir), { recursive: true }).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  describe("каталог тулчейна от прошлой версии", () => {
    const legacyPins = Object.entries(PLUGIN_TOOLCHAIN_PINS)
      .map(([name, version]) => `${name}@${version}`)
      .sort()
      .join(",");

    async function writeInstalledToolchain(
      dir: string,
      marker: { fileName: string; pins: string },
    ): Promise<void> {
      for (const [name, version] of Object.entries(PLUGIN_TOOLCHAIN_PINS)) {
        const packageDir = join(dir, "node_modules", name);
        await mkdir(packageDir, { recursive: true });
        await writeFile(
          join(packageDir, "package.json"),
          JSON.stringify({ name, version, main: "index.js" }),
        );
        await writeFile(join(packageDir, "index.js"), "module.exports = {};\n");
      }
      await writeFile(
        join(dir, marker.fileName),
        `${JSON.stringify({ pins: marker.pins })}\n`,
      );
    }

    it("считает установленным каталог только со старым маркером и верными пинами, не запуская npm install", async () => {
      const realBaseDir = await realpath(baseDir);
      const dir = toolchainCacheDir(realBaseDir);
      await writeInstalledToolchain(dir, {
        fileName: LEGACY_PLUGIN_TOOLCHAIN_MARKER_FILE_NAME,
        pins: legacyPins,
      });

      const toolchain = await resolvePluginBuildToolchain(realBaseDir, {
        ignoreLocal: true,
        onFetchStart: () => {
          throw new Error("npm install started for an installed toolchain");
        },
      });

      expect(toolchain.esbuild).toBe(
        pathToFileURL(join(dir, "node_modules", "esbuild", "index.js")).href,
      );
      expect(toolchain.tailwindCssDir).toBe(
        join(dir, "node_modules", "tailwindcss"),
      );
    });

    it("не доверяет старому маркеру с чужими пинами", async () => {
      await writeInstalledToolchain(toolchainCacheDir(baseDir), {
        fileName: LEGACY_PLUGIN_TOOLCHAIN_MARKER_FILE_NAME,
        pins: "esbuild@0.0.0",
      });

      await expect(
        resolvePluginBuildToolchain(baseDir, {
          ignoreLocal: true,
          onFetchStart: () => {
            throw new Error("fetch requested");
          },
        }),
      ).rejects.toThrow("fetch requested");
    });
  });

  describe("fetched toolchain", () => {
    it.runIf(process.env.PULT_TEST_TOOLCHAIN_FETCH === "1")(
      "builds a plugin frontend with nothing resolvable locally",
      async () => {
        const fetchEvents: string[] = [];
        const toolchain = await resolvePluginBuildToolchain(baseDir, {
          ignoreLocal: true,
          onFetchStart: () => fetchEvents.push("start"),
          onFetchDone: (ms) => fetchEvents.push(`done:${ms > 0}`),
        });

        expect(fetchEvents).toEqual(["start", "done:true"]);

        expect(toolchain.esbuild).toContain("toolchain-");
        expect(toolchain.tailwindCssDir).toContain("toolchain-");

        const pluginDir = join(baseDir, "plugin");
        await mkdir(pluginDir, { recursive: true });
        await writeFile(
          join(pluginDir, "package.json"),
          JSON.stringify({
            name: "pult-plugin-fetched",
            version: "0.1.0",
            pult: {
              name: "Fetched",
              description: "Fetched toolchain fixture.",
              branding: { icon: "Zap" },
              server: "./server.ts",
              app: "./app.tsx",
            },
          }),
        );
        await writeFile(
          join(pluginDir, "server.ts"),
          "export default function plugin() {}",
        );
        await writeFile(
          join(pluginDir, "app.tsx"),
          `import { definePluginApp } from "@pult/plugin-sdk/app";\n` +
            `export default definePluginApp({});\n`,
        );

        const result = await buildPluginApp(pluginDir, "0.9.0-test", toolchain);
        const css = await readFile(result.cssPath, "utf8");

        expect(css.length).toBeGreaterThan(0);
        expect(css).toContain("--");
      },
      600_000,
    );

    it.skipIf(process.platform === "win32")(
      "fetches with the shipped npm and excludes script-policy config without PATH executables",
      async () => {
        const envDump = join(baseDir, "npm-env.txt");
        const preload = join(baseDir, "capture-npm-env.mjs");
        await writeFile(
          preload,
          [
            'import { writeFileSync } from "node:fs";',
            `writeFileSync(${JSON.stringify(envDump)}, Object.entries(process.env).map(([key, value]) => key + "=" + value).join("\\n"));`,
            "process.exit(0);",
          ].join("\n"),
        );

        const overrides: Record<string, string> = {
          PATH: baseDir,
          NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
          npm_config_allow_scripts: "@github/keytar,node-pty",
          NPM_CONFIG_IGNORE_SCRIPTS: "false",
          npm_config_registry: "https://registry.example.invalid/",
        };
        const previous = new Map<string, string | undefined>();
        for (const [key, value] of Object.entries(overrides)) {
          previous.set(key, process.env[key]);
          process.env[key] = value;
        }
        try {
          await expect(
            resolvePluginBuildToolchain(baseDir, { ignoreLocal: true }),
          ).rejects.toThrow(/incomplete or misversioned/);
        } finally {
          for (const [key, value] of previous) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
          }
        }

        const seen = new Map(
          (await readFile(envDump, "utf8"))
            .split("\n")
            .filter((line) => line.includes("="))
            .map((line) => {
              const at = line.indexOf("=");
              return [line.slice(0, at), line.slice(at + 1)] as const;
            }),
        );
        expect(seen.has("npm_config_allow_scripts")).toBe(false);
        expect(seen.has("NPM_CONFIG_IGNORE_SCRIPTS")).toBe(false);
        expect(seen.get("npm_config_registry")).toBe(
          "https://registry.example.invalid/",
        );
      },
    );
  });
});
