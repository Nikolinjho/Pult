import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KeychainError,
  type KeychainStore,
} from "../src/browser-logins/keychain.js";
import {
  createLoginStore,
  type SaveLoginInput,
} from "../src/browser-logins/login-store.js";

const input: SaveLoginInput = {
  loginUrl: "https://ci.example.test/login",
  allowHttp: false,
  username: "robin",
  password: "s3cret",
};

const otherInput: SaveLoginInput = {
  ...input,
  loginUrl: "https://wiki.example.test/signin",
};

function fakeKeychain() {
  const items = new Map<string, string>();
  const failing = new Set<"write" | "read-back" | "remove">();
  const keychain: KeychainStore = {
    async read(service, account) {
      return items.get(`${service}/${account}`) ?? null;
    },
    async write(service, account, secret) {
      if (failing.has("write")) throw new KeychainError("write failed");
      items.set(`${service}/${account}`, secret);
      if (failing.has("read-back")) throw new KeychainError("read-back failed");
    },
    async remove(service, account) {
      if (failing.has("remove")) throw new KeychainError("removal failed");
      items.delete(`${service}/${account}`);
    },
  };
  return { keychain, items, failing };
}

describe("список сохранённых сайтов", () => {
  let directory: string;
  let file: string;
  let fake: ReturnType<typeof fakeKeychain>;
  let log: ReturnType<typeof vi.fn<(message: string) => void>>;

  const open = () => createLoginStore({ file, keychain: fake.keychain, log });

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "pult-logins-"));
    file = join(directory, "browser-logins.json");
    fake = fakeKeychain();
    log = vi.fn<(message: string) => void>();
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("хранит логин и пароль только в Keychain, а файл закрывает правами 0600", async () => {
    const store = await open();
    const saved = await store.save(input);

    expect(await readFile(file, "utf8")).not.toMatch(/robin|s3cret/);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect([...fake.items.keys()]).toEqual([`Pult Browser Login/${saved.id}`]);
    expect(await store.credentials(saved.id)).toEqual({
      username: "robin",
      password: "s3cret",
    });
    expect(saved).toMatchObject({
      origin: "https://ci.example.test",
      loginUrl: "https://ci.example.test/login",
      allowHttp: false,
      enabled: true,
      status: { state: "never" },
    });
  });

  it("читает сохранённое после повторного открытия", async () => {
    const store = await open();
    const saved = await store.save(input);
    await store.setStatus(saved.id, { state: "signed-in", at: 5 });
    await store.setPersistSessions(false);

    const reopened = await open();

    expect(reopened.list()).toEqual(store.list());
    expect(reopened.persistSessions()).toBe(false);
  });

  it("по умолчанию сохраняет сессии", async () => {
    expect((await open()).persistSessions()).toBe(true);
  });

  it("отклоняет http без allowHttp и принимает с ним", async () => {
    const store = await open();
    const loginUrl = "http://ci.example.test:8080/login";

    await expect(store.save({ ...input, loginUrl })).rejects.toThrow();
    expect(store.list()).toEqual([]);
    expect(fake.items.size).toBe(0);

    const saved = await store.save({ ...input, loginUrl, allowHttp: true });
    expect(saved.origin).toBe("http://ci.example.test:8080");
  });

  it.each([
    "https://robin@ci.example.test/login",
    "https://:s3cret@ci.example.test/login",
    "ftp://ci.example.test/login",
    "robin:s3cret",
    "не адрес",
  ])("отклоняет адрес %s и не повторяет его в ошибке", async (loginUrl) => {
    const store = await open();

    const error = await store
      .save({ ...input, loginUrl, allowHttp: true })
      .catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toMatch(/robin|s3cret|example/);
    expect(fake.items.size).toBe(0);
  });

  it("держит одну запись на origin, сохраняя id и сбрасывая состояние", async () => {
    const store = await open();
    const first = await store.save(input);
    await store.setStatus(first.id, {
      state: "needs-user",
      at: 1,
      reason: "rejected",
    });

    const second = await store.save({
      ...input,
      loginUrl: "https://ci.example.test/session/new",
      password: "n3w",
    });

    expect(second.id).toBe(first.id);
    expect(store.list()).toEqual([second]);
    expect(second.status).toEqual({ state: "never" });
    expect(await store.credentials(first.id)).toEqual({
      username: "robin",
      password: "n3w",
    });
  });

  it("находит сайт только по точному origin", async () => {
    const store = await open();
    const saved = await store.save(input);

    expect(store.findByOrigin("https://ci.example.test")).toEqual(saved);
    expect(store.findByOrigin("https://ci.example.test:8443")).toBeNull();
    expect(store.findByOrigin("http://ci.example.test")).toBeNull();
  });

  it("не даёт изменить список через возвращённые объекты", async () => {
    const store = await open();
    const saved = await store.save(input);
    const listed = store.list();
    const found = store.findByOrigin(saved.origin);

    saved.enabled = false;
    listed[0]!.status = { state: "signed-in", at: 1 };
    found!.origin = "https://wiki.example.test";

    expect(store.list()[0]).toMatchObject({
      origin: "https://ci.example.test",
      enabled: true,
      status: { state: "never" },
    });
  });

  it("не снимает остановку после отказа при повторном включении", async () => {
    const store = await open();
    const { id } = await store.save(input);

    await store.setStatus(id, {
      state: "needs-user",
      at: 1,
      reason: "rejected",
    });
    await store.setEnabled(id, false);
    await store.setEnabled(id, true);

    expect(store.list()[0]).toMatchObject({
      enabled: true,
      status: { state: "needs-user", at: 1, reason: "rejected" },
    });
  });

  it("удаляет сайт вместе с записью Keychain", async () => {
    const store = await open();
    const removed = await store.save(input);
    const kept = await store.save(otherInput);

    await store.remove(removed.id);

    expect(store.list()).toEqual([kept]);
    expect([...fake.items.keys()]).toEqual([`Pult Browser Login/${kept.id}`]);
    expect((await open()).list()).toEqual([kept]);
    expect(await store.credentials(removed.id)).toBeNull();
  });

  it("оставляет сайт, если Keychain не удалил запись", async () => {
    const store = await open();
    const saved = await store.save(input);
    fake.failing.add("remove");

    await expect(store.remove(saved.id)).rejects.toThrow(KeychainError);

    expect(store.list()).toEqual([saved]);
    expect((await open()).list()).toEqual([saved]);
  });

  it("не меняет список и файл, если Keychain не записал пароль", async () => {
    const store = await open();
    await store.save(input);
    const before = await readFile(file, "utf8");
    const listed = store.list();
    const listener = vi.fn();
    store.subscribe(listener);
    fake.failing.add("write");

    await expect(store.save(otherInput)).rejects.toThrow(KeychainError);

    expect(store.list()).toEqual(listed);
    expect(await readFile(file, "utf8")).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it.each(["rejected", "keychain"] as const)(
    "держит остановку в памяти, даже если файл не записался: %s",
    async (reason) => {
      const store = await open();
      const { id } = await store.save(input);
      const listener = vi.fn();
      store.subscribe(listener);
      await rm(file);
      await mkdir(file);

      await expect(
        store.setStatus(id, { state: "needs-user", at: 1, reason }),
      ).rejects.toThrow();

      expect(store.list()[0]?.status).toEqual({
        state: "needs-user",
        at: 1,
        reason,
      });
      expect(listener).toHaveBeenCalledOnce();

      await rm(file, { recursive: true });
      await store.setPersistSessions(false);
      expect((await open()).list()[0]?.status.state).toBe("needs-user");
    },
  );

  it("записывает остановку в файл, даже если подписчик бросил исключение", async () => {
    const store = await open();
    const { id } = await store.save(input);
    store.subscribe(() => {
      throw new Error("listener failed");
    });

    await expect(
      store.setStatus(id, { state: "needs-user", at: 1, reason: "rejected" }),
    ).rejects.toThrow("listener failed");

    expect((await open()).list()[0]?.status.state).toBe("needs-user");
  });

  it("не снимает остановку, если файл не записался", async () => {
    const store = await open();
    const { id } = await store.save(input);
    await store.setStatus(id, {
      state: "needs-user",
      at: 1,
      reason: "rejected",
    });
    await rm(file);
    await mkdir(file);

    await expect(
      store.setStatus(id, { state: "signed-in", at: 2 }),
    ).rejects.toThrow();
    await expect(store.save(input)).rejects.toThrow();

    expect(store.list()[0]?.status.state).toBe("needs-user");
    expect([...fake.items.keys()]).toEqual([`Pult Browser Login/${id}`]);
  });

  it.each(["read-back", "file"] as const)(
    "не оставляет в Keychain пароль нового сайта при сбое: %s",
    async (failure) => {
      const store = await open();
      if (failure === "file") await mkdir(file);
      else fake.failing.add(failure);

      await expect(store.save(input)).rejects.toThrow(
        failure === "file" ? /EISDIR|ENOTDIR|ENOTEMPTY/ : "read-back failed",
      );

      expect(fake.items.size).toBe(0);
      expect(store.list()).toEqual([]);
    },
  );

  it("отдаёт исходную ошибку, если лишнюю запись Keychain не удалить", async () => {
    const store = await open();
    fake.failing.add("read-back").add("remove");

    await expect(store.save(input)).rejects.toThrow("read-back failed");

    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).not.toMatch(/robin|s3cret|example/);
  });

  it("не удаляет пароль сохранённого сайта из-за ошибки подписчика", async () => {
    const store = await open();
    store.subscribe(() => {
      throw new Error("listener failed");
    });

    await expect(store.save(input)).rejects.toThrow("listener failed");

    expect(store.list()).toHaveLength(1);
    expect(fake.items.size).toBe(1);
  });

  it("не меняет список, если файл не записался, и принимает следующие изменения", async () => {
    const store = await open();
    await mkdir(file);

    await expect(store.save(input)).rejects.toThrow();
    expect(store.list()).toEqual([]);
    expect(await readdir(directory)).toEqual(["browser-logins.json"]);

    await rm(file, { recursive: true });
    await store.save(otherInput);
    expect((await open()).list()).toHaveLength(1);
  });

  it("не теряет изменения при параллельных вызовах", async () => {
    const store = await open();

    const [first] = await Promise.all([
      store.save(input),
      store.save(otherInput),
      store.setPersistSessions(false),
    ]);
    await Promise.all([
      store.setEnabled(first.id, false),
      store.setStatus(first.id, { state: "signed-in", at: 2 }),
    ]);

    const reopened = await open();
    expect(reopened.list()).toHaveLength(2);
    expect(reopened.persistSessions()).toBe(false);
    expect(reopened.findByOrigin(first.origin)).toMatchObject({
      enabled: false,
      status: { state: "signed-in", at: 2 },
    });
  });

  it("сообщает об изменениях и перестаёт после отписки", async () => {
    const store = await open();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const { id } = await store.save(input);
    await store.setEnabled(id, false);
    await store.setStatus(id, { state: "signed-in", at: 3 });
    await store.setPersistSessions(false);
    await store.remove(id);
    expect(listener).toHaveBeenCalledTimes(5);

    unsubscribe();
    await store.save(input);
    expect(listener).toHaveBeenCalledTimes(5);
  });

  it("молча пропускает неизвестный id", async () => {
    const store = await open();
    const listener = vi.fn();
    store.subscribe(listener);

    await store.setEnabled("missing", false);
    await store.setStatus("missing", { state: "signed-in", at: 1 });
    await store.remove("missing");

    expect(listener).not.toHaveBeenCalled();
    expect(await readdir(directory)).toEqual([]);
    expect(await store.credentials("missing")).toBeNull();
  });

  it("не отдаёт повреждённую запись Keychain и не пишет её в журнал", async () => {
    const store = await open();
    const { id } = await store.save(input);
    fake.items.set(`Pult Browser Login/${id}`, "robin:s3cret");

    expect(await store.credentials(id)).toBeNull();
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).not.toMatch(/robin|s3cret|example/);
  });

  it.each([
    ["не JSON", "{robin s3cret"],
    ["чужая схема", JSON.stringify({ version: 2, logins: [] })],
  ])(
    "переименовывает повреждённый файл в .broken: %s",
    async (_name, contents) => {
      await writeFile(file, contents);

      const store = await open();

      expect(store.list()).toEqual([]);
      expect(store.persistSessions()).toBe(true);
      expect(await readdir(directory)).toEqual(["browser-logins.json.broken"]);
      expect(await readFile(`${file}.broken`, "utf8")).toBe(contents);
      expect(log).toHaveBeenCalledOnce();
      expect(log.mock.calls[0]?.[0]).not.toMatch(/robin|s3cret/);

      await store.save(input);
      expect((await open()).list()).toHaveLength(1);
    },
  );

  it("не пишет результат прежней попытки в заново сохранённую запись", async () => {
    const store = await open();
    const { id } = await store.save(input);
    const revision = store.revision(id) ?? -1;
    const saving = store.save(input);
    await store.setStatus(
      id,
      { state: "needs-user", at: 1, reason: "rejected" },
      { revision },
    );
    await saving;

    expect(store.list()[0]?.status).toEqual({ state: "never" });
    await store.remove(id);
    expect(store.revision(id)).toBeNull();
  });
});
