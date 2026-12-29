import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  collectLogLines,
  collectLogPayloads,
  runCommand,
  setupCommandOutputTestEnvironment,
  stubServerApi,
} from "../helpers/command-output-harness.js";
import { registerBrowserCommands } from "../../commands/browser.js";

const flags = [
  "--host",
  "host",
  "--instance",
  "instance",
  "--generation",
  "generation",
  "--thread",
  "thread",
];
describe("browser credential output", () => {
  setupCommandOutputTestEnvironment();
  it("writes a new private file without printing the connection credential", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pult-browser-cli-"));
    const output = join(dir, "connection.json");
    const connection = {
      hostId: "host",
      wsEndpoint: "ws://127.0.0.1:1234/private-token",
      expiresAt: Date.now() + 10000,
    };
    stubServerApi({
      "v1.desktop-browsers.connection.$post": vi.fn(async () => connection),
    });
    try {
      await runCommand(
        [
          "browser",
          "connection",
          "lease",
          ...flags,
          "--output",
          output,
          "--json",
        ],
        (program) => registerBrowserCommands(program, () => "http://server"),
      );
      expect(JSON.parse(await readFile(output, "utf8"))).toEqual(connection);
      if (process.platform !== "win32") {
        expect((await stat(output)).mode & 0o777).toBe(0o600);
      }
      expect(
        JSON.stringify(collectLogPayloads(vi.mocked(console.log))),
      ).not.toContain("private-token");
      await expect(
        runCommand(
          ["browser", "connection", "lease", ...flags, "--output", output],
          (program) => registerBrowserCommands(program, () => "http://server"),
        ),
      ).rejects.toThrow();
      expect(JSON.parse(await readFile(output, "utf8"))).toEqual(connection);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("browser cookie import output", () => {
  setupCommandOutputTestEnvironment();
  const instanceFlags = [
    "--host",
    "host",
    "--instance",
    "instance",
    "--generation",
    "generation",
  ];
  it("prints importable sources with readiness and cookie counts", async () => {
    stubServerApi({
      "v1.desktop-browsers.import-sources.$post": vi.fn(async () => ({
        sources: [
          {
            id: "chrome",
            name: "Google Chrome",
            profiles: [
              { directory: "Default", name: "Person 1", cookieCount: 4 },
            ],
          },
          {
            id: "safari",
            name: "Safari",
            profiles: [],
            unavailable: "needsFullDiskAccess",
          },
        ],
      })),
    });
    await runCommand(
      ["browser", "import-sources", ...instanceFlags],
      (program) => registerBrowserCommands(program, () => "http://server"),
    );
    expect(collectLogLines(vi.mocked(console.log))).toEqual([
      'chrome  ready  Default "Person 1" (4)\nsafari  needsFullDiskAccess',
    ]);
  });
  it.each(["chrome", `storage-${"a".repeat(64)}`])(
    "sends the %s import request and reports skipped hosts or the failure reason",
    async (sourceId) => {
      const importCookies = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          imported: 3,
          skipped: 1,
          skippedDomains: ["a.test"],
        })
        .mockResolvedValueOnce({ ok: false, reason: "browserRunning" });
      stubServerApi({
        "v1.desktop-browsers.import-cookies.$post": importCookies,
      });
      await runCommand(
        [
          "browser",
          "import-cookies",
          ...instanceFlags,
          "--from",
          sourceId,
          "--profile",
          "Default",
        ],
        (program) => registerBrowserCommands(program, () => "http://server"),
      );
      expect(importCookies).toHaveBeenCalledWith({
        json: {
          hostId: "host",
          instanceId: "instance",
          generation: "generation",
          sourceId,
          sourceProfileDirectory: "Default",
        },
      });
      expect(collectLogLines(vi.mocked(console.log))).toEqual([
        "Imported 3 cookies, skipped 1 (a.test)",
      ]);
      vi.mocked(console.log).mockClear();
      await runCommand(
        [
          "browser",
          "import-cookies",
          ...instanceFlags,
          "--from",
          sourceId,
          "--profile",
          "Default",
        ],
        (program) => registerBrowserCommands(program, () => "http://server"),
      ).catch((error: unknown) => error);
      expect(collectLogLines(vi.mocked(console.log))).toEqual([]);
      expect(console.error).toHaveBeenCalledWith(
        "Error: Import failed: Quit the browser first so its cookie database can be read.",
      );
      expect(process.exit).toHaveBeenCalledWith(1);
    },
  );
});

describe("pult browser logins", () => {
  setupCommandOutputTestEnvironment();
  const instanceFlags = [
    "--host",
    "host",
    "--instance",
    "instance",
    "--generation",
    "generation",
  ];
  const instance = {
    hostId: "host",
    instanceId: "instance",
    generation: "generation",
  };
  const origin = "https://ci.example.test";
  const run = (args: string[]) =>
    runCommand(["browser", "logins", ...args, ...instanceFlags], (program) =>
      registerBrowserCommands(program, () => "http://server"),
    );
  const printed = () => collectLogLines(vi.mocked(console.log)).join("\n");

  it("показывает сайты и состояние", async () => {
    const result = {
      persistSessions: true,
      logins: [
        { origin, enabled: true, status: { state: "never" } },
        {
          origin: "https://wiki.example.test",
          enabled: false,
          status: { state: "needs-user", at: 1, reason: "rejected" },
        },
      ],
    };
    stubServerApi({
      "v1.desktop-browsers.logins.$post": vi.fn(async () => result),
    });
    await run(["list"]);
    expect(printed()).toBe(
      "https://ci.example.test  enabled  never\nhttps://wiki.example.test  disabled  needs-user (rejected)",
    );
    vi.mocked(console.log).mockClear();
    await run(["list", "--json"]);
    expect(JSON.parse(printed())).toEqual(result);
  });

  it("приводит адрес к origin и сообщает об успешном входе", async () => {
    const signIn = vi.fn(async () => ({ result: "signed-in" }));
    stubServerApi({ "v1.desktop-browsers.sign-in.$post": signIn });
    await run(["sign-in", `${origin}/login?next=%2F`]);
    expect(signIn).toHaveBeenCalledWith({ json: { ...instance, origin } });
    expect(printed()).toBe(`Signed in to ${origin}`);
    expect(process.exit).not.toHaveBeenCalled();
  });

  it("при needs-user завершается с кодом 1, печатает result и не открывает форму", async () => {
    const open = vi.fn();
    stubServerApi({
      "v1.desktop-browsers.sign-in.$post": vi.fn(async () => ({
        result: "needs-user",
      })),
      "v1.desktop-browsers.open-login-form.$post": open,
    });
    await run(["sign-in", origin, "--json"]).catch((error: unknown) => error);
    expect(JSON.parse(printed())).toEqual({ result: "needs-user" });
    expect(open).not.toHaveBeenCalled();
    expect(process.exit).toHaveBeenCalledWith(1);
  });

  it.each([
    [
      true,
      async () => ({ ok: true, progress: "complete" }),
      "The sign-in form is open in the Pult window",
    ],
    [
      false,
      async () => {
        throw new Error("unavailable");
      },
      `pult browser logins add ${origin}`,
    ],
  ])(
    "для несохранённого сайта открывает форму (%s) и завершается с кодом 1",
    async (formOpened, respond, hint) => {
      const open = vi.fn(respond);
      stubServerApi({
        "v1.desktop-browsers.sign-in.$post": vi.fn(async () => ({
          result: "not-saved",
        })),
        "v1.desktop-browsers.open-login-form.$post": open,
      });
      const args = ["sign-in", `${origin}/login`];
      await run([...args, "--json"]).catch((error: unknown) => error);
      expect(JSON.parse(printed())).toEqual({
        result: "not-saved",
        formOpened,
      });
      expect(open).toHaveBeenCalledWith({
        json: { ...instance, loginUrl: `${origin}/login` },
      });
      expect(process.exit).toHaveBeenCalledWith(1);
      await run(args).catch((error: unknown) => error);
      expect(collectLogLines(vi.mocked(console.error)).join("\n")).toContain(
        hint,
      );
    },
  );

  it("при needs-user называет и другие причины и отправляет к списку", async () => {
    stubServerApi({
      "v1.desktop-browsers.sign-in.$post": vi.fn(async () => ({
        result: "needs-user",
      })),
    });
    await run(["sign-in", origin]).catch((error: unknown) => error);
    const printedErrors = collectLogLines(vi.mocked(console.error)).join("\n");
    expect(printedErrors).toContain(
      `Could not sign in to ${origin}. The site needs the user, does not open, or has automatic sign-in turned off.`,
    );
    expect(printedErrors).toContain("pult browser logins list");
  });

  it.each(["enable", "disable", "remove"])(
    "%s меняет запись и отличает неизвестный сайт",
    async (action) => {
      const update = vi
        .fn()
        .mockResolvedValueOnce({ updated: true })
        .mockResolvedValueOnce({ updated: false });
      stubServerApi({ "v1.desktop-browsers.update-login.$post": update });
      await run([action, `${origin}/x`]);
      expect(update).toHaveBeenCalledWith({
        json: { ...instance, origin, action },
      });
      expect(process.exit).not.toHaveBeenCalled();
      await run([action, origin]).catch((error: unknown) => error);
      expect(console.error).toHaveBeenCalledWith(
        `Error: No saved sign-in for ${origin}`,
      );
      expect(process.exit).toHaveBeenCalledWith(1);
    },
  );

  it("add открывает форму с адресом и без него", async () => {
    const open = vi.fn(async () => ({ ok: true, progress: "complete" }));
    stubServerApi({ "v1.desktop-browsers.open-login-form.$post": open });
    await run(["add", `${origin}/login`]);
    await run(["add"]);
    expect(open.mock.calls).toEqual([
      [{ json: { ...instance, loginUrl: `${origin}/login` } }],
      [{ json: { ...instance, loginUrl: null } }],
    ]);
  });

  it.each([
    ["add", "https://user:fixture-password@ci.example.test"],
    ["sign-in", "https://user:fixture-password@ci.example.test"],
    ["add", origin, "fixture-password"],
    ["add", origin, "--password", "fixture-password"],
  ])("%s не принимает пароль: %s", async (...args) => {
    const request = vi.fn();
    stubServerApi({
      "v1.desktop-browsers.open-login-form.$post": request,
      "v1.desktop-browsers.sign-in.$post": request,
    });
    await run(args).catch(() => undefined);
    expect(process.exit).toHaveBeenCalledWith(1);
    expect(request).not.toHaveBeenCalled();
    expect(
      JSON.stringify([
        collectLogPayloads(vi.mocked(console.log)),
        collectLogPayloads(vi.mocked(console.error)),
      ]),
    ).not.toContain("fixture-password");
  });
});
