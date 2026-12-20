import { createMigratedConnection } from "@pult/db/testing";
import { systemVersionResponseSchema } from "@pult/server-contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppVersionService } from "../../src/services/system/app-version.js";
import { testLogger } from "../helpers/test-app.js";

const repository = { owner: "sample-team", name: "sample-editor" };
const releasesUrl =
  "https://api.github.com/repos/sample-team/sample-editor/releases";
const latest = {
  tag_name: "v2.0.0",
  html_url: "https://github.com/sample-team/sample-editor/releases/tag/v2.0.0",
};
const release = (tag_name: string) => ({
  tag_name,
  name: tag_name,
  draft: false,
  prerelease: false,
  body: null,
});
const includeChanges = { includeChanges: true };

describe("история после обновления", () => {
  let db: ReturnType<typeof createMigratedConnection>;
  let pages: Response[];
  let now: number;
  const fetchImpl = vi.fn<typeof fetch>(async (input) => {
    if (String(input) === releasesUrl + "/latest") return Response.json(latest);
    return pages.shift() ?? Response.json([]);
  });
  const start = (appVersion: string, isDevelopment = false) =>
    createAppVersionService({
      db,
      sourceCommit: null,
      installKind: "desktop",
      config: { appVersion, isDevelopment },
      logger: testLogger,
      repository,
      fetchImpl,
      now: () => now,
    });

  beforeEach(() => {
    db = createMigratedConnection();
    pages = [];
    now = 0;
    fetchImpl.mockClear();
  });
  afterEach(() => db.$client.close());

  it("запоминает только запущенные стабильные версии и сохраняет интервал при перезапуске", async () => {
    const first = await start("1.0.0").getSystemVersion(includeChanges);
    expect(first.previousVersion).toBeUndefined();
    expect(first.changes).toBeUndefined();
    start("1.1.0", true);
    start("1.2.0-beta.1");
    start("nightly");
    const updated = await start("1.3.0").getSystemVersion();
    expect(updated.previousVersion).toBe("1.0.0");
    expect(updated.changes).toBeUndefined();
    expect((await start("1.3.0").getSystemVersion()).previousVersion).toBe(
      "1.0.0",
    );
    expect(
      (await start("1.1.0").getSystemVersion(includeChanges)).previousVersion,
    ).toBeUndefined();
    expect((await start("1.2.0").getSystemVersion()).previousVersion).toBe(
      "1.1.0",
    );
    expect(
      fetchImpl.mock.calls.every(([url]) => String(url).endsWith("/latest")),
    ).toBe(true);
  });

  it("собирает без дублей только опубликованные выпуски между установками и кеширует их", async () => {
    start("1.0.8");
    const app = start("1.0.11");
    pages.push(
      Response.json(
        [
          release("v1.0.8"),
          release("v2.0.0"),
          release("nightly"),
          release("v1.0.10-rc.2"),
          { ...release("v1.0.9"), prerelease: true },
          { ...release("v1.0.10"), draft: true },
          { ...release("v1.0.11"), name: "Снимки", body: " - Первый пункт " },
          release("1.0.9"),
        ],
        { headers: { link: '<https://example.test/>; rel="next"' } },
      ),
      Response.json([release("v1.0.10"), release("v1.0.11")]),
    );
    const [first, second] = await Promise.all([
      app.getSystemVersion(includeChanges),
      app.getSystemVersion(includeChanges),
    ]);
    const result = systemVersionResponseSchema.parse(first);
    expect(result).toMatchObject({
      previousVersion: "1.0.8",
      currentVersion: "1.0.11",
      latestVersion: "2.0.0",
      releaseUrl: latest.html_url,
      updateAvailable: true,
    });
    expect(result.changes).toEqual({
      complete: true,
      releases: [
        { version: "1.0.11", title: "Снимки", body: "- Первый пункт" },
        { version: "1.0.10", title: "", body: "" },
        { version: "1.0.9", title: "", body: "" },
      ],
    });
    expect(second).toEqual(first);
    expect(await app.getSystemVersion(includeChanges)).toEqual(first);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      releasesUrl + "/latest",
      releasesUrl + "?per_page=100&page=1",
      releasesUrl + "?per_page=100&page=2",
    ]);
  });

  it("при лимите сохраняет загруженные выпуски и повторяет запрос после сброса", async () => {
    start("1.0.0");
    const app = start("1.2.0");
    pages.push(
      Response.json([release("v1.2.0")], {
        headers: { link: '<next>; rel="next"' },
      }),
      new Response(null, { status: 429, headers: { "retry-after": "5" } }),
      Response.json([release("v1.1.0"), release("v1.2.0")]),
    );
    const result = await app.getSystemVersion(includeChanges);
    expect(result.changes).toMatchObject({
      complete: false,
      releases: [{ version: "1.2.0" }],
    });
    expect(result.releaseUrl).toBe(latest.html_url);
    expect((await app.getSystemVersion(includeChanges)).changes).toEqual(
      result.changes,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    now = 5000;
    expect(
      (await app.getSystemVersion(includeChanges)).changes?.releases,
    ).toHaveLength(2);
  });

  it("не выдаёт неполные данные за пустой список и не кеширует ошибку", async () => {
    start("1.0.0");
    const app = start("1.1.0");
    pages.push(
      Response.json([{ tag_name: "v1.1.0", body: 13 }]),
      Response.json([release("1.1.0")]),
    );
    expect((await app.getSystemVersion(includeChanges)).changes).toEqual({
      complete: false,
      releases: [],
    });
    expect((await app.getSystemVersion(includeChanges)).changes).toMatchObject({
      complete: true,
      releases: [{ version: "1.1.0" }],
    });
  });

  it("различает ошибку, пустую историю и сбой проверки последней версии", async () => {
    start("1.0.0");
    const app = start("1.2.0");
    pages.push(Response.json({ error: "bad response" }), Response.json([]));
    const failed = await app.getSystemVersion(includeChanges);
    expect(failed.changes).toEqual({ complete: false, releases: [] });
    expect(failed.latestVersion).toEqual("2.0.0");
    fetchImpl.mockRejectedValueOnce(new Error("offline"));
    const empty = await app.getSystemVersion({
      ...includeChanges,
      forceRefresh: true,
    });
    expect(empty.latestVersion).toBeNull();
    expect(empty.previousVersion).toBe("1.0.0");
    expect(empty.changes).toEqual({ complete: true, releases: [] });
  });
});
