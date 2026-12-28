import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KeychainError,
  type KeychainStore,
} from "../src/browser-logins/keychain.js";
import {
  createSessionCookieStore,
  settleWithin,
} from "../src/browser-logins/session-cookies.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEY_ITEM = "Pult Browser Sessions/session-key";

type FakeCookie = Electron.Cookie & { partitionKey?: string };

function cookie(change: Partial<FakeCookie> = {}): FakeCookie {
  return {
    name: "sid",
    value: "plain-secret-value",
    domain: "ci.example.test",
    hostOnly: true,
    path: "/",
    secure: true,
    httpOnly: true,
    session: true,
    sameSite: "lax",
    ...change,
  };
}

function fakeCookies(initial: FakeCookie[] = []) {
  const emitter = new EventEmitter();
  const id = (item: Electron.Cookie) =>
    [item.domain, item.path, item.name].join("|");
  const jar = new Map(initial.map((item) => [id(item), item]));
  const setCalls: Electron.CookiesSetDetails[] = [];
  const rejected = new Set<string>();
  let beforeGet = async () => {};
  let beforeSet = async () => {};
  const put = (item: FakeCookie) => {
    jar.set(id(item), item);
    emitter.emit("changed", {}, item, "inserted", false);
  };
  const cookies = {
    async get(filter: Electron.CookiesGetFilter) {
      await beforeGet();
      return [...jar.values()].filter(
        (item) =>
          filter.session === undefined || item.session === filter.session,
      );
    },
    async set(details: Electron.CookiesSetDetails) {
      await beforeSet();
      setCalls.push(details);
      if (rejected.has(details.name ?? ""))
        throw new Error(`Rejected ${details.name}=${details.value}`);
      put({
        name: details.name ?? "",
        value: details.value ?? "",
        domain: details.domain ?? new URL(details.url).hostname,
        hostOnly: details.domain === undefined,
        path: details.path,
        secure: details.secure,
        httpOnly: details.httpOnly,
        sameSite: details.sameSite ?? "lax",
        session: details.expirationDate === undefined,
      });
    },
    on: emitter.on.bind(emitter),
    off: emitter.off.bind(emitter),
  } as unknown as Pick<Electron.Cookies, "get" | "set" | "on" | "off">;
  return {
    cookies,
    setCalls,
    rejected,
    put,
    list: () => [...jar.values()],
    remove(item: FakeCookie) {
      jar.delete(id(item));
      emitter.emit("changed", {}, item, "explicit", true);
    },
    onGet(hook: () => Promise<void>) {
      beforeGet = hook;
    },
    onSet(hook: () => Promise<void>) {
      beforeSet = hook;
    },
  };
}

function fakeKeychain() {
  const items = new Map<string, string>();
  const state = { locked: false, calls: 0, writes: 0 };
  const guard = () => {
    state.calls += 1;
    if (state.locked) throw new KeychainError("Keychain read did not finish");
  };
  const keychain: KeychainStore = {
    async read(service, account) {
      guard();
      return items.get(`${service}/${account}`) ?? null;
    },
    async write(service, account, secret) {
      guard();
      state.writes += 1;
      items.set(`${service}/${account}`, secret);
    },
    async remove(service, account) {
      items.delete(`${service}/${account}`);
    },
  };
  return { keychain, items, state };
}

function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe("сохранение сессий браузера", () => {
  let directory: string;
  let file: string;
  let time: number;
  let vault: ReturnType<typeof fakeKeychain>;
  let messages: string[];

  const open = (
    jar: ReturnType<typeof fakeCookies>,
    options: { enabled?: boolean } = {},
  ) =>
    createSessionCookieStore({
      cookies: jar.cookies,
      file,
      keychain: vault.keychain,
      enabled: options.enabled ?? true,
      now: () => time,
      log: (message) => messages.push(message),
    });

  async function saveSnapshot(items: FakeCookie[]): Promise<void> {
    const store = open(fakeCookies(items));
    await store.restore();
    store.start();
    await store.flush();
    store.dispose();
  }

  async function restoreInto(jar = fakeCookies()) {
    const store = open(jar);
    const result = await store.restore();
    return { jar, store, result };
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "pult-sessions-test-"));
    file = join(directory, "browser-sessions.json");
    time = 1_800_000_000_000;
    vault = fakeKeychain();
    messages = [];
  });

  afterEach(async () => {
    vi.useRealTimers();
    await rm(directory, { recursive: true, force: true });
  });

  it("возвращает сессионную cookie без срока годности и с прежними признаками", async () => {
    const domainCookie = cookie({
      name: "sso",
      domain: ".example.test",
      hostOnly: false,
      path: "/app",
      secure: false,
      httpOnly: false,
      sameSite: "unspecified",
    });
    await saveSnapshot([cookie(), domainCookie]);

    const { jar, result } = await restoreInto();

    expect(result).toEqual({ restored: 2, skipped: 0 });
    expect(jar.list()).toEqual([cookie(), domainCookie]);
  });

  it("восстанавливает host-only cookie без domain", async () => {
    await saveSnapshot([cookie()]);

    const { jar } = await restoreInto();

    expect(jar.setCalls).toHaveLength(1);
    expect(jar.setCalls[0]).not.toHaveProperty("domain");
    expect(jar.setCalls[0]).not.toHaveProperty("expirationDate");
    expect(jar.setCalls[0]?.url).toBe("https://ci.example.test/");
  });

  it("не сохраняет cookies со сроком годности", async () => {
    await saveSnapshot([cookie({ session: false, expirationDate: 2e9 })]);

    const { result } = await restoreInto();

    expect(result).toEqual({ restored: 0, skipped: 0 });
  });

  it("не возвращает cookie, удалённую во время работы", async () => {
    await saveSnapshot([cookie(), cookie({ name: "theme" })]);
    const { jar, store } = await restoreInto();
    store.start();
    jar.remove(cookie());
    await store.flush();

    const next = await restoreInto();

    expect(next.jar.list().map((item) => item.name)).toEqual(["theme"]);
  });

  it("не хранит имя и значение cookie в открытом виде и закрывает файл от других", async () => {
    await saveSnapshot([cookie()]);

    const text = await readFile(file, "utf8");

    expect(text).not.toContain("plain-secret-value");
    expect(text).not.toContain("ci.example.test");
    expect(Object.keys(JSON.parse(text)).sort()).toEqual([
      "data",
      "iv",
      "tag",
      "version",
    ]);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it("шифрует каждую запись с новым IV", async () => {
    await saveSnapshot([cookie()]);
    const first = JSON.parse(await readFile(file, "utf8"));
    await saveSnapshot([cookie()]);
    const second = JSON.parse(await readFile(file, "utf8"));

    expect(second.iv).not.toBe(first.iv);
    expect(vault.state.writes).toBe(1);
  });

  it("восстанавливает снимок возрастом ровно 14 дней и пропускает более старый", async () => {
    await saveSnapshot([cookie()]);
    time += 14 * DAY_MS;
    expect((await restoreInto()).result.restored).toBe(1);

    time += 1;
    expect((await restoreInto()).result).toEqual({ restored: 0, skipped: 0 });
  });

  it.each([
    ["обрывок JSON", async () => writeFile(file, '{"version":1,"iv":"plain')],
    ["чужой формат", async () => writeFile(file, '{"version":2}')],
    [
      "изменённые данные",
      async () => {
        const saved = JSON.parse(await readFile(file, "utf8"));
        const data = Buffer.from(saved.data, "base64");
        data[0] = (data[0] ?? 0) ^ 1;
        await writeFile(
          file,
          JSON.stringify({ ...saved, data: data.toString("base64") }),
        );
      },
    ],
    [
      "чужой ключ",
      async () => {
        vault.items.set(KEY_ITEM, Buffer.alloc(32, 7).toString("base64"));
      },
    ],
    ["пропавший ключ", async () => vault.items.clear()],
  ])("запускается и сохраняет заново: %s", async (_name, damage) => {
    await saveSnapshot([cookie()]);
    await damage();

    const { jar, store, result } = await restoreInto();
    expect(result).toEqual({ restored: 0, skipped: 0 });
    expect(messages).toHaveLength(1);

    store.start();
    jar.put(cookie({ name: "fresh" }));
    await store.flush();

    const next = await restoreInto();
    expect(next.jar.list().map((item) => item.name)).toEqual(["fresh"]);
  });

  it("оставляет прежний снимок, если Keychain недоступен при запуске", async () => {
    await saveSnapshot([cookie()]);
    const before = await readFile(file, "utf8");
    vault.state.locked = true;
    const { jar, store, result } = await restoreInto();
    expect(result).toEqual({ restored: 0, skipped: 0 });

    store.start();
    jar.put(cookie({ name: "fresh" }));
    await store.flush();
    vault.state.locked = false;
    await store.flush();

    expect(await readFile(file, "utf8")).toBe(before);
    expect(vault.state.writes).toBe(1);
    expect((await restoreInto()).result.restored).toBe(1);
  });

  it("не заменяет повреждённый ключ в Keychain и не трогает снимок", async () => {
    await saveSnapshot([cookie()]);
    const before = await readFile(file, "utf8");
    vault.items.set(KEY_ITEM, "short");

    const { store } = await restoreInto();
    store.start();
    await store.flush();

    expect(vault.items.get(KEY_ITEM)).toBe("short");
    expect(await readFile(file, "utf8")).toBe(before);
  });

  it("не пишет снимок до завершения восстановления", async () => {
    await saveSnapshot([cookie(), cookie({ name: "theme" })]);
    const before = await readFile(file, "utf8");
    const jar = fakeCookies();
    const { opened, open: release } = gate();
    jar.onSet(() => opened);
    const store = open(jar);
    const restoring = store.restore().then(() => store.start());

    jar.put(cookie({ name: "fresh" }));
    await store.flush();
    expect(await readFile(file, "utf8")).toBe(before);

    release();
    await restoring;
    await store.flush();
    const next = await restoreInto();
    expect(
      next.jar
        .list()
        .map((item) => item.name)
        .sort(),
    ).toEqual(["fresh", "sid", "theme"]);
  });

  it("не заменяет cookie, которая уже есть или изменилась во время восстановления", async () => {
    await saveSnapshot([
      cookie({ name: "first" }),
      cookie({ name: "present" }),
      cookie({ name: "late" }),
    ]);
    const jar = fakeCookies([cookie({ name: "present", value: "newer" })]);
    const { opened, open: release } = gate();
    const reached = gate();
    jar.onSet(async () => {
      reached.open();
      await opened;
    });
    const restoring = restoreInto(jar);
    await reached.opened;
    jar.put(cookie({ name: "late", value: "newer" }));
    release();

    expect((await restoring).result).toEqual({ restored: 1, skipped: 0 });
    expect(
      Object.fromEntries(jar.list().map((item) => [item.name, item.value])),
    ).toEqual({ first: "plain-secret-value", present: "newer", late: "newer" });
  });

  it("пропускает cookies с partitionKey и отклонённые, не раскрывая их в логе", async () => {
    await saveSnapshot([
      cookie(),
      cookie({ name: "widget", partitionKey: "https://portal.example.test" }),
      cookie({ name: "refused" }),
    ]);
    const jar = fakeCookies();
    jar.rejected.add("refused");

    const { result } = await restoreInto(jar);

    expect(result).toEqual({ restored: 1, skipped: 2 });
    expect(jar.list().map((item) => item.name)).toEqual(["sid"]);
    const log = messages.join("\n");
    expect(log).toContain("2");
    expect(log).not.toMatch(/refused|widget|plain-secret-value|example\.test/);
  });

  it("пишет через 2 секунды после первого изменения, даже если изменения не прекращаются", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const jar = fakeCookies();
    const { store } = await restoreInto(jar);
    store.start();
    await store.flush();
    let reads = 0;
    jar.onGet(async () => {
      reads += 1;
    });

    jar.put(cookie({ value: "a" }));
    await vi.advanceTimersByTimeAsync(1_000);
    jar.put(cookie({ value: "b" }));
    await vi.advanceTimersByTimeAsync(999);
    expect(reads).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toBe(1);
    await store.flush();
  });

  it("не запускает две записи одновременно", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const jar = fakeCookies();
    const { store } = await restoreInto(jar);
    store.start();
    await store.flush();
    const { opened, open: release } = gate();
    let reads = 0;
    jar.onGet(async () => {
      reads += 1;
      await opened;
    });

    jar.put(cookie({ value: "old" }));
    await vi.advanceTimersByTimeAsync(2_000);
    jar.put(cookie({ value: "new" }));
    const flushed = store.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toBe(1);
    release();
    await flushed;

    expect(reads).toBe(2);
    const next = await restoreInto();
    expect(next.jar.list()[0]?.value).toBe("new");
  });

  it("выключение удаляет снимок, включение сохраняет текущие сессии", async () => {
    const jar = fakeCookies([cookie()]);
    const { store } = await restoreInto(jar);
    store.start();
    const writing = store.flush();
    await store.setEnabled(false);
    await writing;
    await expect(stat(file)).rejects.toThrow("ENOENT");

    jar.put(cookie({ name: "other" }));
    await store.flush();
    await expect(stat(file)).rejects.toThrow("ENOENT");

    await store.setEnabled(true);
    expect((await restoreInto()).result.restored).toBe(2);
  });

  it("без сессионных cookies не обращается к Keychain и не пишет снимок", async () => {
    await saveSnapshot([cookie({ session: false, expirationDate: 2e9 })]);

    expect(vault.state.calls).toBe(0);
    expect(messages).toEqual([]);
    await expect(stat(file)).rejects.toThrow("ENOENT");
  });

  it("удаляет снимок, когда сессионных cookies не осталось", async () => {
    await saveSnapshot([cookie()]);
    const { jar, store } = await restoreInto();
    await writeFile(`${file}.tmp`, "unfinished");
    const calls = vault.state.calls;
    store.start();
    jar.remove(cookie());
    await store.flush();

    expect(vault.state.calls).toBe(calls);
    await expect(stat(file)).rejects.toThrow("ENOENT");
    await expect(stat(`${file}.tmp`)).rejects.toThrow("ENOENT");
  });

  it("не удаляет снимок без сессионных cookies, пока запись остановлена", async () => {
    await saveSnapshot([cookie()]);
    const before = await readFile(file, "utf8");
    vault.state.locked = true;
    const { store } = await restoreInto();
    store.start();
    await store.flush();

    expect(await readFile(file, "utf8")).toBe(before);
  });

  it("выключенное хранилище не читает снимок и не обращается к Keychain", async () => {
    await saveSnapshot([cookie()]);
    vault.state.locked = true;
    const store = open(fakeCookies(), { enabled: false });

    expect(await store.restore()).toEqual({ restored: 0, skipped: 0 });
    store.start();
    await store.flush();
    expect(messages).toEqual([]);
  });

  it("ожидание с пределом отпускает запуск, пока работа продолжается", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { opened, open: release } = gate();
    let settled = false;
    const waiting = settleWithin(opened, 10_000).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(settled).toBe(true);
    release();
    await settleWithin(opened, 10_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
