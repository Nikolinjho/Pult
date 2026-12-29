import { describe, expect, it } from "vitest";
import {
  createKeychainItems,
  type KeychainItem,
} from "../src/browser-logins/keychain-items.js";
import {
  KeychainError,
  type KeychainCommandRunner,
} from "../src/browser-logins/keychain.js";

interface FakeItem {
  kind: "generic" | "internet";
  service: string;
  account?: string;
  label?: string;
  protocol?: string;
  port?: string;
  password?: string;
}

function attributes(item: FakeItem): string {
  return [
    'keychain: "/fake/login.keychain-db"',
    "attributes:",
    `    0x00000007 <blob>=${item.label ?? `"${item.service}"`}`,
    `    "acct"<blob>=${item.account ?? '"robin"'}`,
    ...(item.kind === "internet"
      ? [
          `    "port"<uint32>=${item.port ?? "0x00000000 "}`,
          `    "ptcl"<uint32>=${item.protocol ?? "0x00000000 "}`,
          `    "srvr"<blob>="${item.service}"`,
        ]
      : [`    "svce"<blob>="${item.service}"`]),
  ].join("\n");
}

function fakeSecurity(items: FakeItem[]) {
  const calls: { args: readonly string[]; timeoutMs: number | undefined }[] =
    [];
  const run: KeychainCommandRunner = async (args, _stdin, timeoutMs) => {
    calls.push({ args, timeoutMs });
    const option = (name: string) =>
      args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
    const kind = args[0] === "find-internet-password" ? "internet" : "generic";
    const protocol = option("-r");
    const account = option("-a");
    const found = items.find(
      (item) =>
        item.kind === kind &&
        item.service === option("-s") &&
        (protocol === undefined || item.protocol === `"${protocol}"`) &&
        (account === undefined ||
          (item.account ?? '"robin"') === `"${account}"`),
    );
    if (!found) return { exitCode: 44, stdout: "", stderr: "not found" };
    return {
      exitCode: 0,
      stdout: attributes(found),
      stderr: args.includes("-g") ? `password: ${found.password ?? ""}\n` : "",
    };
  };
  return { calls, items: createKeychainItems({ run }) };
}

const site = new URL("https://ci.example.test/login");
const item: KeychainItem = {
  kind: "generic",
  service: "ci.example.test",
  name: "ci.example.test",
  username: "robin",
};

describe("поиск чужой записи Keychain", () => {
  it.each([
    "ci.example.test",
    "https://ci.example.test",
    "https://ci.example.test/",
  ])("находит запись с именем %s и не запрашивает пароль", async (service) => {
    const { calls, items } = fakeSecurity([{ kind: "generic", service }]);

    expect(await items.find(site)).toEqual({ ...item, service, name: service });
    for (const { args } of calls) {
      expect(args).not.toContain("-g");
      expect(args).not.toContain("-w");
    }
  });

  it("находит пароль сайта и показывает его имя из «Связки ключей»", async () => {
    const { items } = fakeSecurity([
      {
        kind: "internet",
        service: "ci.example.test",
        protocol: '"htps"',
        label: '"Сборки"',
        account: '0xD09FD191D182D180  "\\320\\237"',
      },
    ]);

    expect(await items.find(site)).toEqual({
      kind: "internet",
      service: "ci.example.test",
      name: "Сборки",
      username: "Пётр",
    });
  });

  it.each([
    ["другой сайт", { service: "example.test" }],
    ["поддомен", { service: "old.ci.example.test" }],
    ["другой протокол", { kind: "internet", protocol: '"smb "' }],
    [
      "другой порт",
      { kind: "internet", port: '0x000020FB  "\\000\\000 \\373"' },
    ],
  ] as const)("не предлагает запись: %s", async (_name, change) => {
    const { items } = fakeSecurity([
      { kind: "generic", service: "ci.example.test", ...change },
    ]);

    expect(await items.find(site)).toBeNull();
  });

  it("для адреса с портом сначала берёт запись с этим портом", async () => {
    const { items } = fakeSecurity([
      { kind: "generic", service: "ci.example.test" },
      { kind: "generic", service: "ci.example.test:8443", account: '"wren"' },
    ]);

    expect(
      await items.find(new URL("https://ci.example.test:8443/login")),
    ).toMatchObject({ username: "wren" });
  });

  it("оставляет логин пустым, когда его нет в записи", async () => {
    const { items } = fakeSecurity([
      { kind: "generic", service: "ci.example.test", account: "<NULL>" },
    ]);

    expect(await items.find(site)).toEqual({ ...item, username: "" });
  });

  it("считает сбой поиска отсутствием записи", async () => {
    const items = createKeychainItems({
      run: async () => ({ exitCode: null, stdout: "", stderr: "" }),
    });

    expect(await items.find(site)).toBeNull();
  });
});

describe("чтение пароля из чужой записи", () => {
  it.each([
    ['"s3cret"', "s3cret"],
    ['"0xAB cd"', "0xAB cd"],
    [
      '0x706C61696E2271756F74655C6261636B  "plain"quote\\134back"',
      'plain"quote\\back',
    ],
    ["0xD0BFD0B0D180D0BED0BBD18C ", "пароль"],
  ])("разбирает ответ %s", async (password, expected) => {
    const { items } = fakeSecurity([
      { kind: "generic", service: "ci.example.test", password },
    ]);

    expect(await items.readPassword(item)).toBe(expected);
  });

  it("ждёт ответа на системный запрос дольше обычной команды", async () => {
    const { calls, items } = fakeSecurity([
      { kind: "generic", service: "ci.example.test", password: '"s3cret"' },
    ]);
    await items.readPassword(item);

    expect(calls[0]?.args).toEqual([
      "find-generic-password",
      "-g",
      "-s",
      "ci.example.test",
      "-a",
      "robin",
    ]);
    expect(calls[0]?.timeoutMs).toBeGreaterThanOrEqual(60_000);
  });

  it.each([
    ["отказе", { exitCode: 128, stdout: "leak-out", stderr: "leak-err" }],
    ["таймауте", { exitCode: null, stdout: "leak-out", stderr: "leak-err" }],
    [
      "пустом пароле",
      { exitCode: 0, stdout: "leak-out", stderr: "password: " },
    ],
  ])(
    "при %s бросает KeychainError без данных команды",
    async (_name, reply) => {
      const items = createKeychainItems({ run: async () => reply });
      const error = await items
        .readPassword(item)
        .catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(KeychainError);
      expect(String(error)).not.toContain("leak");
    },
  );
});
