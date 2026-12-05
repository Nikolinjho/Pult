import { describe, expect, it } from "vitest";
import { mergeRequestSubPath } from "../dashboard-route";
import { FIRST_DISCUSSION, panelSubPath, parsePanelRoute } from "./route";

const KEY = "src_a:shop/web/storefront!482";

describe("маршруты панели", () => {
  it("читает ссылку mr/<key>, которую строят строки тредов", () => {
    expect(parsePanelRoute(mergeRequestSubPath(KEY))).toEqual({
      view: "list",
      key: KEY,
    });
    expect(parsePanelRoute("mr/src_a%3Ashop/web/storefront%21482")).toEqual({
      view: "list",
      key: KEY,
    });
  });

  it("строит и разбирает обсуждение и задание туда и обратно", () => {
    for (const route of [
      { view: "list", key: KEY },
      { view: "discussion", key: KEY, discussionId: "a1b2c3" },
      { view: "discussion", key: KEY, discussionId: FIRST_DISCUSSION },
      { view: "job", key: KEY, jobId: 7002 },
      { view: "review", key: KEY, tab: "guide" },
      { view: "review", key: KEY, tab: "changes" },
    ] as const)
      expect(parsePanelRoute(panelSubPath(route))).toEqual(route);
  });

  it("неверный путь ведёт к списку без выбора", () => {
    for (const subPath of [
      "",
      "mr/not-a-key",
      "job/abc/src_a:shop/web!1",
      "job/0/src_a:shop/web!1",
      "discussion/x/src_a:shop/web!0",
      "unknown/1/2",
      "review/history/src_a:shop/web!1",
      "mr/%E0%A4%A",
    ])
      expect(parsePanelRoute(subPath)).toEqual({ view: "list", key: null });
  });

  it("корень без ключа даёт пустой путь", () => {
    expect(panelSubPath({ view: "list", key: null })).toBe("");
  });
});
