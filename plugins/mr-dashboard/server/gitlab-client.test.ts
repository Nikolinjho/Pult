import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  fakeMergeRequest,
  startFakeGitlab,
  type FakeGitlab,
} from "../testing/fake-gitlab";
import {
  approveMergeRequest,
  fetchRelation,
  fetchUnresolvedDiscussions,
  fetchViewer,
} from "./gitlab-api";
import {
  createGitlabClient,
  normalizeHost,
  SourceRequestError,
} from "./gitlab-client";

const viewer = { id: 7, username: "dev-a", name: "Dev A" };
let gitlab: FakeGitlab;

beforeEach(async () => {
  gitlab = await startFakeGitlab({
    tokens: {
      "token-api": { user: viewer, scope: "api" },
      "token-read": { user: viewer, scope: "read_api" },
    },
  });
});

afterEach(async () => {
  await gitlab.close();
});

function client(token: string, timeoutMs?: number) {
  return createGitlabClient({
    host: gitlab.url,
    token,
    fetch: (input, init) => fetch(input, init),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
}

async function failure(promise: Promise<unknown>): Promise<SourceRequestError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SourceRequestError) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("клиент GitLab", () => {
  it("читает пользователя по токену и передаёт токен только в заголовке", async () => {
    await expect(fetchViewer(client("token-api"))).resolves.toEqual(viewer);
    expect(JSON.stringify(gitlab.state.calls)).not.toContain("token-api");
  });

  it("сообщает unauthorized при отклонённом токене", async () => {
    const error = await failure(fetchViewer(client("wrong")));
    expect(error.kind).toBe("unauthorized");
    expect(error.status).toBe(401);
  });

  it("показывает ошибку GitLab о нехватке scope при записи", async () => {
    gitlab.state.mergeRequests.push(
      fakeMergeRequest({ projectPath: "shop/storefront", iid: 3 }),
    );
    const error = await failure(
      approveMergeRequest(client("token-read"), "shop/storefront", 3),
    );
    expect(error.kind).toBe("forbidden");
    expect(error.message).toContain("requires higher privileges");
    expect(error.message).toContain("Required scope: api");
  });

  it("сообщает not_found для неизвестного проекта", async () => {
    const error = await failure(
      approveMergeRequest(client("token-api"), "shop/missing", 1),
    );
    expect(error.kind).toBe("not_found");
  });

  it("сообщает unreachable, когда хост не отвечает на порту", async () => {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const error = await failure(
      fetchViewer(
        createGitlabClient({
          host: `http://127.0.0.1:${port}`,
          token: "token-api",
          fetch: (input, init) => fetch(input, init),
        }),
      ),
    );
    expect(error.kind).toBe("unreachable");
    expect(error.message).toContain(`Can't reach 127.0.0.1:${port}`);
  });

  it("обрывает запрос по таймауту и называет его unreachable", async () => {
    gitlab.state.delayMs = 300;
    const error = await failure(fetchViewer(client("token-api", 50)));
    expect(error.kind).toBe("unreachable");
    expect(error.message).toContain("no answer within");
  });

  it("ограничивает пагинацию и помечает неполный результат", async () => {
    for (let iid = 1; iid <= 5; iid += 1)
      gitlab.state.mergeRequests.push(
        fakeMergeRequest({ projectPath: "shop/storefront", iid }),
      );
    const api = client("token-api");
    const full = await api.paginate("/merge_requests", z.unknown(), {
      perPage: 2,
      maxPages: 5,
    });
    expect(full).toMatchObject({ complete: true });
    expect(full.items).toHaveLength(5);
    const bounded = await api.paginate("/merge_requests", z.unknown(), {
      perPage: 2,
      maxPages: 2,
    });
    expect(bounded.complete).toBe(false);
    expect(bounded.items).toHaveLength(4);
    const relation = await fetchRelation(
      api,
      { relation: "authored", state: "opened" },
      1,
    );
    expect(relation.items.length).toBeGreaterThan(0);
  });

  it("считает только нерешённые обсуждения с позицией в файле", async () => {
    gitlab.state.mergeRequests.push(
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 4,
        discussions: [
          {
            id: "d1",
            notes: [
              {
                id: 11,
                author: "dev-b",
                body: "Make it configurable.",
                createdAt: "2026-11-30T09:00:00.000Z",
                resolvable: true,
                position: { path: "src/retry.ts", line: 14 },
              },
            ],
          },
          {
            id: "d2",
            notes: [
              {
                id: 12,
                author: "dev-b",
                body: "Done earlier.",
                createdAt: "2026-11-30T09:00:00.000Z",
                resolvable: true,
                resolved: true,
              },
            ],
          },
          {
            id: "d3",
            notes: [
              {
                id: 13,
                author: "dev-b",
                body: "changed the description",
                createdAt: "2026-11-30T09:00:00.000Z",
                system: true,
              },
            ],
          },
        ],
      }),
    );
    const { discussions } = await fetchUnresolvedDiscussions(
      client("token-api"),
      "shop/storefront",
      4,
      `${gitlab.url}/shop/storefront/-/merge_requests/4`,
    );
    expect(discussions).toEqual([
      expect.objectContaining({
        id: "d1",
        noteId: 11,
        position: { path: "src/retry.ts", line: 14 },
        noteWebUrl: `${gitlab.url}/shop/storefront/-/merge_requests/4#note_11`,
      }),
    ]);
  });

  it("возвращает хвост лога и отрезает начало длинного вывода", async () => {
    gitlab.state.mergeRequests.push(
      fakeMergeRequest({
        projectPath: "shop/storefront",
        iid: 5,
        pipeline: { id: 50, status: "failed" },
      }),
    );
    gitlab.state.jobs[50] = [
      { id: 501, name: "unit", stage: "test", status: "failed", duration: 12 },
    ];
    gitlab.state.traces[501] = `${"noise line\n".repeat(2000)}last error line\n`;
    const tail = await client("token-api").textTail(
      "/projects/shop%2Fstorefront/jobs/501/trace",
      200,
    );
    expect(tail.truncated).toBe(true);
    expect(Buffer.byteLength(tail.text)).toBeLessThanOrEqual(200);
    expect(tail.text.endsWith("last error line\n")).toBe(true);
    expect(tail.text.startsWith("noise line")).toBe(true);
  });

  it("нормализует адрес источника", () => {
    expect(normalizeHost("gitlab.example.com/")).toBe(
      "https://gitlab.example.com",
    );
    expect(normalizeHost("https://gitlab.example.com/code/")).toBe(
      "https://gitlab.example.com/code",
    );
    expect(() => normalizeHost("ftp://gitlab.example.com")).toThrow();
  });
});
