// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/i18n";
import { sdk } from "@/lib/sdk";
import { MarkdownPreview } from "@/components/ui/markdown-preview";
import { conversationRow, turnRow } from "@/test/fixtures/thread-timeline-rows";
import { ThreadTimelineRows } from "./ThreadTimelineRows";
import { TimelineImageGallery } from "./TimelineImageGallery";
import { stubResizeObserverDeliveries } from "@/test/resize-observer-deliveries";

const clients: QueryClient[] = [];

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  for (const client of clients) client.clear();
  clients.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderTimeline(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(children, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    ),
  });
}

function lightboxImage() {
  return within(screen.getByRole("dialog")).getByRole("img");
}

it("stops at each end of the loaded page without fetching older history, preserving duplicate URLs", () => {
  const history = vi.spyOn(sdk.threads, "timeline");
  renderTimeline(
    <>
      <MarkdownPreview content="![Outside](https://example.com/outside.png)" />
      <ThreadTimelineRows
        threadId="thread-1"
        threadRuntimeDisplayStatus="idle"
        hasOlderTimelineRows
        timelineRows={[
          conversationRow({
            id: "earlier",
            text: "![Earlier](https://example.com/a.png)",
            sourceSeqStart: 1,
          }),
          conversationRow({
            id: "recent",
            text: "![Inline](https://example.com/b.png)\n\n| Preview |\n| --- |\n| ![Table](https://example.com/a.png) |",
            sourceSeqStart: 10,
          }),
        ]}
      />
    </>,
  );
  fireEvent.click(screen.getByRole("img", { name: "Table" }));
  expect(screen.getByRole("status").textContent).toBe("3 / 3");
  expect(
    screen.getByRole("button", { name: "Next image" }).hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(lightboxImage().getAttribute("alt")).toBe("Table");
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  expect(lightboxImage().getAttribute("alt")).toBe("Inline");
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  expect(lightboxImage().getAttribute("alt")).toBe("Earlier");
  expect(
    screen
      .getByRole("button", { name: "Previous image" })
      .hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Previous image" }));
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  expect(lightboxImage().getAttribute("alt")).toBe("Earlier");
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Inline");
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Table");
  expect(history).not.toHaveBeenCalled();
});

it("uses rendered footnote order and excludes unused definitions", () => {
  render(
    <TimelineImageGallery>
      <MarkdownPreview
        content={
          "See note[^n].\n\n[^unused]: ![Unused](https://example.com/u.png)\n\n[^n]: ![Footnote](https://example.com/f.png)\n\n![Inline](https://example.com/i.png)"
        }
      />
    </TimelineImageGallery>,
  );
  fireEvent.click(screen.getByRole("img", { name: "Inline" }));
  expect(screen.getByRole("status").textContent).toBe("1 / 2");
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Footnote");
});

it("preserves occurrence identity as streaming images settle into cached blocks", async () => {
  const { rerender } = renderTimeline(
    <ThreadTimelineRows
      threadId="thread-1"
      threadRuntimeDisplayStatus="active"
      timelineRows={[
        conversationRow({
          id: "streaming",
          text: "![A](https://example.com/a.png)\n\n![B](https://example.com/a.png)\nStill streaming",
        }),
      ]}
    />,
  );
  fireEvent.click(screen.getByRole("img", { name: "B" }));
  expect(screen.getByRole("status").textContent).toBe("2 / 2");
  rerender(
    <ThreadTimelineRows
      threadId="thread-1"
      threadRuntimeDisplayStatus="active"
      timelineRows={[
        conversationRow({
          id: "streaming",
          sourceSeqEnd: 2,
          text: "![A](https://example.com/a.png)\n\n![B](https://example.com/a.png)\n\n![C](https://example.com/c.png)\nStill streaming",
        }),
      ]}
    />,
  );
  await waitFor(() => {
    expect(screen.getByRole("status").textContent).toBe("2 / 3");
  });
  rerender(
    <ThreadTimelineRows
      threadId="thread-1"
      threadRuntimeDisplayStatus="idle"
      timelineRows={[
        conversationRow({
          id: "streaming",
          sourceSeqEnd: 3,
          text: "![A](https://example.com/a.png)\n\n![B](https://example.com/a.png)\n\n![C](https://example.com/c.png)\nFinished",
        }),
      ]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Previous image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("A");
});

it("preserves identical inline and footnote occurrences when normalized streaming content settles", async () => {
  const text =
    "---\ntitle: Images\n---\n\n$$ x\n y $$\n\nSee[^n].\n\n[^n]: ![Same](https://example.com/same.png)\n\n![Same](https://example.com/same.png)\n";
  const timeline = (status: "active" | "idle") => (
    <ThreadTimelineRows
      threadId="thread-1"
      threadRuntimeDisplayStatus={status}
      timelineRows={[conversationRow({ id: "streaming", text })]}
    />
  );
  const { rerender } = renderTimeline(timeline("active"));
  fireEvent.click(screen.getAllByRole("img", { name: "Same" })[1]!);
  expect(screen.getByRole("status").textContent).toBe("2 / 2");
  rerender(timeline("idle"));
  await waitFor(() => {
    expect(screen.getByRole("status").textContent).toBe("1 / 2");
  });
  expect(
    screen
      .getByRole("button", { name: "Previous image" })
      .hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  expect(screen.getByRole("status").textContent).toBe("2 / 2");
  expect(
    screen.getByRole("button", { name: "Next image" }).hasAttribute("disabled"),
  ).toBe(true);
});

it("includes lazy turn details only while expanded, including during the collapse transition", async () => {
  vi.spyOn(sdk.threads, "timelineTurnSummaryDetails").mockResolvedValue({
    rows: [
      conversationRow({
        id: "nested",
        text: "![Nested](https://example.com/n.png)",
        sourceSeqStart: 11,
      }),
    ],
    olderCursor: null,
  });
  const { container } = renderTimeline(
    <ThreadTimelineRows
      threadId="thread-1"
      threadRuntimeDisplayStatus="idle"
      timelineRows={[
        turnRow({
          id: "completed-turn",
          sourceSeqStart: 10,
          sourceSeqEnd: 12,
          children: null,
        }),
        conversationRow({
          id: "final",
          text: "![Final](https://example.com/f.png)",
          sourceSeqStart: 13,
        }),
      ]}
    />,
  );
  const turn = container.querySelector(
    '[data-timeline-row-id="completed-turn"]',
  );
  const toggle = turn?.querySelector("button[aria-expanded]");
  if (!(toggle instanceof HTMLButtonElement)) {
    throw new Error("Missing turn toggle");
  }
  if (toggle.getAttribute("aria-expanded") === "true") fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("img", { name: "Final" }));
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close image preview" }));
  fireEvent.click(toggle);
  fireEvent.click(await screen.findByRole("img", { name: "Nested" }));
  expect(screen.getByRole("status").textContent).toBe("1 / 2");
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Final");
  fireEvent.click(screen.getByRole("button", { name: "Close image preview" }));
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("img", { name: "Final" }));
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
  await waitFor(() =>
    expect(screen.queryByRole("img", { name: "Nested" })).toBeNull(),
  );
});

it("never includes images suppressed in ordinary worker messages", () => {
  renderTimeline(
    <ThreadTimelineRows
      threadId="thread-1"
      threadRuntimeDisplayStatus="idle"
      timelineRows={[
        conversationRow({
          id: "worker-message",
          role: "user",
          initiator: "agent",
          senderThreadId: "worker",
          text: "![Suppressed](https://example.com/private.png)",
          sourceSeqStart: 1,
        }),
        conversationRow({
          id: "visible",
          text: "![Visible](https://example.com/visible.png)",
          sourceSeqStart: 2,
        }),
      ]}
    />,
  );
  expect(screen.queryByRole("img", { name: "Suppressed" })).toBeNull();
  fireEvent.click(screen.getByRole("img", { name: "Visible" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Visible");
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
});

function galleryContent({ hidden = false, removed = false, extra = false }) {
  return (
    <TimelineImageGallery>
      <div data-timeline-row-id="earlier" hidden={hidden}>
        <MarkdownPreview content="![Earlier](https://example.com/earlier.png)" />
      </div>
      {removed ? null : (
        <div data-timeline-row-id="selected" hidden={hidden}>
          <MarkdownPreview content="![Selected](https://example.com/selected.png)" />
        </div>
      )}
      <div data-timeline-row-id="later">
        <MarkdownPreview content="![Later](https://example.com/later.png)" />
      </div>
      {extra ? (
        <div data-timeline-row-id="new">
          <MarkdownPreview content="![New](https://example.com/new.png)" />
        </div>
      ) : null}
    </TimelineImageGallery>
  );
}

it("retains only the displayed image after hiding and removing its source", async () => {
  const { rerender } = render(galleryContent({}));
  fireEvent.click(screen.getByRole("img", { name: "Selected" }));
  rerender(galleryContent({ hidden: true }));
  await waitFor(() =>
    expect(screen.getByRole("status").textContent).toBe("1 / 2"),
  );
  expect(lightboxImage().getAttribute("alt")).toBe("Selected");
  rerender(galleryContent({ hidden: true, removed: true }));
  expect(lightboxImage().getAttribute("src")).toBe(
    "https://example.com/selected.png",
  );
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Later");
  expect(screen.queryByRole("button", { name: "Previous image" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close image preview" }));
  fireEvent.click(screen.getByRole("img", { name: "Later" }));
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
});

it("keeps the selected image source until close even when no eligible images remain", async () => {
  const { rerender } = render(
    <TimelineImageGallery>
      <MarkdownPreview content="![Selected](https://example.com/selected.png)" />
    </TimelineImageGallery>,
  );
  fireEvent.click(screen.getByRole("img", { name: "Selected" }));
  rerender(
    <TimelineImageGallery>
      <div hidden>
        <MarkdownPreview content="![Changed](https://example.com/changed.png)" />
      </div>
    </TimelineImageGallery>,
  );
  await waitFor(() =>
    expect(lightboxImage().getAttribute("alt")).toBe("Selected"),
  );
  expect(lightboxImage().getAttribute("src")).toBe(
    "https://example.com/selected.png",
  );
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close image preview" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("enables navigation when a second image arrives without reopening", async () => {
  const { rerender } = render(galleryContent({ hidden: true, removed: true }));
  fireEvent.click(screen.getByRole("img", { name: "Later" }));
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
  rerender(galleryContent({ hidden: true, removed: true, extra: true }));
  fireEvent.click(await screen.findByRole("button", { name: "Next image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("New");
  expect(screen.getByRole("status").textContent).toBe("2 / 2");
});

it("excludes clipped user-message images until expanded", () => {
  const deliverResizes = stubResizeObserverDeliveries();
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this instanceof HTMLImageElement && this.alt === "Clipped") {
        return new DOMRect(0, 300, 100, 100);
      }
      return new DOMRect(0, 0, 200, 200);
    },
  );
  renderTimeline(
    <ThreadTimelineRows
      threadId="thread-1"
      threadRuntimeDisplayStatus="idle"
      timelineRows={[
        conversationRow({
          id: "user",
          role: "user",
          initiator: "user",
          text: `${"A line\n\n".repeat(20)}![Clipped](https://example.com/clipped.png)`,
          sourceSeqStart: 1,
        }),
        conversationRow({
          id: "assistant",
          text: "![Visible](https://example.com/visible.png)",
          sourceSeqStart: 2,
        }),
      ]}
    />,
  );
  deliverResizes();
  fireEvent.click(screen.getByRole("img", { name: "Visible" }));
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close image preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  fireEvent.click(screen.getByRole("img", { name: "Visible" }));
  expect(screen.getByRole("status").textContent).toBe("2 / 2");
  fireEvent.click(screen.getByRole("button", { name: "Previous image" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Clipped");
  fireEvent.click(screen.getByRole("button", { name: "Close image preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Show less" }));
  fireEvent.click(screen.getByRole("img", { name: "Visible" }));
  expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
});

function loadComparisonImage(alt: string, width = 800, height = 600) {
  const image = within(screen.getByRole("dialog")).getByAltText(alt);
  Object.defineProperties(image, {
    naturalWidth: { value: width },
    naturalHeight: { value: height },
  });
  fireEvent.load(image);
  return image;
}

function openComparison() {
  render(galleryContent({}));
  fireEvent.click(screen.getByRole("img", { name: "Earlier" }));
  fireEvent.click(screen.getByRole("button", { name: "Pin for comparison" }));
  fireEvent.keyDown(window, { key: "ArrowRight" });
  loadComparisonImage("Earlier");
  const layer = loadComparisonImage("Selected").parentElement!.parentElement!;
  const slider = screen.getByRole("slider");
  vi.spyOn(slider, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 500, 400),
  );
  return { slider, layer };
}

it("изгибает край снимка вместе с разделителем в обе стороны и выпрямляет его после остановки", () => {
  const { slider, layer } = openComparison();
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
  });
  for (const value of [80, 20]) {
    fireEvent.input(slider, { target: { value: String(value) } });
    const clip = slider.parentElement!.querySelector("clipPath")!;
    expect(layer.style.clipPath).toBe(`url("#${clip.id}")`);
    const line = clip
      .closest("svg")!
      .querySelector(":scope > path")!
      .getAttribute("d")!;
    expect(clip.querySelector("path")!.getAttribute("d")).toBe(
      `${line} H 100 V 0 Z`,
    );
    const [, top, , , control, , bottom] = line.split(" ").map(Number);
    expect(top).toBe(bottom);
    expect((top! + control!) / 2).toBeCloseTo(value);
    expect(Math.sign(value - top!)).toBe(Math.sign(value - 50));
  }
  act(() => vi.advanceTimersByTime(200));
  expect(layer.style.clipPath).toContain("url(");
  act(() => vi.advanceTimersByTime(200));
  expect(layer.style.clipPath).toBe("inset(0 0 0 20%)");
  expect(slider.parentElement!.querySelector("clipPath")).toBeNull();
});

it("отменяет изгиб при переходе к кнопкам или стрелкам", () => {
  const { slider, layer } = openComparison();
  fireEvent.input(slider, { target: { value: "65" } });
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(layer.style.clipPath).toBe("inset(0 0 0 64%)");
  fireEvent.input(slider, { target: { value: "25" } });
  fireEvent.click(screen.getByRole("button", { name: "Center divider" }));
  expect(layer.style.clipPath).toBe("inset(0 0 0 50%)");
});

it("перемещает границу без изгиба при уменьшенном движении", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const { slider, layer } = openComparison();
  fireEvent.input(slider, { target: { value: "80" } });
  expect(layer.style.clipPath).toBe("inset(0 0 0 80%)");
  expect(slider.parentElement!.querySelector("clipPath")).toBeNull();
});

it("двигает разделитель без смены кадра и масштабирует оба снимка вместе", () => {
  render(galleryContent({}));
  fireEvent.click(screen.getByRole("img", { name: "Earlier" }));
  fireEvent.click(screen.getByRole("button", { name: "Pin for comparison" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Earlier");
  fireEvent.keyDown(window, { key: "ArrowRight" });
  const before = loadComparisonImage("Earlier");
  expect(screen.queryByRole("slider")).toBeNull();
  const after = loadComparisonImage("Selected");
  const divider = screen.getByRole("slider", { name: "Divider position" });
  expect(divider.getAttribute("value")).toBe("50");
  fireEvent.input(divider, { target: { value: "68" } });
  fireEvent.keyDown(divider, { key: "ArrowLeft" });
  expect(divider.getAttribute("value")).toBe("67");
  expect(after.parentElement?.parentElement?.style.clipPath).toBe(
    "inset(0 0 0 67%)",
  );
  fireEvent.click(screen.getByRole("button", { name: "125%" }));
  for (const image of [before, after]) {
    expect(image.parentElement?.style.transform).toContain("scale(1.25)");
  }
  fireEvent.click(after);
  fireEvent.keyDown(window, { key: "ArrowRight" });
  fireEvent.keyDown(window, { key: "ArrowRight", metaKey: true });
  fireEvent.keyDown(window, { key: "ArrowRight", isComposing: true });
  expect(divider.getAttribute("value")).toBe("68");
  expect(screen.getByRole("status").textContent).toBe("2 / 3");
  fireEvent.input(divider, { target: { value: "100" } });
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(divider.getAttribute("value")).toBe("100");
  fireEvent.click(screen.getByRole("button", { name: "100%" }));
  for (const image of [before, after]) {
    expect(image.parentElement?.style.transform).toContain("scale(1)");
  }
  fireEvent.click(screen.getByRole("button", { name: "Unpin" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Selected");
  fireEvent.keyDown(window, { key: "ArrowRight" });
  expect(lightboxImage().getAttribute("alt")).toBe("Later");
  fireEvent.click(lightboxImage());
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("показывает каждый снимок целиком и возвращает разделитель в центр без сброса масштаба", () => {
  render(galleryContent({}));
  fireEvent.click(screen.getByRole("img", { name: "Earlier" }));
  fireEvent.click(screen.getByRole("button", { name: "Pin for comparison" }));
  fireEvent.keyDown(window, { key: "ArrowRight" });
  loadComparisonImage("Earlier");
  const after = loadComparisonImage("Selected");
  fireEvent.click(screen.getByRole("button", { name: "125%" }));
  const divider = screen.getByRole("slider");
  const left = screen.getByRole("button", { name: "Before · Earlier" });
  const right = screen.getByRole("button", { name: "After · Selected" });
  fireEvent.click(left);
  expect(divider.getAttribute("value")).toBe("100");
  fireEvent.click(right);
  expect(divider.getAttribute("value")).toBe("0");
  fireEvent.click(screen.getByRole("button", { name: "Center divider" }));
  expect(divider.getAttribute("value")).toBe("50");
  expect(after.parentElement?.style.transform).toContain("scale(1.25)");
  fireEvent.click(left);
  fireEvent.keyDown(divider, { key: "ArrowLeft" });
  expect(divider.getAttribute("value")).toBe("99");
  expect(left.getAttribute("aria-pressed")).toBe("false");
});

it("сохраняет закреплённый кадр при прокрутке за пределы видимых строк", () => {
  const { rerender } = render(galleryContent({}));
  fireEvent.click(screen.getByRole("img", { name: "Selected" }));
  fireEvent.click(screen.getByRole("button", { name: "Pin for comparison" }));
  fireEvent.click(screen.getByRole("button", { name: "Choose in thread" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  rerender(galleryContent({ removed: true, hidden: true }));
  expect(screen.queryByRole("img", { name: "Selected" })).toBeNull();
  fireEvent.click(screen.getByRole("img", { name: "Later" }));
  const before = loadComparisonImage("Selected");
  expect(before.getAttribute("src")).toBe("https://example.com/selected.png");
  loadComparisonImage("Later");
  expect(screen.getByRole("slider")).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(screen.getByRole("img", { name: "Later" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Later");
  expect(screen.queryByRole("button", { name: "Unpin" })).toBeNull();
});

it("показывает снимки разного размера рядом без растяжения и заново проверяет следующую пару", () => {
  render(galleryContent({}));
  fireEvent.click(screen.getByRole("img", { name: "Earlier" }));
  fireEvent.click(screen.getByRole("button", { name: "Pin for comparison" }));
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  const after = loadComparisonImage("Selected", 400, 600);
  const before = loadComparisonImage("Earlier");
  expect(screen.queryByRole("slider")).toBeNull();
  expect(before.style.width).toBe("100%");
  expect(after.style.width).toBe("50%");
  expect(screen.getByText("Before · 800 × 600 · Earlier")).toBeTruthy();
  expect(screen.getByText("After · 400 × 600 · Selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "125%" }));
  expect(after.parentElement?.style.transform).toContain("scale(1.25)");
  expect(before.parentElement?.style.transform).toContain("scale(1.25)");
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  loadComparisonImage("Earlier");
  loadComparisonImage("Later");
  expect(screen.getByRole("slider").getAttribute("value")).toBe("50");
});

it("различает два вхождения одной ссылки и позволяет отменить сравнение после ошибки", () => {
  render(
    <LanguageContext.Provider value="ru">
      <TimelineImageGallery>
        <MarkdownPreview
          content={
            "![Один](https://example.com/a.png)\n\n![Два](https://example.com/a.png)"
          }
        />
      </TimelineImageGallery>
    </LanguageContext.Provider>,
  );
  fireEvent.click(screen.getByRole("img", { name: "Один" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Закрепить для сравнения" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Следующее изображение" }),
  );
  const dialog = screen.getByRole("dialog", { name: "Сравнение изображений" });
  fireEvent.error(within(dialog).getByAltText("Один"));
  expect(screen.getByRole("alert").textContent).toBe(
    "Не удалось загрузить снимки для сравнения.",
  );
  expect(screen.queryByRole("slider")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Открепить" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Два");
  fireEvent.click(
    screen.getByRole("button", { name: "Закрепить для сравнения" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Предыдущее изображение" }),
  );
  loadComparisonImage("Два");
  loadComparisonImage("Один");
  expect(
    screen.getByRole("slider", { name: "Положение разделителя" }),
  ).toBeTruthy();
});

it("позволяет отменить выбор второго кадра в треде и сбрасывает закрепление при смене треда", () => {
  const timeline = (threadId: string) => (
    <ThreadTimelineRows
      threadId={threadId}
      threadRuntimeDisplayStatus="idle"
      timelineRows={[
        conversationRow({
          id: "frame",
          text: "![Frame](https://example.com/a.png)",
        }),
      ]}
    />
  );
  const { rerender } = renderTimeline(timeline("thread-1"));
  const pin = () => {
    fireEvent.click(screen.getByRole("img", { name: "Frame" }));
    fireEvent.click(screen.getByRole("button", { name: "Pin for comparison" }));
    fireEvent.keyDown(document, { key: "Escape" });
  };
  pin();
  fireEvent.click(screen.getByRole("button", { name: "Unpin" }));
  expect(screen.queryByText(/Open another image to compare/)).toBeNull();
  pin();
  rerender(timeline("thread-2"));
  expect(screen.queryByRole("button", { name: "Unpin" })).toBeNull();
  fireEvent.click(screen.getByRole("img", { name: "Frame" }));
  expect(lightboxImage().getAttribute("alt")).toBe("Frame");
});
