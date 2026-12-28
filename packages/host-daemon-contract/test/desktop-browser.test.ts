import { describe, expect, it } from "vitest";
import {
  desktopBrowserCommandSchema,
  desktopBrowserResultSchemas,
} from "../src/desktop-browser.js";
import { desktopBrowserImportSourceIdSchema } from "../src/desktop-browser-import.js";

const scope = {
  instanceId: "window",
  generation: "generation",
  threadId: "thread",
};
describe("desktop browser command boundaries", () => {
  it.each(["dia", "zen", `storage-${"a".repeat(64)}`])(
    "accepts %s import discovery and selection across the wire",
    (sourceId) => {
      expect(
        desktopBrowserCommandSchema.safeParse({
          type: "desktop.browser.import_cookies",
          instanceId: scope.instanceId,
          generation: scope.generation,
          sourceId,
          sourceProfileDirectory: "Default",
        }).success,
      ).toBe(true);
      expect(
        desktopBrowserResultSchemas[
          "desktop.browser.list_import_sources"
        ].safeParse({
          sources: [
            {
              id: sourceId,
              name: "Browser",
              profiles: [{ directory: "Default", name: "Personal" }],
            },
          ],
        }).success,
      ).toBe(true);
    },
  );

  it("rejects path-shaped and malformed discovered source IDs", () => {
    for (const id of [
      "/tmp/Cookies",
      "../profile",
      "storage-",
      "storage-anything",
      `storage-${"a".repeat(65)}`,
    ]) {
      expect(desktopBrowserImportSourceIdSchema.safeParse(id).success).toBe(
        false,
      );
    }
  });

  it("rejects arbitrary RPC, endpoints, unsupported navigation schemes, and duplicate grants", () => {
    expect(
      desktopBrowserCommandSchema.safeParse({
        type: "desktop.browser.rpc",
        method: "Runtime.evaluate",
      }).success,
    ).toBe(false);
    expect(
      desktopBrowserCommandSchema.safeParse({
        type: "desktop.browser.open_connection",
        ...scope,
        leaseId: "lease",
        tabIds: ["tab"],
        endpoint: "http://internal",
      }).success,
    ).toBe(false);
    for (const url of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:text/html,test",
      "https://user:password@example.com",
    ]) {
      expect(
        desktopBrowserCommandSchema.safeParse({
          type: "desktop.browser.create_tab",
          ...scope,
          tabId: "tab",
          url,
          presentation: "hidden",
        }).success,
      ).toBe(false);
    }
    expect(
      desktopBrowserCommandSchema.safeParse({
        type: "desktop.browser.acquire_control",
        ...scope,
        leaseId: "lease",
        controllerLabel: "Agent",
        expiresAt: Date.now() + 1000,
        tabIds: ["tab", "tab"],
      }).success,
    ).toBe(false);
  });

  it("requires explicit thread, generation, and scoped local connection results", () => {
    expect(
      desktopBrowserCommandSchema.safeParse({
        type: "desktop.browser.list_tabs",
        instanceId: "window",
      }).success,
    ).toBe(false);
    for (const wsEndpoint of [
      "ws://example.com:1234/",
      "http://127.0.0.1:1234/",
      "ws://user:pass@127.0.0.1:1234/",
    ]) {
      expect(
        desktopBrowserResultSchemas[
          "desktop.browser.open_connection"
        ].safeParse({ wsEndpoint, expiresAt: Date.now() + 1000 }).success,
      ).toBe(false);
    }
    expect(
      desktopBrowserResultSchemas["desktop.browser.open_connection"].safeParse({
        wsEndpoint: "ws://127.0.0.1:1234/scoped/credential",
        expiresAt: Date.now() + 1000,
      }).success,
    ).toBe(true);
  });
});

describe("команды автовхода", () => {
  const instance = { instanceId: "window", generation: "generation" };
  const origin = "https://ci.example.test";
  const commands = [
    { type: "desktop.browser.list_logins", ...instance },
    { type: "desktop.browser.sign_in", ...instance, origin },
    {
      type: "desktop.browser.update_login",
      ...instance,
      origin,
      action: "enable",
    },
    {
      type: "desktop.browser.open_login_form",
      ...instance,
      loginUrl: `${origin}/login`,
    },
    { type: "desktop.browser.open_login_form", ...instance, loginUrl: null },
  ];

  it.each(commands)("принимает $type без потока", (command) => {
    expect(desktopBrowserCommandSchema.safeParse(command).success).toBe(true);
  });

  it.each(commands)("отклоняет логин и пароль в $type", (command) => {
    for (const extra of [{ password: "x" }, { username: "x" }])
      expect(
        desktopBrowserCommandSchema.safeParse({ ...command, ...extra }).success,
      ).toBe(false);
  });

  it("принимает только origin без учётных данных и пути", () => {
    for (const bad of [
      "https://user:password@ci.example.test",
      `${origin}/login`,
      `${origin}/`,
      "file:///etc/passwd",
      "ci.example.test",
    ])
      expect(
        desktopBrowserCommandSchema.safeParse({
          type: "desktop.browser.sign_in",
          ...instance,
          origin: bad,
        }).success,
      ).toBe(false);
  });

  it("не принимает учётные данные в адресе формы", () => {
    expect(
      desktopBrowserCommandSchema.safeParse({
        type: "desktop.browser.open_login_form",
        ...instance,
        loginUrl: "https://user:password@ci.example.test/login",
      }).success,
    ).toBe(false);
  });

  it("не пропускает лишние поля в списке сайтов", () => {
    const schema = desktopBrowserResultSchemas["desktop.browser.list_logins"];
    const login = { origin, enabled: true, status: { state: "never" } };
    expect(
      schema.safeParse({ persistSessions: true, logins: [login] }).success,
    ).toBe(true);
    for (const extra of [
      { loginUrl: `${origin}/login` },
      { username: "x" },
      { password: "x" },
    ])
      expect(
        schema.safeParse({
          persistSessions: true,
          logins: [{ ...login, ...extra }],
        }).success,
      ).toBe(false);
  });
});
