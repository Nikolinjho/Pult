import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildUploadProxyUrl } from "../gitlab-markdown.js";
import { startFakeGitlab, type FakeGitlab } from "../testing/fake-gitlab.js";
import { createGitlabClient, type FetchLike } from "./gitlab-client.js";
import { createUploadProxy } from "./upload-proxy.js";

const SECRET = "0123456789abcdef0123456789abcdef";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
const TOKEN = "upload-token";

function proxyUrl(projectPath: string, filename: string, sourceId = "src_a") {
  return new URL(
    buildUploadProxyUrl(
      { origin: "http://127.0.0.1:1", pluginId: "pult--mr-dashboard" },
      { sourceId, projectPath, upload: { secret: SECRET, filename } },
    ),
  );
}

describe("прокси загрузок GitLab", () => {
  let gitlab: FakeGitlab;
  let now = 1_000;

  beforeEach(async () => {
    now = 1_000;
    gitlab = await startFakeGitlab({
      tokens: {
        [TOKEN]: {
          user: { id: 1, username: "dev-a", name: "Dev A" },
          scope: "read_api",
        },
      },
      uploads: {
        [`acme/storefront/${SECRET}/shot.png`]: {
          contentType: "image/png",
          body: PNG,
        },
        [`acme/storefront/${SECRET}/notes.html`]: {
          contentType: "text/html",
          body: new TextEncoder().encode("<script>alert(1)</script>"),
        },
        [`acme/storefront/${SECRET}/huge.png`]: {
          contentType: "image/png",
          body: new Uint8Array(4096),
        },
      },
    });
  });

  afterEach(async () => {
    await gitlab.close();
  });

  function proxy(options: { maxBytes?: number } = {}) {
    return createUploadProxy({
      client: async (sourceId) => {
        if (sourceId !== "src_a") throw new Error("Unknown source");
        return createGitlabClient({
          host: gitlab.url,
          token: TOKEN,
          fetch: (input, init) => fetch(input, init),
        });
      },
      isKnownProject: async (sourceId, projectPath) =>
        sourceId === "src_a" && projectPath === "acme/storefront",
      now: () => now,
      ...options,
    });
  }

  function uploadCalls() {
    return gitlab.state.calls.filter((call) => call.path.includes("/uploads/"));
  }

  it("отдаёт картинку с токеном источника, без токена в ответе и с запретом скриптов", async () => {
    const response = await proxy().handle(
      proxyUrl("acme/storefront", "shot.png"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-security-policy")).toContain(
      "sandbox",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG);
    expect([...response.headers.values()].join(" ")).not.toContain(TOKEN);
    expect(uploadCalls()).toHaveLength(1);
  });

  it("кэширует картинку и не ходит в GitLab повторно, пока не истёк срок", async () => {
    const uploads = proxy();
    await uploads.handle(proxyUrl("acme/storefront", "shot.png"));
    await uploads.handle(proxyUrl("acme/storefront", "shot.png"));

    expect(uploadCalls()).toHaveLength(1);

    now += 2 * 60 * 60 * 1000;
    await uploads.handle(proxyUrl("acme/storefront", "shot.png"));

    expect(uploadCalls()).toHaveLength(2);
  });

  it("объединяет одновременные запросы одной картинки", async () => {
    const uploads = proxy();
    const responses = await Promise.all([
      uploads.handle(proxyUrl("acme/storefront", "shot.png")),
      uploads.handle(proxyUrl("acme/storefront", "shot.png")),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(uploadCalls()).toHaveLength(1);
  });

  it("не отдаёт файл, который не картинка", async () => {
    const response = await proxy().handle(
      proxyUrl("acme/storefront", "notes.html"),
    );

    expect(response.status).toBe(415);
    expect(await response.text()).not.toContain("<script>");
  });

  it("не отдаёт картинку больше предела", async () => {
    const response = await proxy({ maxBytes: 1024 }).handle(
      proxyUrl("acme/storefront", "huge.png"),
    );

    expect(response.status).toBe(413);
  });

  it("не ходит в GitLab для проекта, которого нет среди приложений", async () => {
    const response = await proxy().handle(proxyUrl("acme/secret", "shot.png"));

    expect(response.status).toBe(404);
    expect(gitlab.state.calls).toHaveLength(0);
  });

  it("отклоняет кривые параметры", async () => {
    const url = proxyUrl("acme/storefront", "shot.png");
    url.searchParams.set("file", "../../etc/passwd");

    expect((await proxy().handle(url)).status).toBe(400);
    expect(gitlab.state.calls).toHaveLength(0);
  });

  it("на 404 из API пробует путь сайта и отвечает 404", async () => {
    const response = await proxy().handle(
      proxyUrl("acme/storefront", "missing.png"),
    );

    expect(response.status).toBe(404);
    expect(uploadCalls().map((call) => call.path)).toEqual([
      `/api/v4/projects/acme%2Fstorefront/uploads/${SECRET}/missing.png`,
      `/acme/storefront/uploads/${SECRET}/missing.png`,
    ]);
  });

  it("при отказе токена отвечает 502 и не кэширует ошибку", async () => {
    const uploads = createUploadProxy({
      client: async () =>
        createGitlabClient({
          host: gitlab.url,
          token: "wrong",
          fetch: (input, init) => fetch(input, init),
        }),
      isKnownProject: async () => true,
      now: () => now,
    });

    expect(
      (await uploads.handle(proxyUrl("acme/storefront", "shot.png"))).status,
    ).toBe(502);
    expect(
      (await uploads.handle(proxyUrl("acme/storefront", "shot.png"))).status,
    ).toBe(502);
    expect(uploadCalls()).toHaveLength(2);
  });
});

describe("скачивание загрузки с переадресацией", () => {
  it("не передаёт токен на чужой адрес после редиректа", async () => {
    const seen: { url: string; token: string | undefined }[] = [];
    const fakeFetch: FetchLike = async (input, init) => {
      const headers = init.headers as Record<string, string>;
      seen.push({ url: input, token: headers["private-token"] });
      if (input.startsWith("https://git.example.test/"))
        return new Response(null, {
          status: 302,
          headers: {
            location: "https://storage.example.test/bucket/shot.png?sig=1",
          },
        });
      return new Response(PNG, { headers: { "content-type": "image/png" } });
    };
    const client = createGitlabClient({
      host: "https://git.example.test",
      token: TOKEN,
      fetch: fakeFetch,
    });

    const download = await client.download("/projects/1/uploads/x/shot.png", {
      api: true,
      maxBytes: 1024,
      accept: (type) => type === "image/png",
    });

    expect(download.bytes).toEqual(PNG);
    expect(seen).toEqual([
      {
        url: "https://git.example.test/api/v4/projects/1/uploads/x/shot.png",
        token: TOKEN,
      },
      {
        url: "https://storage.example.test/bucket/shot.png?sig=1",
        token: undefined,
      },
    ]);
  });

  it("останавливается после нескольких редиректов подряд", async () => {
    const fakeFetch: FetchLike = async () =>
      new Response(null, { status: 302, headers: { location: "/again" } });
    const client = createGitlabClient({
      host: "https://git.example.test",
      token: TOKEN,
      fetch: fakeFetch,
    });

    await expect(
      client.download("/x", { api: false, maxBytes: 10, accept: () => true }),
    ).rejects.toThrow(/too many times/);
  });
});
