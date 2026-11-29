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
  ENV_PREFIX,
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
  currentEnvNameForLegacy,
  currentPluginIdForLegacy,
  isAppPackageName,
  legacyEnvName,
  mergeEnvWithLegacyTwins,
  messageMarkerPattern,
  readEnvWithLegacy,
  reportLegacyNameUsed,
  setLegacyNameUsageListener,
  withCurrentEnvTwinsForLegacy,
  withLegacyEnvNamesRenamed,
  withLegacyEnvTwins,
  withLegacyPluginManifestKeys,
} from "../src/legacy-names.js";

const stringDefinition = (name: string) =>
  defineEnvVar<string>({
    description: "Тестовая переменная",
    name,
    parse: ({ value }) => value,
  });

const context = { homeDir: "/home/test" };

describe("legacyEnvName", () => {
  it("возвращает BB_-двойник для имени с текущим префиксом", () => {
    expect(ENV_PREFIX).toBe("PULT_");
    expect(LEGACY_ENV_PREFIX).toBe("BB_");
    expect(legacyEnvName("PULT_EXAMPLE_FLAG")).toBe("BB_EXAMPLE_FLAG");
  });

  it("возвращает null для посторонних имён", () => {
    expect(legacyEnvName("PATH")).toBeNull();
  });

  it("возвращает null для самих BB_-имён", () => {
    expect(legacyEnvName("BB_EXAMPLE_FLAG")).toBeNull();
  });
});

describe("readEnvWithLegacy", () => {
  it("текущее имя выигрывает у легаси", () => {
    expect(
      readEnvWithLegacy(
        { PULT_EXAMPLE_FLAG: "new", BB_EXAMPLE_FLAG: "old" },
        "PULT_EXAMPLE_FLAG",
      ),
    ).toBe("new");
  });

  it("при заданном только легаси-имени возвращает его значение", () => {
    expect(
      readEnvWithLegacy({ BB_EXAMPLE_FLAG: "old" }, "PULT_EXAMPLE_FLAG"),
    ).toBe("old");
  });

  it("возвращает undefined, если не задано ни одно имя", () => {
    expect(readEnvWithLegacy({}, "PULT_EXAMPLE_FLAG")).toBeUndefined();
  });

  it("для BB_-определения читает только BB_-имя (состояние до переименования)", () => {
    expect(
      readEnvWithLegacy({ BB_EXAMPLE_FLAG: "old" }, "BB_EXAMPLE_FLAG"),
    ).toBe("old");
    expect(
      readEnvWithLegacy({ PULT_EXAMPLE_FLAG: "new" }, "BB_EXAMPLE_FLAG"),
    ).toBeUndefined();
  });
});

describe("withLegacyEnvTwins", () => {
  it("добавляет BB_-копию для каждого PULT_-ключа со значением", () => {
    expect(
      withLegacyEnvTwins({ PULT_EXAMPLE_FLAG: "1", PATH: "/bin" }),
    ).toEqual({
      PULT_EXAMPLE_FLAG: "1",
      BB_EXAMPLE_FLAG: "1",
      PATH: "/bin",
    });
  });

  it("не перезаписывает существующий BB_-ключ", () => {
    expect(
      withLegacyEnvTwins({ PULT_EXAMPLE_FLAG: "new", BB_EXAMPLE_FLAG: "old" }),
    ).toEqual({ PULT_EXAMPLE_FLAG: "new", BB_EXAMPLE_FLAG: "old" });
  });

  it("пропускает ключи без значения и не мутирует вход", () => {
    const input = { PULT_EXAMPLE_FLAG: undefined };
    expect(withLegacyEnvTwins(input)).toEqual({ PULT_EXAMPLE_FLAG: undefined });
    expect(input).toEqual({ PULT_EXAMPLE_FLAG: undefined });
  });

  it("не добавляет двойников для BB_-ключей", () => {
    expect(withLegacyEnvTwins({ BB_EXAMPLE_FLAG: "old" })).toEqual({
      BB_EXAMPLE_FLAG: "old",
    });
  });
});

describe("currentEnvNameForLegacy", () => {
  it("переводит BB_-имя в PULT_ и возвращает null для прочих имён", () => {
    expect(currentEnvNameForLegacy("BB_APP_URL")).toBe("PULT_APP_URL");
    expect(currentEnvNameForLegacy("PULT_APP_URL")).toBeNull();
    expect(currentEnvNameForLegacy("PATH")).toBeNull();
  });
});

describe("withLegacyEnvNamesRenamed", () => {
  it("заменяет BB_-ключи на PULT_, текущий ключ выигрывает", () => {
    expect(
      withLegacyEnvNamesRenamed({
        BB_APP_URL: "old",
        PULT_APP_URL: "new",
        BB_LOG_LEVEL: "debug",
        OTHER: "1",
      }),
    ).toEqual({ PULT_APP_URL: "new", PULT_LOG_LEVEL: "debug", OTHER: "1" });
  });
});

describe("withCurrentEnvTwinsForLegacy", () => {
  it("добавляет PULT_-копию к BB_-ключу, не перезаписывая текущий", () => {
    expect(
      withCurrentEnvTwinsForLegacy({
        BB_EXTERNAL_URL: "old",
        BB_EXAMPLE_FLAG: "1",
        PULT_EXAMPLE_FLAG: "2",
      }),
    ).toEqual({
      BB_EXTERNAL_URL: "old",
      PULT_EXTERNAL_URL: "old",
      BB_EXAMPLE_FLAG: "1",
      PULT_EXAMPLE_FLAG: "2",
    });
  });
});

describe("mergeEnvWithLegacyTwins", () => {
  it("явное PULT_-переопределение обновляет унаследованный BB_-двойник", () => {
    expect(
      mergeEnvWithLegacyTwins(
        { BB_EXAMPLE_FLAG: "old", PATH: "/bin" },
        { PULT_EXAMPLE_FLAG: "new" },
      ),
    ).toEqual({
      BB_EXAMPLE_FLAG: "new",
      PATH: "/bin",
      PULT_EXAMPLE_FLAG: "new",
    });
  });

  it("добавляет двойников для унаследованных PULT_-ключей", () => {
    expect(
      mergeEnvWithLegacyTwins({ PULT_EXAMPLE_BASE: "1" }, { OTHER: "2" }),
    ).toEqual({ OTHER: "2", PULT_EXAMPLE_BASE: "1", BB_EXAMPLE_BASE: "1" });
  });

  it("явный BB_-ключ в переопределениях сохраняется", () => {
    expect(
      mergeEnvWithLegacyTwins(
        {},
        { PULT_EXAMPLE_FLAG: "new", BB_EXAMPLE_FLAG: "explicit" },
      ),
    ).toEqual({ PULT_EXAMPLE_FLAG: "new", BB_EXAMPLE_FLAG: "explicit" });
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

  it("readEnvWithLegacy сообщает о прочитанном BB_-имени", () => {
    const seen: string[] = [];
    setLegacyNameUsageListener((name) => seen.push(name));
    try {
      readEnvWithLegacy(
        { BB_EXAMPLE_REPORTED: "old" },
        "PULT_EXAMPLE_REPORTED",
      );
      readEnvWithLegacy(
        { PULT_EXAMPLE_UNREPORTED: "new", BB_EXAMPLE_UNREPORTED: "old" },
        "PULT_EXAMPLE_UNREPORTED",
      );
      expect(seen).toContain("BB_EXAMPLE_REPORTED");
      expect(seen).not.toContain("BB_EXAMPLE_UNREPORTED");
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
  it("убирает контекст треда вместе с BB_-двойниками", () => {
    expect(
      stripThreadContextEnv({
        PULT_THREAD_ID: "thr_1",
        BB_THREAD_ID: "thr_1",
        BB_ENVIRONMENT_ID: "env_1",
        BB_THREAD_STORAGE: "/tmp/thr_1",
        BB_PROJECT_ID: "proj_1",
      }),
    ).toEqual({ BB_PROJECT_ID: "proj_1" });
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

  it("process-utils отбрасывает унаследованные BB_-переменные", () => {
    expect(
      sanitizeInheritedChildProcessEnv({
        env: {
          [`${LEGACY_ENV_PREFIX}DATA_DIR`]: "/tmp/legacy",
          PULT_DATA_DIR: "/tmp/current",
          HOME: "/home/test",
        },
      }),
    ).toEqual({ HOME: "/home/test" });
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

  it("readRequiredEnvVar читает легаси-имя как запасное", () => {
    expect(
      readRequiredEnvVar({
        context,
        definition,
        env: { BB_EXAMPLE_FLAG: "old" },
      }),
    ).toBe("old");
  });

  it("readRequiredEnvVar называет текущее имя в ошибке", () => {
    expect(() => readRequiredEnvVar({ context, definition, env: {} })).toThrow(
      "PULT_EXAMPLE_FLAG is required",
    );
  });

  it("readOptionalEnvVar: текущее имя приоритетнее легаси", () => {
    expect(
      readOptionalEnvVar({
        context,
        definition,
        env: { PULT_EXAMPLE_FLAG: "new", BB_EXAMPLE_FLAG: "old" },
      }),
    ).toBe("new");
  });

  it("readEnvVarWithDefault использует легаси-значение вместо дефолта", () => {
    expect(
      readEnvVarWithDefault({
        context,
        defaultValue: "fallback",
        definition,
        env: { BB_EXAMPLE_FLAG: "old" },
      }),
    ).toBe("old");
    expect(
      readEnvVarWithDefault({
        context,
        defaultValue: "fallback",
        definition,
        env: {},
      }),
    ).toBe("fallback");
  });

  it("определение с BB_-именем по-прежнему читает BB_-переменную", () => {
    const bbDefinition = stringDefinition("BB_EXAMPLE_FLAG");
    expect(
      readOptionalEnvVar({
        context,
        definition: bbDefinition,
        env: { BB_EXAMPLE_FLAG: "old" },
      }),
    ).toBe("old");
    expect(
      readOptionalEnvVar({
        context,
        definition: bbDefinition,
        env: { PULT_EXAMPLE_FLAG: "new" },
      }),
    ).toBeUndefined();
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

  it("плагин mcp держит текущий легаси-префикс переменных окружения", () => {
    const expected = `const LEGACY_ENV_PREFIX = ${JSON.stringify(LEGACY_ENV_PREFIX)};`;
    expect(readPluginSource("plugins/mcp/src/cli-runner.ts")).toContain(
      expected,
    );
    expect(readPluginSource("plugins/mcp/src/cli-runner.test.ts")).toContain(
      expected,
    );
  });

  it("плагин docs держит текущее легаси-имя файла состояния синхронизации", () => {
    const expected = `const LEGACY_SYNC_STATE_FILE = ${JSON.stringify(LEGACY_DOCS_SYNC_STATE_FILE_NAME)};`;
    expect(readPluginSource("plugins/docs/server.ts")).toContain(expected);
    expect(readPluginSource("plugins/docs/server.test.ts")).toContain(
      expected,
    );
  });
});
