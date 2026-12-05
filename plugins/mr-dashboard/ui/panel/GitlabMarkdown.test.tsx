// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeRequestFixture } from "../row/fixtures";
import { COLLAPSED_LINES, GitlabMarkdown } from "./GitlabMarkdown";

vi.mock("@pult/plugin-sdk/app", () => ({
  Markdown: ({ content }: { content: string }) => (
    <div
      data-markdown-preview=""
      data-testid="markdown"
      data-content={content}
      dangerouslySetInnerHTML={{ __html: content }}
    />
  ),
  experimental_usePluginId: () => "pult--mr-dashboard",
}));

const LINE_PX = 20;
let contentHeight = 0;

beforeEach(() => {
  contentHeight = 0;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    () => contentHeight,
  );
  const original = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = original(element);
    return new Proxy(style, {
      get: (target, property) =>
        property === "lineHeight"
          ? `${LINE_PX}px`
          : Reflect.get(target, property, target),
    });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mergeRequest = mergeRequestFixture();

describe("GitlabMarkdown", () => {
  it("отдаёт в Markdown Pult текст со ссылками GitLab и картинками через прокси плагина", () => {
    render(
      <GitlabMarkdown
        body={"Fixes #7 :tada:\n\n![shot](/uploads/0123456789abcdef/a.png)"}
        mergeRequest={mergeRequest}
        size="compact"
      />,
    );

    const content =
      screen.getByTestId("markdown").getAttribute("data-content") ?? "";
    expect(content).toContain(
      '<a href="https://gitlab.example.com/shop/storefront/-/issues/7">#7</a> 🎉',
    );
    expect(content).toContain(
      `![shot](${window.location.origin}/api/v1/plugins/pult--mr-dashboard/http/upload?source=src_a&project=shop%2Fstorefront&secret=0123456789abcdef&file=a.png)`,
    );
  });

  it(`сворачивает длинный текст после ${COLLAPSED_LINES} строк и раскрывает по Show more`, () => {
    contentHeight = LINE_PX * 40;
    const { container } = render(
      <GitlabMarkdown body="long" mergeRequest={mergeRequest} size="compact" />,
    );

    const clamp = container.querySelector("[data-collapsed]");
    expect(clamp).not.toBeNull();
    expect((clamp as HTMLElement).style.maxHeight).toBe(
      `${LINE_PX * COLLAPSED_LINES}px`,
    );

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));

    expect(container.querySelector("[data-collapsed]")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Show less" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("не сворачивает текст, который длиннее предела всего на пару строк", () => {
    contentHeight = LINE_PX * (COLLAPSED_LINES + 2);
    const { container } = render(
      <GitlabMarkdown
        body="short"
        mergeRequest={mergeRequest}
        size="compact"
      />,
    );

    expect(container.querySelector("[data-collapsed]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("клик по тексту открывает обсуждение, а по ссылке, картинке или summary — нет", () => {
    const onActivate = vi.fn();
    render(
      <GitlabMarkdown
        body={
          'Plain text <a href="https://example.test">link</a> <img alt="pic" src="https://example.test/a.png">\n\n<details><summary>More</summary>\n\nhidden\n\n</details>'
        }
        mergeRequest={mergeRequest}
        size="compact"
        onActivate={onActivate}
      />,
    );

    fireEvent.click(screen.getByText("link"));
    fireEvent.click(screen.getByAltText("pic"));
    fireEvent.click(screen.getByText("More"));
    expect(onActivate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText(/Plain text/));
    expect(onActivate).toHaveBeenCalledTimes(1);
  });
});
