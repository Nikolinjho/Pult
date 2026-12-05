import { describe, expect, it } from "vitest";
import {
  mergeRequestKeyFromSubPath,
  mergeRequestSubPath,
} from "./dashboard-route";

function encodeLikeRouter(subPath: string): string {
  return subPath
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

describe("путь к MR в дашборде", () => {
  it("переживает кодирование сегментов роутером для вложенных групп", () => {
    const key = "src_a:shop/web/storefront!482";
    expect(
      mergeRequestKeyFromSubPath(encodeLikeRouter(mergeRequestSubPath(key))),
    ).toBe(key);
  });

  it("не находит MR в чужих путях", () => {
    expect(mergeRequestKeyFromSubPath("")).toBeNull();
    expect(mergeRequestKeyFromSubPath("mr")).toBeNull();
    expect(mergeRequestKeyFromSubPath("jobs/src_a")).toBeNull();
  });

  it("не падает на битом процентном кодировании", () => {
    expect(mergeRequestKeyFromSubPath("mr/src_a%3Ashop/%E0%A4%A!1")).toBe(
      "src_a:shop/%E0%A4%A!1",
    );
  });
});
