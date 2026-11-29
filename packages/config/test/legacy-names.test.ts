import {
  derivePluginId,
  toProviderExternalThreadName,
  fromProviderExternalThreadName,
} from "@pult/domain";
import { sanitizeInheritedChildProcessEnv } from "@pult/process-utils";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLI_LAUNCHER_MARKER } from "../src/cli-command.js";
import { stripThreadContextEnv } from "../src/runtime.js";
import {
  defineEnvVar,
  readEnvVarWithDefault,
  readOptionalEnvVar,
  readRequiredEnvVar,
} from "../src/env.js";
import {
  LEGACY_APP_PACKAGE_NAME,
  LEGACY_BUILTIN_PLUGIN_PREFIX,
  LEGACY_GUIDE_PLUGIN_ID,
  LEGACY_CLI_SHIM_MARKER,
  LEGACY_DB_FILE_NAMES,
  LEGACY_DOCS_SYNC_STATE_FILE_NAME,
  LEGACY_ENV_PREFIX,
  LEGACY_EXTENSION_KIND_PREFIX,
  LEGACY_LOCAL_STORAGE_PREFIXES,
  LEGACY_PLUGIN_MANIFEST_KEY,
  LEGACY_PLUGIN_PACKAGE_PREFIX,
  LEGACY_PLUGIN_SOURCE_FILTERS,
  LEGACY_PLUGIN_TOKEN_HEADER,
  LEGACY_RUNTIME_FILE_NAME,
  LEGACY_SDK_SPECIFIERS,
  LEGACY_THREAD_NAME_PREFIX,
  LEGACY_WORKSPACE_DIR,
  WORKSPACE_DIR_CANDIDATES,
  currentBuiltinPluginId,
  currentPluginIdForLegacy,
  isAppPackageName,
  messageMarkerPattern,
  reportLegacyNameUsed,
  setLegacyNameUsageListener,
  withLegacyPluginManifestKeys,
} from "../src/legacy-names.js";

const stringDefinition = (name: string) =>
  defineEnvVar<string>({
    description: "Тестовая переменная",
    name,
    parse: ({ value }) => value,
  });

const context = { homeDir: "/home/test" };

describe("LEGACY_ENV_PREFIX", () => {
  it("совпадает с прежним префиксом переменных окружения", () => {
    expect(LEGACY_ENV_PREFIX).toBe("BB_");
  });
});

describe("отметка об использовании легаси-имени", () => {
  it("сообщает о каждом имени один раз, включая сообщённые до подписки", () => {
    const seen: string[] = [];
    reportLegacyNameUsed("legacy-usage-early");
    setLegacyNameUsageListener((name) => seen.push(name));
    try {
      reportLegacyNameUsed("legacy-usage-late");
      reportLegacyNameUsed("legacy-usage-late");
      reportLegacyNameUsed("legacy-usage-early");
      expect(seen.filter((name) => name.startsWith("legacy-usage-"))).toEqual([
        "legacy-usage-early",
        "legacy-usage-late",
      ]);
    } finally {
      setLegacyNameUsageListener(null);
    }
  });
});

describe("легаси-идентификаторы и маркеры", () => {
  it("переводит bb---id встроенного плагина в pult--", () => {
    expect(currentBuiltinPluginId("bb--mcp")).toBe("pult--mcp");
    expect(currentBuiltinPluginId("pult--mcp")).toBe("pult--mcp");
    expect(currentBuiltinPluginId("notes")).toBe("notes");
  });

  it("переводит старый id плагина в текущий или возвращает null", () => {
    expect(currentPluginIdForLegacy("bb--mcp")).toBe("pult--mcp");
    expect(currentPluginIdForLegacy(LEGACY_GUIDE_PLUGIN_ID)).toBe("pult-guide");
    expect(currentPluginIdForLegacy("pult--mcp")).toBeNull();
    expect(currentPluginIdForLegacy("cache")).toBeNull();
  });

  it("принимает оба имени пакета приложения", () => {
    expect(isAppPackageName("pult-app")).toBe(true);
    expect(isAppPackageName(LEGACY_APP_PACKAGE_NAME)).toBe(true);
    expect(isAppPackageName("other-app")).toBe(false);
  });

  it("каталог рабочего пространства: сначала .pult, затем .bb", () => {
    expect(WORKSPACE_DIR_CANDIDATES).toEqual([".pult", ".bb"]);
  });

  it("шаблон маркера принимает обе формы", () => {
    const pattern = messageMarkerPattern("system\\]");
    expect(pattern.test("[pult system]")).toBe(true);
    expect(pattern.test("[bb system]")).toBe(true);
    expect(pattern.test("[other system]")).toBe(false);
    expect(LEGACY_THREAD_NAME_PREFIX).toBe("[bb] ");
  });
});

describe("stripThreadContextEnv", () => {
  it("убирает только PULT_-контекст треда и не трогает BB_-имена", () => {
    expect(
      stripThreadContextEnv({
        PULT_THREAD_ID: "thr_1",
        PULT_ENVIRONMENT_ID: "env_1",
        BB_THREAD_ID: "thr_1",
        BB_PROJECT_ID: "proj_1",
      }),
    ).toEqual({ BB_THREAD_ID: "thr_1", BB_PROJECT_ID: "proj_1" });
  });
});

describe("копии легаси-имён вне модуля совместимости", () => {
  it('derivePluginId("bb-plugin-linear") === derivePluginId("pult-plugin-linear") === "linear"', () => {
    expect(derivePluginId("bb-plugin-linear")).toBe("linear");
    expect(derivePluginId("pult-plugin-linear")).toBe("linear");
    expect(derivePluginId(`@acme/${LEGACY_PLUGIN_PACKAGE_PREFIX}linear`)).toBe(
      "linear",
    );
  });

  it("имя треда у провайдера читается с текущим и легаси-префиксом", () => {
    expect(
      fromProviderExternalThreadName(toProviderExternalThreadName("Notes")),
    ).toBe("Notes");
    expect(
      fromProviderExternalThreadName(`${LEGACY_THREAD_NAME_PREFIX}Notes`),
    ).toBe("Notes");
    expect(toProviderExternalThreadName("Notes")).toBe("[pult] Notes");
  });

  it("process-utils не считает BB_-переменные служебными", () => {
    expect(
      sanitizeInheritedChildProcessEnv({
        env: {
          [`${LEGACY_ENV_PREFIX}DATA_DIR`]: "/tmp/legacy",
          PULT_DATA_DIR: "/tmp/current",
          HOME: "/home/test",
        },
      }),
    ).toEqual({
      [`${LEGACY_ENV_PREFIX}DATA_DIR`]: "/tmp/legacy",
      HOME: "/home/test",
    });
  });
});

describe("withLegacyPluginManifestKeys", () => {
  it("читает манифест и engines старого плагина под ключом bb", () => {
    expect(
      withLegacyPluginManifestKeys({
        name: "bb-plugin-notes",
        engines: { bb: ">=0.39", bbPluginSdk: ">=0.4.8" },
        bb: { server: "./server.ts" },
      }),
    ).toEqual({
      name: "bb-plugin-notes",
      engines: { bb: ">=0.39", bbPluginSdk: ">=0.4.8", pult: ">=0.39" },
      bb: { server: "./server.ts" },
      pult: { server: "./server.ts" },
    });
  });

  it("текущий ключ pult важнее легаси-ключа и вход не мутируется", () => {
    const input = {
      engines: { pult: ">=1.0", bb: ">=0.39" },
      pult: { server: "./new.ts" },
      bb: { server: "./old.ts" },
    };
    expect(withLegacyPluginManifestKeys(input)).toEqual(input);
    expect(input.pult).toEqual({ server: "./new.ts" });
  });

  it("оставляет не-объекты как есть", () => {
    expect(withLegacyPluginManifestKeys(null)).toBeNull();
    expect(withLegacyPluginManifestKeys([1])).toEqual([1]);
  });
});

describe("хелперы чтения EnvVarDefinition", () => {
  const definition = stringDefinition("PULT_EXAMPLE_FLAG");

  it("readRequiredEnvVar не читает легаси-имя и называет текущее имя в ошибке", () => {
    expect(() =>
      readRequiredEnvVar({
        context,
        definition,
        env: { BB_EXAMPLE_FLAG: "old" },
      }),
    ).toThrow("PULT_EXAMPLE_FLAG is required");
  });

  it("readOptionalEnvVar игнорирует легаси-имя", () => {
    expect(
      readOptionalEnvVar({
        context,
        definition,
        env: { BB_EXAMPLE_FLAG: "old" },
      }),
    ).toBeUndefined();
  });

  it("readEnvVarWithDefault берёт дефолт, а не легаси-значение", () => {
    expect(
      readEnvVarWithDefault({
        context,
        defaultValue: "fallback",
        definition,
        env: { BB_EXAMPLE_FLAG: "old" },
      }),
    ).toBe("fallback");
  });
});

describe("константы легаси-имён", () => {
  it("содержат точные значения", () => {
    expect(LEGACY_WORKSPACE_DIR).toBe(".bb");
    expect(LEGACY_DB_FILE_NAMES).toEqual(["bb.db", "bb.db-wal", "bb.db-shm"]);
    expect(LEGACY_RUNTIME_FILE_NAME).toBe("bb-app-runtime.json");
    expect(LEGACY_BUILTIN_PLUGIN_PREFIX).toBe("bb--");
    expect(LEGACY_EXTENSION_KIND_PREFIX).toBe("bb/");
    expect(LEGACY_PLUGIN_PACKAGE_PREFIX).toBe("bb-plugin-");
    expect(LEGACY_SDK_SPECIFIERS).toEqual([
      "@get-bb/plugin-sdk",
      "@bb/plugin-sdk",
    ]);
    expect(LEGACY_APP_PACKAGE_NAME).toBe("bb-app");
    expect(LEGACY_LOCAL_STORAGE_PREFIXES).toEqual(["bb.", "bb:"]);
    expect(LEGACY_PLUGIN_MANIFEST_KEY).toBe("bb");
    expect(LEGACY_PLUGIN_TOKEN_HEADER).toBe("x-bb-plugin-token");
    expect([...LEGACY_PLUGIN_SOURCE_FILTERS]).toEqual([
      ["publisher:BB Official", "publisher:Bundled with Pult"],
    ]);
  });

  it("легаси-маркер шима сохраняет прежний текст и отличается от текущего маркера", () => {
    expect(LEGACY_CLI_SHIM_MARKER).toBe(
      "Written by bb: runs the bb command of the bb installed on this computer.",
    );
    expect(LEGACY_CLI_SHIM_MARKER).not.toBe(CLI_LAUNCHER_MARKER);
  });
});

describe("литералы легаси-имён в форкаемых плагинах", () => {
  const readPluginSource = (relativePath: string) =>
    readFileSync(new URL(`../../../${relativePath}`, import.meta.url), "utf8");

  it("плагин docs держит текущее легаси-имя файла состояния синхронизации", () => {
    const expected = `const LEGACY_SYNC_STATE_FILE = ${JSON.stringify(LEGACY_DOCS_SYNC_STATE_FILE_NAME)};`;
    expect(readPluginSource("plugins/docs/server.ts")).toContain(expected);
    expect(readPluginSource("plugins/docs/server.test.ts")).toContain(expected);
  });
});
