import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_SDK_VERSION } from "@pult/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  resolvePluginSdkLayout,
  scaffoldPlugin,
} from "../src/plugin-scaffold.js";

describe("scaffoldPlugin SDK dependency", () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "pult-scaffold-"));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("pins @pult/plugin-sdk exactly and vendors no declarations", async () => {
    const targetDir = join(workDir, "pult-plugin-todo");
    await scaffoldPlugin({
      targetDir,
      packageName: "pult-plugin-todo",
      pultVersion: "0.9.0",
    });

    await expect(access(join(targetDir, "types"))).rejects.toThrow();

    const tsconfig = JSON.parse(
      await readFile(join(targetDir, "tsconfig.json"), "utf8"),
    );
    expect(tsconfig.compilerOptions.paths).toEqual({ "@/*": ["./*"] });
    expect(tsconfig.compilerOptions.skipLibCheck).toBe(false);
    expect(tsconfig.include).toEqual([
      "server.ts",
      "app.tsx",
      "components",
      "lib",
      "hooks",
    ]);

    const pkg = JSON.parse(
      await readFile(join(targetDir, "package.json"), "utf8"),
    );
    expect(pkg.devDependencies["@pult/plugin-sdk"]).toBe(PLUGIN_SDK_VERSION);
    expect(pkg.dependencies["@pult/plugin-sdk"]).toBeUndefined();
    expect(pkg.engines).toEqual({
      pult: ">=0.9",
      pultPluginSdk: `>=${PLUGIN_SDK_VERSION}`,
    });
    expect(pkg.pult).toMatchObject({
      name: "Todo",
      branding: { icon: "ListTodo" },
      server: "./server.ts",
      app: "./app.tsx",
    });
    expect(pkg.devDependencies["@types/react"]).toBeDefined();
    expect(pkg.dependencies.zod).toBeDefined();
    expect(pkg.devDependencies.zod).toBeUndefined();

    const readme = await readFile(join(targetDir, "README.md"), "utf8");
    expect(readme).toContain(
      "node_modules/@pult/plugin-sdk/bundled-types/pult-plugin-sdk.d.ts",
    );
    expect(readme).toContain(
      "sync this plugin's SDK surface to the running Pult",
    );
    expect(readme).not.toContain("rewrite types/");
    expect(readme).toContain("Read the\nsource in your Pult checkout.");

    const components = JSON.parse(
      await readFile(join(targetDir, "components.json"), "utf8"),
    );
    expect(components.registries["@pult"]).toBe(
      "https://raw.githubusercontent.com/Nikolinjho/Pult/v0.9.0/packages/plugin-registry/r/{name}.json",
    );
    expect(pkg.dependencies["@radix-ui/react-checkbox"]).toBeDefined();
    await access(join(targetDir, "components", "ui", "checkbox.tsx"));
  });

  it("writes a store overview that follows the marketplace content rules", async () => {
    const targetDir = join(workDir, "pult-plugin-todo");
    await scaffoldPlugin({
      targetDir,
      packageName: "pult-plugin-todo",
      pultVersion: "0.9.0",
    });

    const overview = await readFile(
      join(targetDir, "PLUGIN_OVERVIEW.md"),
      "utf8",
    );
    expect(overview).toContain("pult todo list");
    expect(overview).toMatch(/^[^#]/u);
    expect([...overview].length).toBeGreaterThan(700);
    expect([...overview].length).toBeLessThanOrEqual(4000);
    const prose = overview
      .replace(/```[\s\S]*?```/gu, "")
      .replace(/`[^`]*`/gu, "");
    expect(prose).not.toMatch(/<[A-Za-z!/?]|!\[/u);

    const readme = await readFile(join(targetDir, "README.md"), "utf8");
    expect(readme).toContain("## Store listing");
    expect(readme).toContain("marketplace requires the file");
  });

  it("uses the canonical id in a scoped package scaffold", async () => {
    const targetDir = join(workDir, "pult-plugin-scoped");
    await scaffoldPlugin({
      targetDir,
      packageName: "@acme/pult-plugin-scoped",
      pultVersion: "0.9.0",
    });

    const pkg = JSON.parse(
      await readFile(join(targetDir, "package.json"), "utf8"),
    );
    expect(pkg.name).toBe("@acme/pult-plugin-scoped");
    expect(pkg.pult.name).toBe("Scoped");

    const readme = await readFile(join(targetDir, "README.md"), "utf8");
    expect(readme).toContain("pult plugin reload scoped");
    expect(readme).toContain("pult plugin config scoped");

    const server = await readFile(join(targetDir, "server.ts"), "utf8");
    expect(server).toContain("pult plugin config scoped");
    expect(server).not.toContain("pult plugin config @acme/");
    expect(server).toContain('name: "scoped"');
    expect(server).toContain("pult scoped list");
    const app = await readFile(join(targetDir, "app.tsx"), "utf8");
    expect(app).toContain("pult scoped add");
    const skill = await readFile(
      join(targetDir, "skills", "example-todos", "SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("pult scoped list");
    expect(skill).not.toContain("@acme/");
  });
});

describe("resolvePluginSdkLayout", () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), "pult-layout-"));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("reports the npm layout with its exact pin for a fresh scaffold", async () => {
    const targetDir = join(workDir, "pult-plugin-new-style");
    await scaffoldPlugin({
      targetDir,
      packageName: "pult-plugin-new-style",
      pultVersion: "0.9.0",
    });

    await expect(resolvePluginSdkLayout(targetDir)).resolves.toEqual({
      kind: "package",
      pin: PLUGIN_SDK_VERSION,
    });
  });

  it("reports the vendored layout for a legacy plugin", async () => {
    const targetDir = join(workDir, "pult-plugin-legacy");
    await scaffoldPlugin({
      targetDir,
      packageName: "pult-plugin-legacy",
      pultVersion: "0.9.0",
    });
    const pkgPath = join(targetDir, "package.json");
    const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
    delete pkg.devDependencies["@pult/plugin-sdk"];
    await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    const tsconfigPath = join(targetDir, "tsconfig.json");
    const tsconfig = JSON.parse(await readFile(tsconfigPath, "utf8"));
    tsconfig.compilerOptions.paths = {
      "@pult/plugin-sdk": ["./types/pult-plugin-sdk.d.ts"],
    };
    await writeFile(tsconfigPath, `${JSON.stringify(tsconfig, null, 2)}\n`);

    await expect(resolvePluginSdkLayout(targetDir)).resolves.toEqual({
      kind: "vendored",
      pin: null,
    });
  });

  it("stays vendored while declarations exist but the path map is gone", async () => {
    const targetDir = join(workDir, "pult-plugin-half-migrated");
    await scaffoldPlugin({
      targetDir,
      packageName: "pult-plugin-half-migrated",
      pultVersion: "0.9.0",
    });
    await mkdir(join(targetDir, "types"));
    await writeFile(join(targetDir, "types", "pult-plugin-sdk.d.ts"), "legacy\n");

    const layout = await resolvePluginSdkLayout(targetDir);
    expect(layout.kind).toBe("vendored");
    expect(layout.pin).toBe(PLUGIN_SDK_VERSION);
  });
});
