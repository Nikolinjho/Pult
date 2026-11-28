import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { extract } from "tar";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LEGACY_SDK_SPECIFIERS } from "@pult/config/legacy-names";
import { createMigratedConnection } from "@pult/db/testing";
import { PLUGIN_SDK_VERSION } from "@pult/domain";
import { prunePluginCache } from "../../../src/services/plugins/plugin-artifact-gc.js";
import {
  ensureLocalPluginSdkTarballFor,
  withLocalPluginSdk,
} from "../../../src/services/plugins/plugin-sdk-local-package.js";

const run = promisify(execFile);

async function hasNpm(): Promise<boolean> {
  try {
    await run("npm", ["--version"]);
    return true;
  } catch {
    return false;
  }
}

const npmAvailable = await hasNpm();

async function writeRuntimeEntry(
  path: string,
  marker: string,
): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `export const marker = ${JSON.stringify(marker)};\n`);
  return path;
}

async function markerExportedBy(
  tarball: string,
  extractDir: string,
): Promise<{ manifest: Record<string, unknown>; marker: string }> {
  await mkdir(extractDir, { recursive: true });
  await extract({ file: tarball, cwd: extractDir });
  const packageDir = join(extractDir, "package");
  const manifest = JSON.parse(
    await readFile(join(packageDir, "package.json"), "utf8"),
  ) as Record<string, unknown>;
  const { stdout } = await run(process.execPath, [
    "--input-type=module",
    "-e",
    `const sdk = await import(${JSON.stringify(pathToFileURL(join(packageDir, "index.js")).href)}); process.stdout.write(sdk.marker);`,
  ]);
  return { manifest, marker: stdout };
}

describe.skipIf(!npmAvailable)("локальный пакет @pult/plugin-sdk", () => {
  let workDir: string;
  let dataDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "plugin-sdk-local-package-"));
    dataDir = join(workDir, "data");
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it(
    "собирает @pult/plugin-sdk в кэше плагинов и реэкспортирует модуль хоста",
    { timeout: 60_000 },
    async () => {
      const runtimeEntry = await writeRuntimeEntry(
        join(workDir, "host-a", "plugin-sdk-runtime.js"),
        "host-a",
      );
      const tarball = await ensureLocalPluginSdkTarballFor({
        dataDir,
        runtimeEntry,
      });
      expect(dirname(tarball)).toBe(
        join(dataDir, "plugins", "cache", "plugin-sdk"),
      );
      await expect(
        markerExportedBy(tarball, join(workDir, "extract-a")),
      ).resolves.toEqual({
        manifest: expect.objectContaining({
          name: "@pult/plugin-sdk",
          version: PLUGIN_SDK_VERSION,
        }),
        marker: "host-a",
      });
    },
  );

  it(
    "переиспользует tarball для того же модуля хоста и собирает новый после переезда приложения",
    { timeout: 60_000 },
    async () => {
      const firstEntry = await writeRuntimeEntry(
        join(workDir, "host-a", "plugin-sdk-runtime.js"),
        "host-a",
      );
      const first = await ensureLocalPluginSdkTarballFor({
        dataDir,
        runtimeEntry: firstEntry,
      });
      const firstStats = await stat(first);
      await expect(
        ensureLocalPluginSdkTarballFor({ dataDir, runtimeEntry: firstEntry }),
      ).resolves.toBe(first);
      expect((await stat(first)).mtimeMs).toBe(firstStats.mtimeMs);

      const movedEntry = await writeRuntimeEntry(
        join(workDir, "host-moved", "plugin-sdk-runtime.js"),
        "host-moved",
      );
      const moved = await ensureLocalPluginSdkTarballFor({
        dataDir,
        runtimeEntry: movedEntry,
      });
      expect(moved).not.toBe(first);
      await expect(
        markerExportedBy(moved, join(workDir, "extract-moved")),
      ).resolves.toMatchObject({ marker: "host-moved" });
    },
  );

  it(
    "очистка кэша плагинов удаляет брошенные npm-артефакты, но не tarball SDK",
    { timeout: 60_000 },
    async () => {
      const runtimeEntry = await writeRuntimeEntry(
        join(workDir, "host-a", "plugin-sdk-runtime.js"),
        "host-a",
      );
      const tarball = await ensureLocalPluginSdkTarballFor({
        dataDir,
        runtimeEntry,
      });
      const orphan = join(
        dataDir,
        "plugins",
        "cache",
        "npm",
        "@acme",
        "pult-plugin-orphan",
        "1.0.0",
      );
      await mkdir(orphan, { recursive: true });
      await writeFile(join(orphan, "package.json"), "{}\n");
      const db = createMigratedConnection();
      try {
        const pruned = await prunePluginCache({
          db,
          dataDir,
          dryRun: false,
          warn: () => {},
        });
        expect(pruned.removed.map((entry) => entry.path)).toEqual([orphan]);
      } finally {
        db.$client.close();
      }
      await expect(stat(orphan)).rejects.toMatchObject({ code: "ENOENT" });
      await stat(tarball);
    },
  );
});

describe("зависимости npm-плагина на SDK", () => {
  it("заменяет SDK во всех видах зависимостей на локальный @pult/plugin-sdk и не трогает остальные", () => {
    const [getPultSdk, pultSdk] = LEGACY_SDK_SPECIFIERS;
    const sdkTarball = "/data/plugins/cache/plugin-sdk/plugin-sdk.tgz";
    expect(
      withLocalPluginSdk(
        {
          name: "@acme/pult-plugin-example",
          dependencies: { [getPultSdk]: "^0.6.0", zod: "^4.0.0" },
          peerDependencies: { [pultSdk]: "^0.6.0" },
          optionalDependencies: { "@pult/plugin-sdk": "^0.7.0" },
          devDependencies: { [getPultSdk]: "^0.6.0" },
        },
        sdkTarball,
      ),
    ).toEqual({
      name: "@acme/pult-plugin-example",
      dependencies: {
        zod: "^4.0.0",
        "@pult/plugin-sdk": `file:${sdkTarball}`,
      },
      peerDependencies: { "@pult/plugin-sdk": `file:${sdkTarball}` },
      optionalDependencies: { "@pult/plugin-sdk": `file:${sdkTarball}` },
      devDependencies: { [getPultSdk]: "^0.6.0" },
    });
  });

  it("не добавляет SDK плагину, который от него не зависит", () => {
    const manifest = {
      name: "@acme/pult-plugin-plain",
      dependencies: { zod: "^4.0.0" },
    };
    expect(withLocalPluginSdk(manifest, "/sdk.tgz")).toEqual(manifest);
  });
});
