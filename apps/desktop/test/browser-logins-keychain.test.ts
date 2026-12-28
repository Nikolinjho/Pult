import { describe, expect, it } from "vitest";
import {
  createKeychainStore,
  KeychainError,
  type KeychainCommandRunner,
} from "../src/browser-logins/keychain.js";

const secret = `па"роль 'с' пробелами \\ 🔑`;

function hexOf(value: string): string {
  return Buffer.from(value, "utf8").toString("hex");
}

function base64Of(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

type Result = Awaited<ReturnType<KeychainCommandRunner>>;

function result(exitCode: number | null, stdout = "", stderr = ""): Result {
  return { exitCode, stdout, stderr };
}

function fakeSecurity() {
  const items = new Map<string, string>();
  const calls: { args: readonly string[]; stdin: string | null }[] = [];
  const run: KeychainCommandRunner = async (args, stdin) => {
    calls.push({ args, stdin });
    if (args[0] === "-i") {
      const match =
        /^add-generic-password -U -s "(.*)" -a "(.*)" -X (\w+)\n$/.exec(
          stdin ?? "",
        );
      if (!match) return result(1);
      items.set(
        `${match[1]}/${match[2]}`,
        Buffer.from(match[3] ?? "", "hex").toString("utf8"),
      );
      return result(0);
    }
    const key = `${args[args.indexOf("-s") + 1]}/${args[args.indexOf("-a") + 1]}`;
    const stored = items.get(key);
    if (stored === undefined) return result(44);
    if (args[0] === "delete-generic-password") {
      items.delete(key);
      return result(0);
    }
    return result(0, `${stored}\n`);
  };
  return { calls, items, run };
}

function fixedStore(outcome: Result) {
  return createKeychainStore({ run: async () => outcome });
}

describe("хранилище Keychain", () => {
  it("возвращает секрет без изменений и не передаёт его в аргументах", async () => {
    const { calls, run } = fakeSecurity();
    const store = createKeychainStore({ run });

    await store.write("Pult Test", "acc", secret);

    expect(calls[0]?.args).toEqual(["-i"]);
    expect(await store.read("Pult Test", "acc")).toBe(secret);
    const args = JSON.stringify(calls.map((call) => call.args));
    for (const form of [
      "роль",
      hexOf(secret),
      base64Of(secret),
      hexOf(base64Of(secret)),
    ]) {
      expect(args).not.toContain(form);
    }
  });

  it("возвращает null для отсутствующей записи", async () => {
    const store = createKeychainStore({ run: fakeSecurity().run });

    expect(await store.read("Pult Test", "missing")).toBeNull();
  });

  it("удаляет запись и не падает, когда записи нет", async () => {
    const store = createKeychainStore({ run: fakeSecurity().run });
    await store.write("Pult Test", "acc", secret);

    await store.remove("Pult Test", "acc");

    expect(await store.read("Pult Test", "acc")).toBeNull();
    await expect(store.remove("Pult Test", "acc")).resolves.toBeUndefined();
  });

  it.each([
    ["отказе в доступе", result(51, "", "User interaction is not allowed.")],
    ["таймауте", result(null)],
  ])("бросает KeychainError при %s", async (_name, outcome) => {
    const store = fixedStore(outcome);

    await expect(store.read("Pult Test", "acc")).rejects.toBeInstanceOf(
      KeychainError,
    );
    await expect(
      store.write("Pult Test", "acc", secret),
    ).rejects.toBeInstanceOf(KeychainError);
    await expect(store.remove("Pult Test", "acc")).rejects.toBeInstanceOf(
      KeychainError,
    );
  });

  it("замечает несохранённый секрет при нулевом коде выхода и не выводит данные команды", async () => {
    const store = fixedStore(result(0, "leak-stdout", "leak-stderr"));

    const error = await store
      .write("Pult Test", "acc", secret)
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(KeychainError);
    expect(String(error)).not.toMatch(/leak|роль/);
  });

  it("не запускает security, когда строка команды длиннее его буфера", async () => {
    const { calls, run } = fakeSecurity();
    const store = createKeychainStore({ run });

    await expect(
      store.write("Pult Test", "acc", "a".repeat(1600)),
    ).rejects.toBeInstanceOf(KeychainError);

    expect(calls).toEqual([]);
  });

  it("принимает секрет из 1024 латинских символов", async () => {
    const store = createKeychainStore({ run: fakeSecurity().run });
    const long = "a".repeat(1024);

    await store.write("Pult Test", "acc", long);

    expect(await store.read("Pult Test", "acc")).toBe(long);
  });

  it.each([
    ['Pult" -w "x', "acc"],
    ["Pult Test", "acc\ndelete-keychain"],
    ["Pult Test", ""],
  ])(
    "отклоняет небезопасные имя сервиса и учётной записи %j, %j",
    async (service, account) => {
      const { calls, run } = fakeSecurity();
      const store = createKeychainStore({ run });

      await expect(
        store.write(service, account, secret),
      ).rejects.toBeInstanceOf(KeychainError);
      await expect(store.read(service, account)).rejects.toBeInstanceOf(
        KeychainError,
      );
      await expect(store.remove(service, account)).rejects.toBeInstanceOf(
        KeychainError,
      );
      expect(calls).toEqual([]);
    },
  );
});
