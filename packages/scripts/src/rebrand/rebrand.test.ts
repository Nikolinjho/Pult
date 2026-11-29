import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { makeTempDir } from "@pult/test-helpers";
import { describe, expect, it } from "vitest";
import {
  applyRebrand,
  loadRebrandRules,
  rebrandText,
  reportLeftovers,
} from "./rebrand.js";

const execFileAsync = promisify(execFile);

type FixtureFiles = Record<string, string | Buffer>;

const SDK_PACKAGE_JSON = JSON.stringify(
  {
    name: "@get-bb/plugin-sdk",
    exports: {
      ".": { source: "./src/index.ts" },
      "./app": { source: "./src/app.ts" },
      "./internal/secret": { source: "./src/internal/secret.ts" },
    },
  },
  null,
  2,
);

const BASE_FIXTURE: FixtureFiles = {
  ".gitignore": "dist/\n",
  "package.json": `${JSON.stringify(
    {
      name: "bb",
      private: true,
      dependencies: { "@bb/db": "workspace:*" },
    },
    null,
    2,
  )}\n`,
  "apps/server/src/thread-env.ts": [
    'import { openDb } from "@bb/db";',
    'export const THREAD_ENV = "BB_THREAD_ID";',
    "export function drawBbox(bbox: number): number {",
    "  return bbox;",
    "}",
    'export const ISSUE = "https://github.com/get-bb/bb/issues/1";',
    'export const DEV_DB = [".bb-dev", "bb.db"].join("/");',
    "export const open = () => openDb();",
    "",
  ].join("\n"),
  "docs/bb-guide.md": [
    "# bb notes",
    "",
    "Start bb with `bb thread list`.",
    "",
  ].join("\n"),
  ".bb/skills/notes-check/SKILL.md": "Check the BB notes flow.\n",
  "packages/plugin-sdk/package.json": `${SDK_PACKAGE_JSON}\n`,
  "packages/plugin-sdk/src/index.ts": 'export * from "./contract.js";\n',
  "packages/plugin-sdk/src/contract.ts": [
    "export interface BbPluginApi {",
    "  readonly name: string;",
    "}",
    "export interface BbPluginHelper {",
    "  readonly api: BbPluginApi;",
    "}",
    "",
  ].join("\n"),
  "packages/plugin-sdk/src/app.ts":
    'export { BbPluginHelper as BbAppHelper } from "./contract.js";\n',
  "packages/plugin-sdk/src/internal/secret.ts":
    "export const internalBbSecret = 1;\n",
  "plugins/bb-notes/src/main.ts": [
    'import type { BbPluginApi } from "@get-bb/plugin-sdk";',
    'import { internalBbSecret } from "@get-bb/plugin-sdk/internal/secret";',
    "export function activate(api: BbPluginApi): number {",
    "  return createBbNotes(api) + internalBbSecret;",
    "}",
    "declare function createBbNotes(api: BbPluginApi): number;",
    "",
  ].join("\n"),
  LICENSE: "Copyright (c) 2026 bb contributors\n",
  "pnpm-lock.yaml": "importers:\n  .:\n    dependencies:\n      '@bb/db': {}\n",
  "assets/bb-logo.png": Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x00, 0x62, 0x62, 0x00,
  ]),
};

async function git(root: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd: root });
  return stdout;
}

async function writeFixture(root: string, files: FixtureFiles): Promise<void> {
  for (const [relativePath, content] of Object.entries(files)) {
    const target = join(root, relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

async function createFixture(files: FixtureFiles): Promise<string> {
  const root = await makeTempDir("rebrand-fixture-");
  await writeFixture(root, files);
  await git(root, ["init", "-q"]);
  await git(root, ["add", "-A"]);
  return root;
}

async function read(root: string, relativePath: string): Promise<string> {
  return readFile(join(root, relativePath), "utf8");
}

async function rewrite(file: string, text: string): Promise<string> {
  const rules = await loadRebrandRules(await makeTempDir("rebrand-rules-"));
  return rebrandText(text, { file, rules }).text;
}

describe("applyRebrand на дереве-фикстуре", () => {
  it("переименовывает пакеты, переменные и пути, не трогая исключения", async () => {
    const root = await createFixture(BASE_FIXTURE);
    await writeFixture(root, { "dist/bb.js": "export const bb = 1;\n" });

    const result = await applyRebrand(root, { dryRun: false });

    const env = await read(root, "apps/server/src/thread-env.ts");
    expect(env).toContain('from "@pult/db"');
    expect(env).toContain('"PULT_THREAD_ID"');
    expect(env).toContain("drawBbox(bbox: number)");
    expect(env).toContain('"https://github.com/get-bb/bb/issues/1"');
    expect(env).toContain('[".bb-dev", "pult.db"]');
    expect(JSON.parse(await read(root, "package.json"))).toEqual({
      name: "pult",
      private: true,
      dependencies: { "@pult/db": "workspace:*" },
    });

    expect(existsSync(join(root, "docs/bb-guide.md"))).toBe(false);
    expect(await read(root, "docs/pult-guide.md")).toBe(
      "# Pult notes\n\nStart Pult with `pult thread list`.\n",
    );
    expect(await read(root, ".pult/skills/notes-check/SKILL.md")).toBe(
      "Check the Pult notes flow.\n",
    );

    expect(await read(root, "packages/plugin-sdk/src/contract.ts")).toBe(
      BASE_FIXTURE["packages/plugin-sdk/src/contract.ts"],
    );
    expect(await read(root, "plugins/pult-notes/src/main.ts")).toBe(
      [
        'import type { BbPluginApi } from "@pult/plugin-sdk";',
        'import { internalPultSecret } from "@pult/plugin-sdk/internal/secret";',
        "export function activate(api: BbPluginApi): number {",
        "  return createPultNotes(api) + internalPultSecret;",
        "}",
        "declare function createPultNotes(api: BbPluginApi): number;",
        "",
      ].join("\n"),
    );

    expect(await read(root, "LICENSE")).toBe(BASE_FIXTURE.LICENSE);
    expect(await read(root, "pnpm-lock.yaml")).toBe(
      BASE_FIXTURE["pnpm-lock.yaml"],
    );
    expect(await readFile(join(root, "assets/pult-logo.png"))).toEqual(
      BASE_FIXTURE["assets/bb-logo.png"],
    );
    expect(await read(root, "dist/bb.js")).toBe("export const bb = 1;\n");

    expect(result.renamedPaths).toBe(4);
    expect(result.editedFiles).toBe(7);
  });

  it("повторный запуск ничего не меняет, а отчёт после применения пуст", async () => {
    const root = await createFixture(BASE_FIXTURE);
    await applyRebrand(root, { dryRun: false });

    await expect(applyRebrand(root, { dryRun: false })).resolves.toMatchObject({
      renamedPaths: 0,
      editedFiles: 0,
    });
    await expect(reportLeftovers(root)).resolves.toEqual([]);
  });

  it("в режиме dry-run считает изменения и ничего не пишет", async () => {
    const root = await createFixture(BASE_FIXTURE);
    const before = await git(root, ["status", "--porcelain"]);

    const result = await applyRebrand(root, { dryRun: true });

    expect(result).toMatchObject({ renamedPaths: 4, editedFiles: 7 });
    expect(await read(root, "docs/bb-guide.md")).toBe(
      BASE_FIXTURE["docs/bb-guide.md"],
    );
    expect(await git(root, ["status", "--porcelain"])).toBe(before);
  });

  it("в исключённых приложениях переименовывает только имена пакетов", async () => {
    const root = await createFixture({
      "apps/mobile/package.json": `${JSON.stringify({
        name: "@bb/mobile",
        dependencies: { "@bb/domain": "workspace:*" },
      })}\n`,
      "apps/mobile/src/app.ts": [
        'import { parse } from "@bb/domain";',
        'export const bbMobileId = "app.getbb.mobile";',
        "export const BB_MOBILE = parse;",
        "",
      ].join("\n"),
    });

    await applyRebrand(root, { dryRun: false });

    expect(await read(root, "apps/mobile/package.json")).toBe(
      `${JSON.stringify({
        name: "@pult/mobile",
        dependencies: { "@pult/domain": "workspace:*" },
      })}\n`,
    );
    expect(await read(root, "apps/mobile/src/app.ts")).toBe(
      [
        'import { parse } from "@pult/domain";',
        'export const bbMobileId = "app.getbb.mobile";',
        "export const BB_MOBILE = parse;",
        "",
      ].join("\n"),
    );
  });

  it("в исключённых приложениях переименовывает и голый scope пакетов", async () => {
    const root = await createFixture({
      "apps/mobile/metro.config.js":
        'const WORKSPACE_SCOPES = ["@bb/"];\n// resolves `@bb/*` sources for bb\n',
    });

    await applyRebrand(root, { dryRun: false });

    expect(await read(root, "apps/mobile/metro.config.js")).toBe(
      'const WORKSPACE_SCOPES = ["@pult/"];\n// resolves `@pult/*` sources for bb\n',
    );
    await expect(applyRebrand(root, { dryRun: false })).resolves.toMatchObject({
      editedFiles: 0,
    });
  });

  it("сайт apps/web переименовывает только имена пакетов, а CHANGELOG.md не трогает", async () => {
    const changelog = "## 1.0\n\n- bb now ships `@bb/db` and BB_HOME.\n";
    const root = await createFixture({
      "CHANGELOG.md": changelog,
      "apps/web/src/page.ts": [
        'import { render } from "@bb/shared-ui";',
        'export const title = "Run bb anywhere";',
        "",
      ].join("\n"),
    });

    await applyRebrand(root, { dryRun: false });

    expect(await read(root, "CHANGELOG.md")).toBe(changelog);
    expect(await read(root, "apps/web/src/page.ts")).toBe(
      [
        'import { render } from "@pult/shared-ui";',
        'export const title = "Run bb anywhere";',
        "",
      ].join("\n"),
    );
  });

  it("сохраняет имена таблиц и колонок из схемы базы", async () => {
    const root = await createFixture({
      "packages/db/src/schema.ts": [
        'export const notes = sqliteTable("bb_notes", {',
        '  rollbackBbVersion: text("rollback_bb_version"),',
        "});",
        "",
      ].join("\n"),
      "apps/server/src/notes.ts":
        'export const QUERY = "SELECT rollback_bb_version FROM bb_notes";\n',
    });

    await applyRebrand(root, { dryRun: false });

    expect(await read(root, "packages/db/src/schema.ts")).toBe(
      [
        'export const notes = sqliteTable("bb_notes", {',
        '  rollbackPultVersion: text("rollback_bb_version"),',
        "});",
        "",
      ].join("\n"),
    );
    expect(await read(root, "apps/server/src/notes.ts")).toBe(
      'export const QUERY = "SELECT rollback_bb_version FROM bb_notes";\n',
    );
  });

  it("отказывается переименовывать, если целевой путь уже существует", async () => {
    const root = await createFixture({
      "docs/bb-notes.md": "old\n",
      "docs/pult-notes.md": "new\n",
      "src/bb-flag.ts": "export const bbFlag = 1;\n",
    });

    await expect(applyRebrand(root, { dryRun: false })).rejects.toThrow(
      /docs\/bb-notes\.md.*docs\/pult-notes\.md/u,
    );
    expect(await read(root, "docs/bb-notes.md")).toBe("old\n");
    expect(await read(root, "src/bb-flag.ts")).toBe(
      "export const bbFlag = 1;\n",
    );
  });

  it("отказывается, если два пути совпадут после переименования с точностью до регистра", async () => {
    const root = await createFixture({
      "src/Bb-view.ts": "export const a = 1;\n",
      "src/pult-View.ts": "export const b = 2;\n",
    });

    await expect(applyRebrand(root, { dryRun: true })).rejects.toThrow(
      /src\/Bb-view\.ts/u,
    );
    expect(await read(root, "src/Bb-view.ts")).toBe("export const a = 1;\n");
  });
});

describe("алиас bb у CLI", () => {
  const ALIAS_FIXTURE: FixtureFiles = {
    "apps/cli/package.json": [
      "{",
      '  "name": "@bb/cli",',
      '  "bin": {',
      '    "pult": "./bin/bb",',
      '    "bb": "./bin/bb"',
      "  }",
      "}",
      "",
    ].join("\n"),
    "packages/bb-app/package.json": [
      "{",
      '  "name": "bb-app",',
      '  "bin": {',
      '    "pult": "dist/bb.js",',
      '    "bb": "dist/bb.js"',
      "  },",
      '  "files": [',
      '    "host-daemon/dist/bb",',
      '    "host-daemon/dist/bb.cmd",',
      '    "host-daemon/dist/bb-chunks",',
      '    "host-daemon/dist/pult",',
      '    "host-daemon/dist/pult.cmd"',
      "  ]",
      "}",
      "",
    ].join("\n"),
    "packages/bb-app/scripts/build-host.mjs":
      'const CLI_COMMANDS = ["pult", "bb"];\nconst entry = "bb";\n',
    "apps/host-daemon/scripts/build-bundles.mjs":
      'const CLI_COMMANDS = ["pult", "bb"];\nconst builtCliName = "bb";\n',
  };

  it("строки с алиасом bb переживают переименование, а соседние имена переименовываются", async () => {
    const root = await createFixture(ALIAS_FIXTURE);

    await applyRebrand(root, { dryRun: false });

    expect(await read(root, "apps/cli/package.json")).toContain(
      ['    "pult": "./bin/pult",', '    "bb": "./bin/bb"'].join("\n"),
    );
    const appManifest = await read(root, "packages/pult-app/package.json");
    expect(appManifest).toContain(
      ['    "pult": "dist/pult.js",', '    "bb": "dist/pult.js"'].join("\n"),
    );
    expect(appManifest).toContain(
      [
        '    "host-daemon/dist/bb",',
        '    "host-daemon/dist/bb.cmd",',
        '    "host-daemon/dist/pult-chunks",',
      ].join("\n"),
    );
    expect(await read(root, "packages/pult-app/scripts/build-host.mjs")).toBe(
      'const CLI_COMMANDS = ["pult", "bb"];\nconst entry = "pult";\n',
    );
    expect(await read(root, "apps/host-daemon/scripts/build-bundles.mjs")).toBe(
      'const CLI_COMMANDS = ["pult", "bb"];\nconst builtCliName = "pult";\n',
    );
  });

  it("не считает алиас схлопнувшимся и повторно ничего не меняет", async () => {
    const root = await createFixture(ALIAS_FIXTURE);

    const before = await reportLeftovers(root);
    expect(
      before.filter((item) => item.reason.startsWith("alias-collapse")),
    ).toEqual([]);

    await applyRebrand(root, { dryRun: false });

    await expect(applyRebrand(root, { dryRun: false })).resolves.toMatchObject({
      renamedPaths: 0,
      editedFiles: 0,
    });
    await expect(reportLeftovers(root)).resolves.toEqual([]);
  });
});

describe("reportLeftovers", () => {
  it("находит списки, чьи элементы совпадут после переименования", async () => {
    const root = await createFixture({
      "src/sdk-names.ts": [
        'export const SDK_NAMES = ["@get-bb/plugin-sdk", "@bb/plugin-sdk"];',
        'export const PACKAGES = ["@bb/db", "@bb/domain"];',
        "export const IDS = {",
        '  "bb-notes": 1,',
        '  "pult-notes": 2,',
        "};",
        "export const FILTER = /^@get-bb\\/plugin-sdk$|^@bb\\/plugin-sdk$/;",
        "",
      ].join("\n"),
    });

    const collapses = (await reportLeftovers(root)).filter((item) =>
      item.reason.startsWith("alias-collapse"),
    );

    expect(collapses.map((item) => [item.file, item.line])).toEqual([
      ["src/sdk-names.ts", 1],
      ["src/sdk-names.ts", 3],
      ["src/sdk-names.ts", 7],
    ]);
    expect(collapses[0]?.reason).toContain('"@pult/plugin-sdk"');
  });

  it("после применения не находит схлопнувшихся списков", async () => {
    const root = await createFixture({
      "src/sdk-names.ts":
        'export const SDK_NAMES = ["@get-bb/plugin-sdk", "@bb/plugin-sdk"];\n',
    });
    await applyRebrand(root, { dryRun: false });

    await expect(reportLeftovers(root)).resolves.toEqual([]);
  });

  it("перечисляет токены и пути с файлом, строкой и причиной", async () => {
    const root = await createFixture(BASE_FIXTURE);

    const leftovers = await reportLeftovers(root);

    expect(leftovers).toContainEqual(
      expect.objectContaining({
        file: "apps/server/src/thread-env.ts",
        line: 2,
        token: "BB_THREAD_ID",
        reason: expect.stringContaining("PULT_THREAD_ID"),
      }),
    );
    expect(leftovers).toContainEqual(
      expect.objectContaining({
        file: "docs/bb-guide.md",
        line: 0,
        token: "docs/bb-guide.md",
        reason: expect.stringContaining("docs/pult-guide.md"),
      }),
    );
    expect(
      leftovers.filter(
        (item) => item.file === "LICENSE" || item.token === "bbox",
      ),
    ).toEqual([]);
  });

  it("помечает неоднозначный регистр и apply возвращает его по новому пути", async () => {
    const root = await createFixture({
      "docs/bb-table.md": "| Tool | Owner |\n| --- | --- |\n| bb | core |\n",
    });

    const leftovers = await reportLeftovers(root);
    const result = await applyRebrand(root, { dryRun: false });

    expect(leftovers).toContainEqual(
      expect.objectContaining({
        file: "docs/bb-table.md",
        line: 3,
        token: "bb",
        reason: expect.stringContaining("casing"),
      }),
    );
    expect(result.casingReview).toEqual([
      expect.objectContaining({
        file: "docs/pult-table.md",
        line: 3,
        token: "bb",
      }),
    ]);
    expect(await read(root, "docs/pult-table.md")).toContain("| pult | core |");
  });
});

describe("границы исключений", () => {
  it("ссылка на get-bb не защищает подстановку внутри шаблонной строки", async () => {
    expect(
      await rewrite(
        "src/registry.ts",
        "const url = `https://raw.githubusercontent.com/get-bb/bb/${ref(bbVersion)}/r/{name}.json`;\n",
      ),
    ).toBe(
      "const url = `https://raw.githubusercontent.com/get-bb/bb/${ref(pultVersion)}/r/{name}.json`;\n",
    );
  });

  it("сохраняет имена временных таблиц и промежуточных колонок миграций", async () => {
    const source = [
      'sqlite.exec("DELETE FROM bb_migration_local_host");',
      'const STAGED = "_bb_connect_machine_id_pending";',
      "",
    ].join("\n");
    expect(await rewrite("packages/db/src/migrate.ts", source)).toBe(source);
  });

  it("не трогает класс символов [Bb] в регулярных выражениях", async () => {
    const source =
      "const IMAGE = /\\.(?:[Ww][Ee][Bb][Pp])$/u;\nconst TOKEN = /(?<=[Bb]earer\\s+)\\S+/g;\n";
    expect(await rewrite("src/patterns.ts", source)).toBe(source);
  });

  it("сохраняет имена каталогов разделов Electron в очистке старых разделов", async () => {
    const source =
      'const PREFIX = "bb-browser-automation-";\nconst KEEP = "bb-browser";\n';
    expect(
      await rewrite(
        "apps/desktop/src/desktop-browser-legacy-partitions.ts",
        source,
      ),
    ).toBe(source);
  });

  it("не трогает ссылки на репозиторий Pult в метаданных pult-app", async () => {
    const source = [
      '  "homepage": "https://github.com/Nikolinjho/Pult#readme",',
      '  "bugs": { "url": "https://github.com/Nikolinjho/Pult/issues" },',
      '  "repository": { "url": "git+https://github.com/Nikolinjho/Pult.git" },',
      "",
    ].join("\n");
    expect(await rewrite("packages/pult-app/package.json", source)).toBe(
      source,
    );
  });

  it("сохраняет прежний адрес апстрима ymichael/bb в ссылках и в шаблоне", async () => {
    const source =
      'const URL = "https://github.com/YMichael/bb.git";\nconst REMOTE = /github\\.com[:/](?:get-bb|ymichael)\\/bb(?:\\.git)?$/iu;\n';
    expect(await rewrite("src/app-install.ts", source)).toBe(source);
  });

  it.each([
    [
      "packages/process-utils/src/environment.ts",
      'const INHERITED_RUNTIME_ENV_PREFIXES = ["PULT_", "BB_"] as const;\n',
    ],
    [
      "plugins/workflows/src/source-resolution.ts",
      'export const WORKFLOW_WORKSPACE_DIRS = [".pult", ".bb"] as const;\n',
    ],
    [
      "plugins/environment-git-worktree/host/worktree.ts",
      'const KEPT_OWNED_BRANCH_CONFIG_SUFFIXES = ["pultOwned", "bbOwned"] as const;\n',
    ],
    [
      "plugins/mcp/src/cli-runner.ts",
      'const LEGACY_ENV_PREFIX = "BB_";\n',
    ],
    [
      "plugins/mcp/src/cli-runner.test.ts",
      '    const LEGACY_ENV_PREFIX = "BB_";\n',
    ],
    [
      "plugins/docs/server.ts",
      'const LEGACY_SYNC_STATE_FILE = ".bb-docs-state.json";\n',
    ],
    [
      "plugins/docs/server.test.ts",
      '    const LEGACY_SYNC_STATE_FILE = ".bb-docs-state.json";\n',
    ],
    [
      "packages/domain/src/plugin-id.ts",
      '    .replace(/^(?:pult|bb)-plugin-/, "")\n',
    ],
    [
      "packages/domain/src/thread-name-tags.ts",
      'const THREAD_NAME_PREFIXES = [PULT_THREAD_NAME_PREFIX, "[bb] "] as const;\n',
    ],
    [
      "apps/cli/src/version.ts",
      'const APP_PACKAGE_NAMES = new Set(["pult-app", "bb-app"]);\nconst DIRS = [join("packages", "bb-app")];\n',
    ],
    [
      "src/compat.test.ts",
      'it("дочернее окружение содержит PULT_* и BB_*", () => {});\nit(".pult/ важнее .bb/", () => {});\nit("только .bb/ — читается", () => {});\n',
    ],
  ])("сохраняет легаси-имена совместимости в %s", async (file, source) => {
    expect(await rewrite(file, source)).toBe(source);
  });

  it("в установщике машин сохраняет только легаси-двойников каталога данных", async () => {
    expect(
      await rewrite(
        "apps/server/src/assets/install-machine.sh",
        '<key>BB_DATA_DIR</key>\nEnvironment="BB_APP_NPM_PREFIX=$p"\nBB_SERVER_URL=x\n',
      ),
    ).toBe(
      '<key>BB_DATA_DIR</key>\nEnvironment="BB_APP_NPM_PREFIX=$p"\nPULT_SERVER_URL=x\n',
    );
  });

  it("в документах сохраняет легаси-каталог .bb/ и подсказку для агентов", async () => {
    const doc =
      "Pult falls back to the legacy .bb/ entry; run `git add -A .bb .pult`.\n";
    expect(await rewrite("docs/configuration.md", doc)).toBe(doc);
    const intro =
      '"(messages saved by older versions begin with `[bb message from thread:<thread id>]`). "\n';
    expect(await rewrite("plugins/pult-guide/introduction.ts", intro)).toBe(
      intro,
    );
  });

  it("docs/pult.md сохраняет легаси-имена, на которые ссылается раздел совместимости", async () => {
    const doc =
      "Читаются `BB_*`, `.bb/` и `bb-plugin-*`; `bb.db` становится `pult.db`.\n";
    const root = await createFixture({ "docs/pult.md": doc });
    await applyRebrand(root, { dryRun: false });
    expect(await read(root, "docs/pult.md")).toBe(doc);
  });

  it("ссылки на каталог старой фикстуры сохраняют его имя", async () => {
    expect(
      await rewrite(
        "test/plugin.test.ts",
        'const dir = new URL("../fixtures/plugins/bb-plugin-sdk-0.4.8-scaffold/", base);\n',
      ),
    ).toBe(
      'const dir = new URL("../fixtures/plugins/bb-plugin-sdk-0.4.8-scaffold/", base);\n',
    );
  });
});

describe("регистр bb в прозе и коде", () => {
  it.each([
    [
      "Start bb with the default profile.",
      "Start Pult with the default profile.",
    ],
    [
      "The bb command needs an installed bb",
      "The pult command needs an installed Pult",
    ],
    ["bb isn't running", "Pult isn't running"],
    ["Run `bb thread list` first.", "Run `pult thread list` first."],
    [
      "Use bb thread list to see threads.",
      "Use pult thread list to see threads.",
    ],
    ["$ bb status", "$ pult status"],
    ["npx --yes bb", "npx --yes pult"],
    ["Open the BB Guide.", "Open the Pult Guide."],
    ["Set BB_CLI before.", "Set PULT_CLI before."],
    [
      "Files live in .bb/skills and bb.db.",
      "Files live in .pult/skills and pult.db.",
    ],
    [
      "Plugins named bb--notes and kinds bb/notes.",
      "Plugins named pult--notes and kinds pult/notes.",
    ],
    ["Keys bb.theme and bb:layout.", "Keys pult.theme and pult:layout."],
    ["```sh\nbb is here\n```", "```sh\npult is here\n```"],
    ["BB-specific notes", "Pult-specific notes"],
    ["Use bb's settings.", "Use Pult's settings."],
    [
      "Colors #bb2f00, 0xbb, a1bb3c and bbox stay.",
      "Colors #bb2f00, 0xbb, a1bb3c and bbox stay.",
    ],
    [
      "See get-bb/bb#42 and https://get-bb.github.io/reports.",
      "See get-bb/bb#42 and https://get-bb.github.io/reports.",
    ],
    [
      "Cookies live in persist:bb-browser.",
      "Cookies live in persist:bb-browser.",
    ],
    [
      "Markers __bbPluginApp and __bbPluginRuntime stay.",
      "Markers __bbPluginApp and __bbPluginRuntime stay.",
    ],
    [
      'Brand Symbol.for("@get-bb/plugin-sdk/rpc-refusal") stays, @get-bb/plugin-sdk moves.',
      'Brand Symbol.for("@get-bb/plugin-sdk/rpc-refusal") stays, @pult/plugin-sdk moves.',
    ],
    [
      "Dev record bb-dev-instance.json and unit bb-host-daemon-laptop.service stay.",
      "Dev record bb-dev-instance.json and unit bb-host-daemon-laptop.service stay.",
    ],
    [
      "Marketplace bb-community and @bb-community/notes stay, bb-builtin moves.",
      "Marketplace bb-community and @bb-community/notes stay, pult-builtin moves.",
    ],
    ["This is where **bb** shines.", "This is where **Pult** shines."],
    ["# bb", "# Pult"],
    ["| BB PROJECT | ID |", "| PULT PROJECT | ID |"],
  ])("в markdown: %j", async (input, expected) => {
    await expect(rewrite("docs/notes.md", input)).resolves.toBe(expected);
  });

  it.each([
    [
      'throw new Error("bb isn\'t running");',
      'throw new Error("Pult isn\'t running");',
    ],
    ["const bb = createClient();", "const pult = createClient();"],
    ['run("bb", ["status"]);', 'run("pult", ["status"]);'],
    [
      "const label = `Start bb with ${name}`;",
      "const label = `Start Pult with ${name}`;",
    ],
    [
      "const isBbThread = bbThreadId !== BbKind.None;",
      "const isPultThread = pultThreadId !== PultKind.None;",
    ],
    ["const id = `bb--${name}`;", "const id = `pult--${name}`;"],
    [
      "const re = /\"bb\"/u; const msg = 'bb is ready';",
      "const re = /\"pult\"/u; const msg = 'Pult is ready';",
    ],
    [
      'const engines = { bbPluginSdk: "^1" };',
      'const engines = { bbPluginSdk: "^1" };',
    ],
    [
      'const usage = "bb notes list [--json]";',
      'const usage = "pult notes list [--json]";',
    ],
    [
      'const hint = "Run `bb notes sync` to refresh.";',
      'const hint = "Run `pult notes sync` to refresh.";',
    ],
    [
      'const header = ["BB PROJECT", "ID"];',
      'const header = ["PULT PROJECT", "ID"];',
    ],
    [
      "const source = `export default function plugin(bb: Api) {}`;",
      "const source = `export default function plugin(pult: Api) {}`;",
    ],
    [
      "const help = `Run \\`bb ${id} list\\` first.`;",
      "const help = `Run \\`pult ${id} list\\` first.`;",
    ],
  ])("в TypeScript: %j", async (input, expected) => {
    await expect(rewrite("src/example.ts", input)).resolves.toBe(expected);
  });

  it.each([
    [
      "const view = <p>Open this BB site now</p>;",
      "const view = <p>Open this Pult site now</p>;",
    ],
    [
      "<p>\n  The thread stops. bb doesn't retry it.\n</p>",
      "<p>\n  The thread stops. Pult doesn't retry it.\n</p>",
    ],
    [
      "<p>\n  bb keeps the history\n</p>",
      "<p>\n  Pult keeps the history\n</p>",
    ],
    ["return bb;", "return pult;"],
    [
      "export default function view(bb: Api) { return bb as Notes; }",
      "export default function view(pult: Api) { return pult as Notes; }",
    ],
  ])("в TSX: %j", async (input, expected) => {
    await expect(rewrite("src/Example.tsx", input)).resolves.toBe(expected);
  });

  it.each([
    [
      "src/plugin.test.ts",
      "const source = `export default function plugin(bb: Api) {}`;",
    ],
    ["src/help.ts", "const help = `Run \\`bb ${id} list\\` first.`;"],
  ])(
    "не отправляет на ручную проверку параметр и код в строке: %s",
    async (file, input) => {
      const rules = await loadRebrandRules(await makeTempDir("rebrand-rules-"));
      const casings = rebrandText(input, { file, rules }).changes.map(
        (change) => change.casing,
      );
      expect(casings).toEqual(["code"]);
    },
  );

  it.each([
    [
      'console.error("[bb] the app crashed");',
      'console.error("[pult] the app crashed");',
    ],
    ["const name = `[bb] ${title}`;", "const name = `[pult] ${title}`;"],
  ])(
    "префикс [bb] переименовывается без ручной проверки: %j",
    async (input, expected) => {
      const rules = await loadRebrandRules(await makeTempDir("rebrand-rules-"));
      const result = rebrandText(input, { file: "src/log.ts", rules });
      expect(result.text).toBe(expected);
      expect(result.changes.map((change) => change.casing)).toEqual(["code"]);
    },
  );

  it.each([
    [
      '{"cwd":"/private/var/folders/lr/f3ynv4xj6p77kvx_rz7zgzg00000gn/T/bb-vt-F6j6n2/bb-cli"}',
      '{"cwd":"/private/var/folders/lr/f3ynv4xj6p77kvx_rz7zgzg00000gn/T/pult-vt-F6j6n2/pult-cli"}',
    ],
    [
      '{"cmd":"history --limit 10 > \\"$BB_THREAD_STORAGE/workflows/wfr_5ee797de-e0b2-4f6b-b2fd-b258811035e2.jsonl\\""}',
      '{"cmd":"history --limit 10 > \\"$PULT_THREAD_STORAGE/workflows/wfr_5ee797de-e0b2-4f6b-b2fd-b258811035e2.jsonl\\""}',
    ],
    [
      '{"icon":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABbCdQ9zXyK2pLmN3oPqRsTuVwX="}',
      '{"icon":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABbCdQ9zXyK2pLmN3oPqRsTuVwX="}',
    ],
    [
      '{"dir":"/home/user/.cursor/projects/var-folders-lr-f3ynv4xj6p77kvx-rz7zgzg00000gn-T-bb-vt-464OmD-bb-conf-settings-steer-Ob9gNz/terminals"}',
      '{"dir":"/home/user/.cursor/projects/var-folders-lr-f3ynv4xj6p77kvx-rz7zgzg00000gn-T-pult-vt-464OmD-pult-conf-settings-steer-Ob9gNz/terminals"}',
    ],
  ])("отличает длинные пути от base64: %j", async (input, expected) => {
    await expect(rewrite("fixtures/run.ndjson", input)).resolves.toBe(expected);
  });

  it("читает ndjson как JSON", async () => {
    await expect(
      rewrite("fixtures/run.ndjson", '{"line":"bb isn\'t running","cmd":"bb"}'),
    ).resolves.toBe('{"line":"Pult isn\'t running","cmd":"pult"}');
  });

  it("в JSON-описаниях пишет Pult, а в именах — pult", async () => {
    await expect(
      rewrite(
        "plugins/notes/package.json",
        '{"name": "bb-plugin-notes", "bin": {"bb": "x"}, "description": "Notes for bb users"}',
      ),
    ).resolves.toBe(
      '{"name": "pult-plugin-notes", "bin": {"pult": "x"}, "description": "Notes for Pult users"}',
    );
  });

  it("повторное применение к результату ничего не меняет", async () => {
    const once = await rewrite(
      "docs/notes.md",
      "The bb command needs an installed bb, see `@bb/db` and BB_HOME.",
    );
    await expect(rewrite("docs/notes.md", once)).resolves.toBe(once);
  });
});
