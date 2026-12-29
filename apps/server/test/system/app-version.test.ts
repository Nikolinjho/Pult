import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createAppVersionService } from "../../src/services/system/app-version.js";
import {
  parseGithubRepository,
  readAppRepository,
  resolveAppRepository,
} from "../../src/services/system/app-repository.js";
import { testLogger } from "../helpers/test-app.js";

interface StubFetchOptions {
  body?: unknown;
  ok?: boolean;
  status?: number;
  headers?: Record<string, string>;
  throwError?: Error;
}

interface FetchCall {
  url: string;
  method: string;
  redirect?: RequestRedirect;
  signal: AbortSignal | null;
  accept: string | null;
}

const REPOSITORY = { owner: "example-owner", name: "example-app" };
const RELEASES_URL =
  "https://api.github.com/repos/example-owner/example-app/releases/latest";

function release(tag: string): { tag_name: string; html_url: string } {
  return {
    tag_name: tag,
    html_url: `https://github.com/example-owner/example-app/releases/tag/${tag}`,
  };
}

function createStubFetch(
  responses: StubFetchOptions[],
  calls: FetchCall[],
): typeof fetch {
  let index = 0;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.toString()
          : String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      redirect: init?.redirect,
      signal: init?.signal ?? null,
      accept: headers.get("accept"),
    });
    const response = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (response.throwError) {
      throw response.throwError;
    }
    return new Response(
      response.body === undefined ? "" : JSON.stringify(response.body),
      {
        status: response.status ?? 200,
        headers: { "content-type": "application/json", ...response.headers },
      },
    );
  }) as unknown as typeof fetch;
}

describe("канал RC", () => {
  const list = [
    { ...release("nightly"), draft: false, prerelease: true },
    { ...release("v0.9.0-rc.9"), draft: true, prerelease: true },
    { ...release("v0.8.0-beta.1"), draft: false, prerelease: true },
    { ...release("v0.7.0-rc.2"), draft: false, prerelease: true },
    { ...release("v0.7.0-rc.10"), draft: false, prerelease: true },
    { ...release("v0.6.1"), draft: false, prerelease: false },
  ];
  function setup(
    appVersion: string,
    responses: StubFetchOptions[],
    channel = { candidates: true },
  ) {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "desktop",
      config: { appVersion, isDevelopment: false },
      fetchImpl: createStubFetch(responses, calls),
      logger: testLogger,
      repository: REPOSITORY,
      includeCandidates: () => channel.candidates,
    });
    return { calls, channel, service };
  }

  it("предлагает старший RC и пропускает черновики и другие предварительные версии", async () => {
    const { service } = setup("0.6.1", [{ body: list }]);
    expect(await service.getSystemVersion()).toMatchObject({
      latestVersion: "0.7.0-rc.10",
      releaseUrl: release("v0.7.0-rc.10").html_url,
      updateAvailable: true,
    });
  });

  it("предлагает обычный релиз вместо RC той же версии", async () => {
    const { service } = setup("0.7.0-rc.10", [
      {
        body: [
          ...list,
          { ...release("v0.7.0"), draft: false, prerelease: false },
        ],
      },
    ]);
    expect(await service.getSystemVersion()).toMatchObject({
      latestVersion: "0.7.0",
      updateAvailable: true,
    });
  });

  it("после смены канала не берёт ответ прошлого канала из кеша", async () => {
    const { calls, channel, service } = setup(
      "0.6.1",
      [{ body: release("v0.6.1") }, { body: list }],
      { candidates: false },
    );
    expect((await service.getSystemVersion()).latestVersion).toBe("0.6.1");
    channel.candidates = true;
    expect((await service.getSystemVersion()).latestVersion).toBe(
      "0.7.0-rc.10",
    );
    expect(calls.map(({ url }) => url)).toEqual([
      RELEASES_URL,
      "https://api.github.com/repos/example-owner/example-app/releases?per_page=100",
    ]);
  });

  it("не предлагает понизить RC до обычного релиза, когда канал выключен или исчерпан лимит", async () => {
    const stable = setup("0.7.0-rc.2", [{ body: release("v0.6.1") }], {
      candidates: false,
    });
    expect((await stable.service.getSystemVersion()).updateAvailable).toBe(
      false,
    );
    const limited = setup("0.7.0-rc.2", [
      { status: 403, headers: { "x-ratelimit-remaining": "0" } },
      { status: 302, headers: { location: release("v0.6.1").html_url } },
    ]);
    expect(await limited.service.getSystemVersion()).toMatchObject({
      latestVersion: "0.6.1",
      updateAvailable: false,
    });
  });

  it("сообщает о неудачной проверке, если в списке нет подходящих релизов", async () => {
    const { service } = setup("0.6.1", [{ body: list.slice(0, 3) }]);
    expect((await service.getSystemVersion()).latestVersion).toBeNull();
  });
});

describe("createAppVersionService", () => {
  it.each(["source", "desktop", "npm", null] as const)(
    "сообщает вид установки %s независимо от сбоя запроса релизов",
    async (installKind) => {
      const service = createAppVersionService({
        sourceCommit: null,
        installKind,
        config: { appVersion: "0.0.5", isDevelopment: false },
        fetchImpl: createStubFetch([{ throwError: new Error("offline") }], []),
        logger: testLogger,
        repository: REPOSITORY,
      });
      expect((await service.getSystemVersion()).installKind).toBe(installKind);
    },
  );

  it("сообщает коммит сборки из исходников и проверяет релизы", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: "a".repeat(40),
      installKind: "source",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.6") }], calls),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.currentCommit).toBe("a".repeat(40));
    expect(response.latestVersion).toBe("0.0.6");
    expect(response.updateAvailable).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("не ходит за релизами в режиме разработки", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: true },
      fetchImpl: createStubFetch([{ body: release("v0.0.6") }], calls),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response).toEqual({
      currentCommit: null,
      currentVersion: "0.0.5",
      isDevelopment: true,
      latestVersion: null,
      installKind: "npm",
      source: "github",
      releaseUrl: null,
      updateAvailable: false,
      upgradeCommand: "",
    });
    expect(calls).toEqual([]);
  });

  it("для приложения на Mac возвращает страницу релиза без команды переключения ветки", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "desktop",
      config: { appVersion: "0.50.1", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.51.0") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    expect(await service.getSystemVersion()).toMatchObject({
      updateAvailable: true,
      upgradeCommand: "",
      releaseUrl:
        "https://github.com/example-owner/example-app/releases/tag/v0.51.0",
    });
  });

  it("находит обновление в последнем релизе GitHub и отдаёт ссылку на него", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.50.1", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.51.0") }], calls),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.source).toBe("github");
    expect(response.latestVersion).toBe("0.51.0");
    expect(response.updateAvailable).toBe(true);
    expect(response.releaseUrl).toBe(
      "https://github.com/example-owner/example-app/releases/tag/v0.51.0",
    );
    expect(response.upgradeCommand).toBe(
      "git fetch --tags && git checkout v0.51.0 && node scripts/reinstall-pult.mjs",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(RELEASES_URL);
    expect(calls[0]?.accept).toBe("application/vnd.github+json");
    expect(calls[0]?.signal).not.toBeNull();
  });

  it("принимает тег без префикса v", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.50.1", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("0.51.0") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBe("0.51.0");
    expect(response.updateAvailable).toBe(true);
  });

  it("не проверяет обновления без репозитория", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.50.1", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.51.0") }], calls),
      logger: testLogger,
      repository: null,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBeNull();
    expect(response.updateAvailable).toBe(false);
    expect(response.releaseUrl).toBeNull();
    expect(calls).toEqual([]);
  });

  it("сообщает, что обновления нет, при равных версиях", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.6", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.6") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBe("0.0.6");
    expect(response.updateAvailable).toBe(false);
  });

  it("сообщает, что обновления нет, когда локальная версия новее релиза", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "9.9.9", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.6") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBe("0.0.6");
    expect(response.updateAvailable).toBe(false);
  });

  it("возвращает latestVersion=null при сетевой ошибке без кэша", async () => {
    const warn = vi.fn();
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch(
        [{ throwError: new Error("network down") }],
        [],
      ),
      logger: { ...testLogger, warn },
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response).toEqual({
      currentCommit: null,
      currentVersion: "0.0.5",
      isDevelopment: false,
      latestVersion: null,
      installKind: "npm",
      source: "github",
      releaseUrl: null,
      updateAvailable: false,
      upgradeCommand: "",
    });
    expect(warn).toHaveBeenCalled();
  });

  it.each([
    [403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "120" }],
    [429, { "retry-after": "60" }],
  ] as const)(
    "при лимите %i проверяет тег релиза и возвращается к API после сброса",
    async (status, headers) => {
      const calls: FetchCall[] = [];
      let currentTime = 60_000;
      const service = createAppVersionService({
        sourceCommit: null,
        installKind: "desktop",
        config: { appVersion: "0.0.5", isDevelopment: false },
        fetchImpl: createStubFetch(
          [
            { status, headers },
            { status: 302, headers: { location: release("v0.0.6").html_url } },
            { status: 302, headers: { location: release("v0.0.7").html_url } },
            { body: release("v0.0.8") },
          ],
          calls,
        ),
        logger: testLogger,
        now: () => currentTime,
        repository: REPOSITORY,
      });
      const check = () => service.getSystemVersion({ forceRefresh: true });
      expect(await check()).toMatchObject({
        latestVersion: "0.0.6",
        updateAvailable: true,
        releaseUrl:
          "https://github.com/example-owner/example-app/releases/tag/v0.0.6",
      });
      expect(calls[1]).toMatchObject({
        url: "https://github.com/example-owner/example-app/releases/latest",
        method: "HEAD",
        redirect: "manual",
      });
      expect((await service.getSystemVersion()).latestVersion).toBe("0.0.6");
      currentTime = 119_999;
      expect((await check()).latestVersion).toBe("0.0.7");
      expect(calls[2]?.url).toBe(calls[1]?.url);
      currentTime = 120_000;
      expect((await check()).latestVersion).toBe("0.0.8");
      expect(calls[3]?.url).toBe(RELEASES_URL);
    },
  );

  it.each([
    "https://example.org/example-owner/example-app/releases/tag/v1.0.0",
    "https://github.com/example-owner/other/releases/tag/v1.0.0",
    release("v1.0.0-beta.1").html_url,
    release("nightly").html_url,
    release("v1.0.0?next=other").html_url,
  ])("не принимает неподходящую ссылку на релиз %s", async (location) => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "desktop",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch(
        [{ status: 429 }, { status: 302, headers: { location } }],
        calls,
      ),
      logger: testLogger,
      repository: REPOSITORY,
    });
    expect(await service.getSystemVersion()).toMatchObject({
      latestVersion: null,
      releaseUrl: null,
      updateAvailable: false,
    });
    expect(calls).toHaveLength(2);
  });

  it("не считает отказ в доступе без признаков лимита исчерпанием квоты", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "desktop",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch(
        [
          { status: 403, headers: { "x-ratelimit-remaining": "15" } },
          { status: 302, headers: { location: release("v0.0.6").html_url } },
        ],
        calls,
      ),
      logger: testLogger,
      repository: REPOSITORY,
    });
    expect((await service.getSystemVersion()).latestVersion).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("возвращает latestVersion=null на ответ 404", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ status: 404, body: {} }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBeNull();
    expect(response.updateAvailable).toBe(false);
    expect(response.releaseUrl).toBeNull();
  });

  it("возвращает latestVersion=null на неожиданный ответ", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: { unexpected: true } }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBeNull();
  });

  it("возвращает latestVersion=null на тег, который не semver", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("nightly-latest") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBeNull();
    expect(response.updateAvailable).toBe(false);
    expect(response.releaseUrl).toBeNull();
  });

  it("отдаёт latestVersion, но updateAvailable=false, если текущая версия не semver", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "totally-not-semver", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.6") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBe("0.0.6");
    expect(response.updateAvailable).toBe(false);
  });

  it("кэширует результат и не повторяет запрос в пределах TTL", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch(
        [{ body: release("v0.0.6") }, { body: release("v0.0.7") }],
        calls,
      ),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const first = await service.getSystemVersion();
    const second = await service.getSystemVersion();
    expect(first.latestVersion).toBe("0.0.6");
    expect(second.latestVersion).toBe("0.0.6");
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["desktop", 10],
    ["npm", 360],
  ] as const)(
    "обновляет информацию о релизе для %s через %i минут",
    async (installKind, minutes) => {
      const calls: FetchCall[] = [];
      let currentTime = 1_000;
      const service = createAppVersionService({
        sourceCommit: null,
        installKind,
        config: { appVersion: "0.0.5", isDevelopment: false },
        fetchImpl: createStubFetch(
          [{ body: release("v0.0.6") }, { body: release("v0.0.7") }],
          calls,
        ),
        logger: testLogger,
        now: () => currentTime,
        repository: REPOSITORY,
      });
      await service.getSystemVersion();
      currentTime += minutes * 60 * 1000 - 1;
      await service.getSystemVersion();
      expect(calls).toHaveLength(1);
      currentTime += 2;
      const refreshed = await service.getSystemVersion();
      expect(calls).toHaveLength(2);
      expect(refreshed.latestVersion).toBe("0.0.7");
    },
  );

  it("обходит кэш при принудительной проверке", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch(
        [{ body: release("v0.0.6") }, { body: release("v0.0.7") }],
        calls,
      ),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const first = await service.getSystemVersion();
    const second = await service.getSystemVersion({ forceRefresh: true });
    expect(first.latestVersion).toBe("0.0.6");
    expect(second.latestVersion).toBe("0.0.7");
    expect(calls).toHaveLength(2);
  });

  it("склеивает параллельные запросы", async () => {
    const calls: FetchCall[] = [];
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.6") }], calls),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const [first, second] = await Promise.all([
      service.getSystemVersion(),
      service.getSystemVersion(),
    ]);
    expect(first.latestVersion).toBe("0.0.6");
    expect(second.latestVersion).toBe("0.0.6");
    expect(calls).toHaveLength(1);
  });

  it("возвращает latestVersion=null после истечения TTL, если новый запрос упал", async () => {
    const calls: FetchCall[] = [];
    let currentTime = 1_000;
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      cacheTtlMs: 100,
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch(
        [{ body: release("v0.0.6") }, { throwError: new Error("down later") }],
        calls,
      ),
      logger: testLogger,
      now: () => currentTime,
      repository: REPOSITORY,
    });
    const first = await service.getSystemVersion();
    expect(first.latestVersion).toBe("0.0.6");
    currentTime += 1_000;
    const second = await service.getSystemVersion();
    expect(second.latestVersion).toBeNull();
    expect(second.updateAvailable).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it("считает опубликованный пререлиз обновлением для предшествующей стабильной версии", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.6-alpha.1") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBe("0.0.6-alpha.1");
    expect(response.updateAvailable).toBe(true);
  });

  it("не считает обновлением пререлиз ниже текущей стабильной версии", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.5-alpha.1") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBe("0.0.5-alpha.1");
    expect(response.updateAvailable).toBe(false);
  });

  it("игнорирует build metadata при сравнении равных версий", async () => {
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
      config: { appVersion: "0.0.5", isDevelopment: false },
      fetchImpl: createStubFetch([{ body: release("v0.0.5+build.1") }], []),
      logger: testLogger,
      repository: REPOSITORY,
    });
    const response = await service.getSystemVersion();
    expect(response.latestVersion).toBe("0.0.5+build.1");
    expect(response.updateAvailable).toBe(false);
  });
});

describe("parseGithubRepository", () => {
  it.each([
    ["https://github.com/example-owner/example-app", "example-app"],
    ["https://github.com/example-owner/example-app.git", "example-app"],
    ["git+https://github.com/example-owner/example-app.git", "example-app"],
    ["https://github.com/example-owner/example-app/", "example-app"],
  ])("разбирает %s", (url, name) => {
    expect(parseGithubRepository(url)).toEqual({
      owner: "example-owner",
      name,
    });
  });

  it.each([
    "",
    "not a url",
    "https://gitlab.com/example-owner/example-app.git",
    "git@github.com:example-owner/example-app.git",
    "https://github.com/example-owner",
    "http://github.com/example-owner/example-app",
  ])("отклоняет %s", (url) => {
    expect(parseGithubRepository(url)).toBeNull();
  });
});

describe("readAppRepository", () => {
  it("читает репозиторий из repository.url пакета приложения", () => {
    const dir = mkdtempSync(join(tmpdir(), "app-repository-"));
    try {
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({
          name: "pult-app",
          repository: {
            type: "git",
            url: "git+https://github.com/example-owner/example-app.git",
          },
        }),
      );
      expect(readAppRepository(dir)).toEqual({
        owner: "example-owner",
        name: "example-app",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("возвращает null, если package.json нет или url не разбирается", () => {
    const dir = mkdtempSync(join(tmpdir(), "app-repository-"));
    try {
      expect(readAppRepository(dir)).toBeNull();
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ name: "pult-app", repository: { url: "nope" } }),
      );
      expect(readAppRepository(dir)).toBeNull();
      writeFileSync(join(dir, "package.json"), "{broken");
      expect(readAppRepository(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("resolveAppRepository", () => {
  const pkg = (name: string, repo: string): string =>
    JSON.stringify({ name, repository: { url: repo } });

  function withTmp(run: (dir: string) => void): void {
    const dir = mkdtempSync(join(tmpdir(), "app-repository-"));
    try {
      run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("находит репозиторий в упакованной установке node_modules/pult-app", () => {
    withTmp((dir) => {
      const root = join(dir, "node_modules", "pult-app");
      mkdirSync(join(root, "server", "dist"), { recursive: true });
      writeFileSync(
        join(root, "package.json"),
        pkg("pult-app", "git+https://github.com/example-owner/example-app.git"),
      );
      expect(resolveAppRepository(join(root, "server", "dist"))).toEqual({
        owner: "example-owner",
        name: "example-app",
      });
    });
  });

  it("находит репозиторий в исходниках по packages/pult-app", () => {
    withTmp((dir) => {
      mkdirSync(join(dir, "packages", "pult-app"), { recursive: true });
      mkdirSync(join(dir, "apps", "server", "src"), { recursive: true });
      writeFileSync(
        join(dir, "packages", "pult-app", "package.json"),
        pkg("pult-app", "https://github.com/example-owner/example-app"),
      );
      expect(resolveAppRepository(join(dir, "apps", "server", "src"))).toEqual({
        owner: "example-owner",
        name: "example-app",
      });
    });
  });

  it("пропускает package.json предка с другим именем", () => {
    withTmp((dir) => {
      const root = join(dir, "node_modules", "pult-app");
      mkdirSync(join(root, "server", "dist"), { recursive: true });
      writeFileSync(
        join(root, "server", "package.json"),
        pkg("other", "https://github.com/wrong-owner/wrong-app"),
      );
      writeFileSync(
        join(root, "package.json"),
        pkg("pult-app", "https://github.com/example-owner/example-app"),
      );
      expect(resolveAppRepository(join(root, "server", "dist"))).toEqual({
        owner: "example-owner",
        name: "example-app",
      });
    });
  });
});
