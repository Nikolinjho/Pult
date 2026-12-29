import { z } from "zod";
import { describe, expect, it } from "vitest";
import { getAppSettings } from "@pult/db";
import { appSettingsSchema, defaultAppSettings } from "@pult/domain";
import { systemConfigResponseSchema } from "@pult/server-contract";
import { readJson } from "../helpers/json.js";
import { withTestHarness, type TestAppHarness } from "../helpers/test-app.js";
import { seedHostSession, seedPrimaryHost } from "../helpers/seed.js";
import { createMockHubSocket } from "../helpers/mock-hub-socket.js";

describe("general settings", () => {
  it("включает RC и сохраняет выбор при записи старым клиентом", async () => {
    await withTestHarness(async (harness) => {
      const put = (settings: object) =>
        harness.app.request("/api/v1/settings/general", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(settings),
        });
      const { releaseCandidates, ...legacy } = defaultAppSettings;
      expect(releaseCandidates).toBe(false);
      expect((await put({ ...legacy, releaseCandidates: true })).status).toBe(
        200,
      );
      expect((await put(legacy)).status).toBe(200);
      expect(getAppSettings(harness.db).releaseCandidates).toBe(true);
    });
  });

  it("сохраняет Ghostty при записи старым клиентом и позволяет вернуть xterm", async () => {
    await withTestHarness(async (harness) => {
      const put = (settings: object) =>
        harness.app.request("/api/v1/settings/general", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(settings),
        });
      const { terminalRenderer, ...legacy } = defaultAppSettings;
      expect(getAppSettings(harness.db).terminalRenderer).toBe("xterm");
      expect(
        (await put({ ...legacy, terminalRenderer: "ghostty" })).status,
      ).toBe(200);
      expect((await put({ ...legacy, showKeyboardHints: false })).status).toBe(
        200,
      );
      expect(
        (await put({ ...legacy, terminalRenderer: "unknown" })).status,
      ).toBe(400);
      const config = systemConfigResponseSchema.parse(
        await readJson(await harness.app.request("/api/v1/system/config")),
      );
      expect(config.generalSettings).toMatchObject({
        terminalRenderer: "ghostty",
        showKeyboardHints: false,
      });
      expect((await put({ ...legacy, terminalRenderer })).status).toBe(200);
      expect(getAppSettings(harness.db).terminalRenderer).toBe("xterm");
    });
  });

  it("persists idle timeout changes, pushes them to daemons and preserves them for older clients", async () => {
    await withTestHarness(async (harness) => {
      const { host, session } = seedHostSession(harness.deps);
      const socket = createMockHubSocket();
      harness.hub.registerDaemon(session.id, host.id, socket);
      const put = (settings: unknown) =>
        harness.app.request("/api/v1/settings/general", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(settings),
        });
      for (const minutes of [5, 60, 0]) {
        const response = await put({
          ...defaultAppSettings,
          idleProviderSessionTimeoutMinutes: minutes,
        });
        expect(response.status).toBe(200);
        expect(
          getAppSettings(harness.db).idleProviderSessionTimeoutMinutes,
        ).toBe(minutes);
        expect(
          socket.messages.map((message) => JSON.parse(message)),
        ).toContainEqual({
          type: "provider-session-policy.replace",
          idleProviderSessionTimeoutMinutes: minutes,
          agentCpuPriority: false,
        });
        const config = systemConfigResponseSchema.parse(
          await readJson(await harness.app.request("/api/v1/system/config")),
        );
        expect(config.generalSettings.idleProviderSessionTimeoutMinutes).toBe(
          minutes,
        );
      }
      const legacySettings = { ...defaultAppSettings };
      const { idleProviderSessionTimeoutMinutes, ...legacyPayload } =
        legacySettings;
      expect(idleProviderSessionTimeoutMinutes).toBe(30);
      expect((await put(legacyPayload)).status).toBe(200);
      expect(getAppSettings(harness.db).idleProviderSessionTimeoutMinutes).toBe(
        0,
      );

      const reconnected = createMockHubSocket();
      harness.hub.registerDaemon(session.id, host.id, reconnected);
      expect(
        reconnected.messages.map((message) => JSON.parse(message)),
      ).toContainEqual({
        type: "provider-session-policy.replace",
        idleProviderSessionTimeoutMinutes: 0,
        agentCpuPriority: false,
      });

      for (const invalid of [-1, 17, null, "never"]) {
        expect(
          (
            await put({
              ...defaultAppSettings,
              idleProviderSessionTimeoutMinutes: invalid,
            })
          ).status,
        ).toBe(400);
      }
      expect(getAppSettings(harness.db).idleProviderSessionTimeoutMinutes).toBe(
        0,
      );
    });
  });

  it("reports only the server's local host in /system/config", async () => {
    await withTestHarness(async (harness) => {
      seedHostSession(harness.deps, { name: "remote" });
      const before = await harness.app.request("/api/v1/system/config");
      const uninitialized = systemConfigResponseSchema.parse(
        await readJson(before),
      );
      expect(uninitialized.primaryHostId).toBeNull();
      expect(uninitialized.primaryHostPlatform).toBeNull();

      const { host: local } = seedHostSession(harness.deps, { name: "local" });
      seedPrimaryHost(harness.deps, local.id);
      const after = await harness.app.request("/api/v1/system/config");
      const initialized = systemConfigResponseSchema.parse(
        await readJson(after),
      );
      expect(initialized.primaryHostId).toBe(local.id);
      expect(initialized.primaryHostPlatform).toBe("darwin");
    });
  });

  it("defaults general settings in /system/config", async () => {
    await withTestHarness(async (harness) => {
      const response = await harness.app.request("/api/v1/system/config");
      expect(response.status).toBe(200);
      const body = systemConfigResponseSchema.parse(await readJson(response));
      expect(body.generalSettings).toEqual({
        ...defaultAppSettings,
        machineGitCredentialsEnabled: false,
        showUnhandledProviderEvents: false,
        summarizeShellCommands: true,
      });
      expect(body.primaryHostId).toBeNull();
    });
  });

  it("persists a PUT and reflects it in /system/config", async () => {
    await withTestHarness(async (harness) => {
      const put = await harness.app.request("/api/v1/settings/general", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...defaultAppSettings,
          showKeyboardHints: false,
          allowFastServiceTier: false,
          followUpBehavior: "interrupt",
          providerOrder: ["pi", "codex"],
          defaultProviderId: "pi",
        }),
      });
      expect(put.status).toBe(200);
      expect(
        appSettingsSchema
          .extend({
            showUnhandledProviderEvents:
              appSettingsSchema.shape.showDiagnosticEvents,
            summarizeShellCommands: z.boolean(),
          })
          .parse(await readJson(put)),
      ).toEqual({
        ...defaultAppSettings,
        showKeyboardHints: false,
        allowFastServiceTier: false,
        followUpBehavior: "interrupt",
        providerOrder: ["pi", "codex"],
        defaultProviderId: "pi",
        showUnhandledProviderEvents: false,
        summarizeShellCommands: true,
      });
      expect(getAppSettings(harness.db)).toEqual({
        ...defaultAppSettings,
        showKeyboardHints: false,
        allowFastServiceTier: false,
        followUpBehavior: "interrupt",
        providerOrder: ["pi", "codex"],
        defaultProviderId: "pi",
      });

      const config = await harness.app.request("/api/v1/system/config");
      const parsedConfig = systemConfigResponseSchema.parse(
        await readJson(config),
      );
      expect(parsedConfig.generalSettings).toEqual({
        ...defaultAppSettings,
        showUnhandledProviderEvents: false,
        summarizeShellCommands: true,
        showKeyboardHints: false,
        allowFastServiceTier: false,
        followUpBehavior: "interrupt",
        providerOrder: ["pi", "codex"],
        defaultProviderId: "pi",
      });
    });
  });

  it("rejects payloads that are not the full general settings object", async () => {
    await withTestHarness(async (harness) => {
      const response = await harness.app.request("/api/v1/settings/general", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(response.status).toBe(400);
    });
  });

  it("rejects unknown general settings fields", async () => {
    await withTestHarness(async (harness) => {
      const response = await harness.app.request("/api/v1/settings/general", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...defaultAppSettings,
          unused: true,
        }),
      });
      expect(response.status).toBe(400);
    });
  });
});

it("accepts old SDK payloads and round-trips edits through either setting name", async () => {
  await withTestHarness(async (harness) => {
    const { showDiagnosticEvents, ...legacy } = defaultAppSettings;
    expect(showDiagnosticEvents).toBe(false);
    const update = async (settings: object) => {
      const response = await harness.app.request("/api/v1/settings/general", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(settings),
      });
      expect(response.status).toBe(200);
      return appSettingsSchema
        .extend({
          showUnhandledProviderEvents:
            appSettingsSchema.shape.showDiagnosticEvents,
          summarizeShellCommands: z.boolean(),
        })
        .parse(await readJson(response));
    };
    const enabled = await update({
      ...legacy,
      showUnhandledProviderEvents: true,
    });
    expect(enabled.showDiagnosticEvents).toBe(true);
    const disabled = await update({
      ...enabled,
      showUnhandledProviderEvents: false,
    });
    expect(disabled.showDiagnosticEvents).toBe(false);
    const newEnabled = await update({
      ...disabled,
      showDiagnosticEvents: true,
    });
    expect(newEnabled.showUnhandledProviderEvents).toBe(true);
    expect(getAppSettings(harness.db).showDiagnosticEvents).toBe(true);
  });
});

it("persists terminal copy-on-select and preserves opt-out for older clients", async () => {
  await withTestHarness(async (harness) => {
    const put = (settings: object) =>
      harness.app.request("/api/v1/settings/general", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(settings),
      });
    expect(
      (await put({ ...defaultAppSettings, terminalCopyOnSelect: false }))
        .status,
    ).toBe(200);
    const { terminalCopyOnSelect, ...legacy } = defaultAppSettings;
    expect(terminalCopyOnSelect).toBe(true);
    expect((await put({ ...legacy, showKeyboardHints: false })).status).toBe(
      200,
    );
    const config = systemConfigResponseSchema.parse(
      await readJson(await harness.app.request("/api/v1/system/config")),
    );
    expect(config.generalSettings.terminalCopyOnSelect).toBe(false);
    expect(getAppSettings(harness.db).terminalCopyOnSelect).toBe(false);
    expect(
      (await put({ ...defaultAppSettings, terminalCopyOnSelect: "false" }))
        .status,
    ).toBe(400);
  });
});

it("preserves telemetry opt-out when older clients update other settings", async () => {
  await withTestHarness(async (harness) => {
    const put = (settings: object) =>
      harness.app.request("/api/v1/settings/general", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(settings),
      });
    expect(
      (await put({ ...defaultAppSettings, telemetryEnabled: false })).status,
    ).toBe(200);
    expect(getAppSettings(harness.db).telemetryEnabled).toBe(false);
    const { telemetryEnabled, ...legacy } = defaultAppSettings;
    expect(telemetryEnabled).toBe(true);
    expect((await put({ ...legacy, showKeyboardHints: false })).status).toBe(
      200,
    );
    const config = systemConfigResponseSchema.parse(
      await readJson(await harness.app.request("/api/v1/system/config")),
    );
    expect(config.generalSettings.telemetryEnabled).toBe(false);
    expect(config.generalSettings.showKeyboardHints).toBe(false);
  });
});

it.each(["confirmThreadArchive"] as const)(
  "persists %s opt-out and preserves it for older clients",
  async (key) => {
    await withTestHarness(async (harness) => {
      const put = (settings: object) =>
        harness.app.request("/api/v1/settings/general", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(settings),
        });
      expect(getAppSettings(harness.db)[key]).toBe(true);
      expect((await put({ ...defaultAppSettings, [key]: false })).status).toBe(
        200,
      );
      expect(getAppSettings(harness.db)[key]).toBe(false);
      const { [key]: omitted, ...legacy } = defaultAppSettings;
      expect(omitted).toBe(true);
      expect((await put({ ...legacy, showKeyboardHints: false })).status).toBe(
        200,
      );
      const config = systemConfigResponseSchema.parse(
        await readJson(await harness.app.request("/api/v1/system/config")),
      );
      expect(config.generalSettings[key]).toBe(false);
      expect(config.generalSettings.showKeyboardHints).toBe(false);
      expect((await put({ ...defaultAppSettings, [key]: true })).status).toBe(
        200,
      );
      expect(getAppSettings(harness.db)[key]).toBe(true);
    });
  },
);

describe("уровни подробности инструментов в ленте", () => {
  const putWith = (harness: TestAppHarness) => (settings: object) =>
    harness.app.request("/api/v1/settings/general", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(settings),
    });

  it("сохраняет уровни и сохраняет их при записи старым клиентом", async () => {
    await withTestHarness(async (harness) => {
      const put = putWith(harness);
      const toolTimelineDetail = {
        ...defaultAppSettings.toolTimelineDetail,
        fileReads: "hidden",
        shell: "title",
      } as const;
      expect(
        (await put({ ...defaultAppSettings, toolTimelineDetail })).status,
      ).toBe(200);
      const { toolTimelineDetail: omitted, ...legacy } = defaultAppSettings;
      expect(omitted.shell).toBe("summary");
      expect(
        (
          await put({
            ...legacy,
            summarizeShellCommands: true,
            showKeyboardHints: false,
          })
        ).status,
      ).toBe(200);
      const config = systemConfigResponseSchema.parse(
        await readJson(await harness.app.request("/api/v1/system/config")),
      );
      expect(config.generalSettings.toolTimelineDetail).toEqual(
        toolTimelineDetail,
      );
      expect(config.generalSettings.summarizeShellCommands).toBe(true);
      expect(config.generalSettings.showKeyboardHints).toBe(false);
    });
  });

  it("переводит выключение сводки shell-команд старым клиентом в уровень Full", async () => {
    await withTestHarness(async (harness) => {
      const put = putWith(harness);
      const { toolTimelineDetail: _omitted, ...legacy } = defaultAppSettings;
      expect(
        (await put({ ...legacy, summarizeShellCommands: false })).status,
      ).toBe(200);
      expect(getAppSettings(harness.db).toolTimelineDetail).toEqual({
        ...defaultAppSettings.toolTimelineDetail,
        shell: "full",
      });
      const config = systemConfigResponseSchema.parse(
        await readJson(await harness.app.request("/api/v1/system/config")),
      );
      expect(config.generalSettings.summarizeShellCommands).toBe(false);
      expect(
        (await put({ ...legacy, summarizeShellCommands: true })).status,
      ).toBe(200);
      expect(getAppSettings(harness.db).toolTimelineDetail.shell).toBe(
        "summary",
      );
    });
  });

  it("не даёт эхо старого поля перезаписать новый уровень shell", async () => {
    await withTestHarness(async (harness) => {
      const put = putWith(harness);
      expect(
        (
          await put({
            ...defaultAppSettings,
            summarizeShellCommands: true,
            toolTimelineDetail: {
              ...defaultAppSettings.toolTimelineDetail,
              shell: "full",
            },
          })
        ).status,
      ).toBe(200);
      expect(getAppSettings(harness.db).toolTimelineDetail.shell).toBe("full");
    });
  });

  it("отклоняет неизвестный уровень", async () => {
    await withTestHarness(async (harness) => {
      const put = putWith(harness);
      expect(
        (
          await put({
            ...defaultAppSettings,
            toolTimelineDetail: {
              ...defaultAppSettings.toolTimelineDetail,
              shell: "verbose",
            },
          })
        ).status,
      ).toBe(400);
    });
  });
});
