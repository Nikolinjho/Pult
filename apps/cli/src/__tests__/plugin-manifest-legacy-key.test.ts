import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LEGACY_PLUGIN_MANIFEST_KEY } from "@pult/config/legacy-names";
import { requirePluginManifest } from "../commands/plugin.js";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function pluginDir(packageJson: Record<string, unknown>) {
  const dir = await mkdtemp(join(tmpdir(), "pult-cli-manifest-key-"));
  tempDirs.push(dir);
  await writeFile(join(dir, "package.json"), JSON.stringify(packageJson));
  return dir;
}

describe("requirePluginManifest и легаси-ключ манифеста", () => {
  it("принимает плагин, где есть только легаси-ключ", async () => {
    const dir = await pluginDir({
      name: "pult-plugin-legacy-key",
      [LEGACY_PLUGIN_MANIFEST_KEY]: { server: "./server.ts", app: "./app.tsx" },
    });

    await expect(requirePluginManifest(dir)).resolves.toMatchObject({
      pult: { server: "./server.ts", app: "./app.tsx" },
    });
  });

  it("при обоих ключах берёт pult", async () => {
    const dir = await pluginDir({
      name: "pult-plugin-both-keys",
      pult: { server: "./server.ts" },
      [LEGACY_PLUGIN_MANIFEST_KEY]: { server: "./old.ts", app: "./old.tsx" },
    });

    const manifest = await requirePluginManifest(dir);
    expect(manifest.pult).toEqual({ server: "./server.ts" });
  });
});
