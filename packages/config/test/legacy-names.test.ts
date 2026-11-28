import { describe, expect, it } from "vitest";
import { CLI_LAUNCHER_MARKER } from "../src/cli-command.js";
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
  LEGACY_CLI_SHIM_MARKER,
  LEGACY_DB_FILE_NAMES,
  LEGACY_ENV_PREFIX,
  LEGACY_EXTENSION_KIND_PREFIX,
  LEGACY_LOCAL_STORAGE_PREFIXES,
  LEGACY_PLUGIN_MANIFEST_KEY,
  LEGACY_PLUGIN_PACKAGE_PREFIX,
  LEGACY_PLUGIN_SOURCE_FILTERS,
  LEGACY_RUNTIME_FILE_NAME,
  LEGACY_SDK_SPECIFIERS,
  LEGACY_WORKSPACE_DIR,
  legacyEnvName,
  readEnvWithLegacy,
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
