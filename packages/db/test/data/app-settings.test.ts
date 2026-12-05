import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultAppSettings } from "@pult/domain";
import {
  getAppKeybindingOverrides,
  getAppSettings,
  getSkippedAppUpdate,
  setAppKeybindingOverrides,
  setAppSettings,
  setSkippedAppUpdate,
  type DbConnection,
} from "../../src/index.js";
import { createMigratedConnection } from "../../src/testing.js";

describe("app settings data", () => {
  let db: DbConnection;

  beforeEach(() => {
    db = createMigratedConnection();
  });

  afterEach(() => {
    db.$client.close();
  });

  it("defaults archive confirmation to enabled and persists opting out", () => {
    expect(getAppSettings(db).confirmThreadArchive).toBe(true);
    setAppSettings(db, { ...defaultAppSettings, confirmThreadArchive: false });
    expect(getAppSettings(db).confirmThreadArchive).toBe(false);
  });

  it("preserves the legacy diagnostic preference and lets the new preference override it", () => {
    db.$client.exec(
      "INSERT INTO app_settings_values (key, value, updated_at) VALUES ('showUnhandledProviderEvents', 'true', 1)",
    );
    expect(getAppSettings(db).showDiagnosticEvents).toBe(true);
    db.$client.exec(
      "INSERT INTO app_settings_values (key, value, updated_at) VALUES ('showDiagnosticEvents', 'false', 2)",
    );
    expect(getAppSettings(db).showDiagnosticEvents).toBe(false);
    setAppSettings(db, { ...defaultAppSettings, showDiagnosticEvents: true });
    expect(getAppSettings(db).showDiagnosticEvents).toBe(true);
    expect(
      db.$client
        .prepare(
          "SELECT key FROM app_settings_values WHERE key = 'showUnhandledProviderEvents'",
        )
        .get(),
    ).toBeUndefined();
  });

  it("переносит выключенную сводку shell-команд в уровень Full и удаляет старый ключ", () => {
    db.$client.exec(
      "INSERT INTO app_settings_values (key, value, updated_at) VALUES ('summarizeShellCommands', 'false', 1)",
    );
    expect(getAppSettings(db).toolTimelineDetail).toEqual({
      ...defaultAppSettings.toolTimelineDetail,
      shell: "full",
    });
    setAppSettings(db, getAppSettings(db));
    expect(
      db.$client
        .prepare(
          "SELECT key FROM app_settings_values WHERE key = 'summarizeShellCommands'",
        )
        .get(),
    ).toBeUndefined();
    expect(getAppSettings(db).toolTimelineDetail.shell).toBe("full");
  });

  it("оставляет уровень Summary для включённой сводки shell-команд", () => {
    db.$client.exec(
      "INSERT INTO app_settings_values (key, value, updated_at) VALUES ('summarizeShellCommands', 'true', 1)",
    );
    expect(getAppSettings(db).toolTimelineDetail.shell).toBe("summary");
  });

  it("предпочитает сохранённые уровни старому ключу и дополняет неизвестные виды значениями по умолчанию", () => {
    db.$client.exec(
      `INSERT INTO app_settings_values (key, value, updated_at) VALUES
        ('summarizeShellCommands', 'false', 1),
        ('toolTimelineDetail', '{"shell":"hidden","fileReads":"title","web":"loud","extra":"full"}', 2)`,
    );
    expect(getAppSettings(db).toolTimelineDetail).toEqual({
      ...defaultAppSettings.toolTimelineDetail,
      shell: "hidden",
      fileReads: "title",
    });
  });

  it("remembers only the latest skipped app update", () => {
    expect(getSkippedAppUpdate(db)).toBeNull();
    setSkippedAppUpdate(db, "0.50.0");
    setSkippedAppUpdate(db, "0.51.0");
    expect(getSkippedAppUpdate(db)).toBe("0.51.0");
    expect(getAppSettings(db)).toEqual(defaultAppSettings);
  });

  it("defaults terminal copy-on-select to enabled and persists opting out", () => {
    expect(getAppSettings(db).terminalCopyOnSelect).toBe(true);
    setAppSettings(db, { ...defaultAppSettings, terminalCopyOnSelect: false });
    expect(getAppSettings(db).terminalCopyOnSelect).toBe(false);
    db.$client.exec(
      "UPDATE app_settings_values SET value = '\"invalid\"' WHERE key = 'terminalCopyOnSelect'",
    );
    expect(getAppSettings(db).terminalCopyOnSelect).toBe(true);
  });

  it("persists keyboard overrides without clobbering general settings", () => {
    const overrides = [{ command: "thread.new" as const, shortcut: null }];
    setAppSettings(db, {
      ...defaultAppSettings,
      showKeyboardHints: false,
      followUpBehavior: "interrupt",
      providerOrder: ["pi"],
      defaultProviderId: "pi",
    });
    setAppKeybindingOverrides(db, overrides);

    expect(getAppSettings(db)).toEqual({
      ...defaultAppSettings,
      showKeyboardHints: false,
      followUpBehavior: "interrupt",
      providerOrder: ["pi"],
      defaultProviderId: "pi",
    });
    expect(getAppKeybindingOverrides(db)).toEqual(overrides);

    setAppSettings(db, defaultAppSettings);
    expect(getAppKeybindingOverrides(db)).toEqual(overrides);
  });

  it("ignores retired keys and falls back per key on an unreadable value", () => {
    setAppSettings(db, {
      ...defaultAppSettings,
      followUpBehavior: "interrupt",
    });
    db.$client.exec(`
      INSERT INTO app_settings_values (key, value, updated_at)
      VALUES ('retiredPreference', 'true', 1)
      ON CONFLICT (key) DO UPDATE SET value = 'true';
      UPDATE app_settings_values
      SET value = '"yes"'
      WHERE key = 'showKeyboardHints';
      UPDATE app_settings_values
      SET value = 'not json'
      WHERE key = 'providerOrder';
    `);

    expect(getAppSettings(db)).toEqual({
      ...defaultAppSettings,
      followUpBehavior: "interrupt",
    });
  });
  it("переносит старый флаг steerActiveThreadOnEnter в followUpBehavior и удаляет его при записи", () => {
    db.$client.exec(`
      INSERT INTO app_settings_values (key, value, updated_at)
      VALUES ('steerActiveThreadOnEnter', 'false', 1);
    `);
    expect(getAppSettings(db).followUpBehavior).toBe("queue");

    db.$client.exec(
      "UPDATE app_settings_values SET value = 'true' WHERE key = 'steerActiveThreadOnEnter'",
    );
    expect(getAppSettings(db).followUpBehavior).toBe("steer");

    setAppSettings(db, { ...defaultAppSettings, followUpBehavior: "interrupt" });
    expect(getAppSettings(db).followUpBehavior).toBe("interrupt");
    const legacyRows = db.$client
      .prepare(
        "SELECT key FROM app_settings_values WHERE key = 'steerActiveThreadOnEnter'",
      )
      .all();
    expect(legacyRows).toEqual([]);
  });

  it("предпочитает новый ключ followUpBehavior старому флагу", () => {
    db.$client.exec(`
      INSERT INTO app_settings_values (key, value, updated_at)
      VALUES ('steerActiveThreadOnEnter', 'true', 1),
             ('followUpBehavior', '"interrupt"', 1);
    `);
    expect(getAppSettings(db).followUpBehavior).toBe("interrupt");
  });
});
