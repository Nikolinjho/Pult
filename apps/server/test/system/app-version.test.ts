import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  LEGACY_APP_PACKAGE_NAME,
  LEGACY_APP_SOURCE_PACKAGE_DIR,
} from "@pult/config/legacy-names";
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
  throwError?: Error;
}

interface FetchCall {
  url: string;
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
        headers: { "content-type": "application/json" },
      },
    );
  }) as unknown as typeof fetch;
}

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

  it("по умолчанию держит кэш шесть часов", async () => {
    const calls: FetchCall[] = [];
    let currentTime = 1_000;
    const service = createAppVersionService({
      sourceCommit: null,
      installKind: "npm",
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
    currentTime += 6 * 60 * 60 * 1000 - 1;
    await service.getSystemVersion();
    expect(calls).toHaveLength(1);
    currentTime += 2;
    const refreshed = await service.getSystemVersion();
    expect(calls).toHaveLength(2);
    expect(refreshed.latestVersion).toBe("0.0.7");
  });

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

  it("принимает легаси-имя пакета в упакованной установке", () => {
    withTmp((dir) => {
      const root = join(dir, "node_modules", LEGACY_APP_PACKAGE_NAME);
      mkdirSync(join(root, "server", "dist"), { recursive: true });
      writeFileSync(
        join(root, "package.json"),
        pkg(
          LEGACY_APP_PACKAGE_NAME,
          "git+https://github.com/example-owner/example-app.git",
        ),
      );
      expect(resolveAppRepository(join(root, "server", "dist"))).toEqual({
        owner: "example-owner",
        name: "example-app",
      });
    });
  });

  it("принимает легаси-каталог пакета в исходниках", () => {
    withTmp((dir) => {
      mkdirSync(join(dir, LEGACY_APP_SOURCE_PACKAGE_DIR), { recursive: true });
      mkdirSync(join(dir, "apps", "server", "src"), { recursive: true });
      writeFileSync(
        join(dir, LEGACY_APP_SOURCE_PACKAGE_DIR, "package.json"),
        pkg(
          LEGACY_APP_PACKAGE_NAME,
          "https://github.com/example-owner/example-app",
        ),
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
