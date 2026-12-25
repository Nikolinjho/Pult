import { describe, expect, it } from "vitest";
import type { Application, Source } from "../contract";
import { parseMergeRequestRef, resolveMergeRequestRef } from "./refs";

const sources: Source[] = [
  {
    id: "src_a",
    kind: "gitlab",
    host: "https://gitlab.example.com",
    auth: { mode: "token" },
  },
];
const applications: Application[] = [
  {
    id: "src_a:shop/storefront",
    sourceId: "src_a",
    projectPath: "shop/storefront",
    name: "storefront",
    projectId: "proj_1",
    origin: "project",
    showInDashboard: true,
    watchByDefault: false,
    startThreadOnWatch: false,
  },
];

describe("ссылки на merge request", () => {
  it("разбирает три формы ссылки", () => {
    expect(parseMergeRequestRef("!12")).toEqual({ kind: "iid", iid: 12 });
    expect(parseMergeRequestRef("shop/storefront!12")).toEqual({
      kind: "path",
      projectPath: "shop/storefront",
      iid: 12,
    });
    expect(
      parseMergeRequestRef(
        "https://gitlab.example.com/shop/storefront/-/merge_requests/12#note_4",
      ),
    ).toEqual({
      kind: "url",
      url: "https://gitlab.example.com/shop/storefront",
      iid: 12,
    });
    expect(parseMergeRequestRef("!0")).toBeNull();
  });

  it("находит ключ по URL, по пути и по номеру с приложением", () => {
    const context = { sources, applications };
    const none = { app: undefined, source: undefined };
    expect(
      resolveMergeRequestRef(
        "https://gitlab.example.com/shop/storefront/-/merge_requests/12",
        none,
        context,
      ),
    ).toEqual({ ok: true, key: "src_a:shop/storefront!12" });
    expect(resolveMergeRequestRef("backend/api!3", none, context)).toEqual({
      ok: true,
      key: "src_a:backend/api!3",
    });
    expect(
      resolveMergeRequestRef(
        "!12",
        { app: "storefront", source: undefined },
        context,
      ),
    ).toEqual({ ok: true, key: "src_a:shop/storefront!12" });
  });

  it("объясняет, чего не хватает для номера без приложения", () => {
    const result = resolveMergeRequestRef(
      "!12",
      { app: undefined, source: undefined },
      { sources, applications },
    );
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.message).toContain("--app");
  });
});
