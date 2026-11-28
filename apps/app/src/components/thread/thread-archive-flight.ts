import { APP_OVERLAY_LAYER } from "@/components/ui/app-overlay-layers";

const ARCHIVED_SECTION = '[data-sidebar-section-id="archived"]';
const THREAD_LINK = "[data-sidebar-thread-id]";
const ROW = "[data-sidebar-rename-row]";
const SIDEBAR = '[data-sidebar="sidebar"]';
const SCROLL_AREA = '[data-sidebar="content"]';
const TRANSFER_MS = 760;
const PAPER_SIZE = 18;
const EASING = "cubic-bezier(.2, .72, .24, 1)";
const FLAT_PAPER =
  "polygon(0 0, 22% 0, 48% 0, 77% 0, 100% 0, 100% 100%, 77% 100%, 48% 100%, 22% 100%, 0 100%)";
const FOLDED_PAPER =
  "polygon(0 12%, 22% 0, 48% 14%, 77% 3%, 100% 23%, 98% 88%, 77% 92%, 48% 82%, 22% 100%, 3% 81%)";

type Direction = "archive" | "restore";

let cancelCurrentFlight: (() => void) | null = null;

function visibleRect(element: Element | null | undefined, bounds?: DOMRect) {
  const rect = element?.getBoundingClientRect();
  const scroll = element?.closest(SCROLL_AREA)?.getBoundingClientRect();
  if (
    !rect ||
    rect.width <= 0 ||
    rect.height <= 0 ||
    rect.right <= Math.max(0, bounds?.left ?? 0) ||
    rect.left >= Math.min(innerWidth, bounds?.right ?? innerWidth) ||
    rect.bottom <= Math.max(0, bounds?.top ?? 0, scroll?.top ?? 0) ||
    rect.top >=
      Math.min(
        innerHeight,
        bounds?.bottom ?? innerHeight,
        scroll?.bottom ?? innerHeight,
      )
  ) {
    return null;
  }
  return rect;
}

function threadRows(sidebar: ParentNode) {
  return Array.from(sidebar.querySelectorAll<HTMLElement>(THREAD_LINK));
}

function isArchived(link: Element) {
  return link.closest(ARCHIVED_SECTION) !== null;
}

function afterSidebarLayout(signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const settled = () => {
      signal.removeEventListener("abort", settled);
      cancelAnimationFrame(frame);
      resolve();
    };
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(settled);
    });
    signal.addEventListener("abort", settled, { once: true });
  });
}

function positionOverlay(
  element: HTMLElement,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
) {
  element.setAttribute("aria-hidden", "true");
  Object.assign(element.style, {
    left: `${bounds.left}px`,
    top: `${bounds.top}px`,
    width: `${bounds.width}px`,
    height: `${bounds.height}px`,
    zIndex: String(APP_OVERLAY_LAYER.toast - 1),
  });
}

function createPaper(title: string, bounds: DOMRect) {
  const traveler = document.createElement("div");
  traveler.dataset.threadArchiveFlight = "";
  positionOverlay(traveler, bounds);

  const strip = document.createElement("div");
  strip.className = "pult-archive-paper-strip";
  const folds = document.createElement("span");
  folds.className = "pult-archive-paper-folds";
  const text = document.createElement("span");
  text.className = "pult-archive-paper-title";
  text.textContent = title;
  strip.append(folds, text);

  const ball = document.createElement("div");
  ball.className = "pult-archive-paper-ball";
  const shape = document.createElement("span");
  shape.className = "pult-archive-paper-shape";
  for (let index = 0; index < 8; index += 1)
    shape.append(document.createElement("span"));
  ball.append(shape);
  traveler.append(strip, ball);
  return { traveler, strip, folds, ball };
}

export function startThreadArchiveFlight(
  threadId: string,
  direction: Direction,
  fallbackTitle?: string,
) {
  if (typeof HTMLElement.prototype.animate !== "function" || document.hidden) {
    return null;
  }
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  if (motion?.matches) return null;
  const fromArchive = direction === "restore";
  const link = threadRows(document).find(
    (candidate) =>
      candidate.dataset.sidebarThreadId === threadId &&
      isArchived(candidate) === fromArchive &&
      visibleRect(candidate) !== null,
  );
  const sidebar = link?.closest(SIDEBAR);
  const source = link?.closest(ROW);
  if (!sidebar || !source) return null;
  cancelCurrentFlight?.();
  const bounds = visibleRect(sidebar);
  const start = bounds && visibleRect(source, bounds);
  if (!bounds || !start) return null;

  const neighbors = new Map<Element, number>();
  for (const neighborLink of threadRows(sidebar)) {
    const row = neighborLink.closest(ROW);
    if (!row || row === source) continue;
    const position = visibleRect(row, bounds);
    if (position) neighbors.set(row, position.top);
  }
  const title =
    source.querySelector(".pult-thread-title")?.textContent?.trim() ||
    fallbackTitle ||
    link?.getAttribute("aria-label") ||
    `Thread ${threadId.slice(0, 8)}`;
  const { traveler, strip, folds, ball } = createPaper(title, start);
  const arrival = document.createElement("div");
  arrival.dataset.threadArchiveArrival = "";
  const controller = new AbortController();
  const { signal } = controller;
  const animations: Animation[] = [];
  let targetRow: Element | null = null;
  const temporaryVisibilityAttr = "data-archive-transition-row";
  const cancel = () => {
    controller.abort();
    for (const animation of animations) animation.cancel();
    source.removeAttribute(temporaryVisibilityAttr);
    targetRow?.removeAttribute(temporaryVisibilityAttr);
    traveler.remove();
    arrival.remove();
    if (cancelCurrentFlight === cancel) cancelCurrentFlight = null;
  };
  cancelCurrentFlight = cancel;
  const eventOptions = { signal, passive: true };
  sidebar.addEventListener("wheel", cancel, eventOptions);
  sidebar.addEventListener("touchstart", cancel, eventOptions);
  sidebar.addEventListener(
    "click",
    (event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(`${ARCHIVED_SECTION} [aria-expanded]`)
      )
        cancel();
    },
    { signal },
  );
  window.addEventListener("resize", cancel, { signal });
  motion?.addEventListener("change", cancel, { signal });
  document.addEventListener("visibilitychange", cancel, { signal });

  const play = (
    node: HTMLElement,
    frames: Keyframe[],
    options: KeyframeAnimationOptions,
  ) => {
    const animation = node.animate(frames, options);
    animations.push(animation);
    return animation;
  };

  const finished = (async () => {
    document.body.append(traveler);
    source.setAttribute(temporaryVisibilityAttr, "");
    await afterSidebarLayout(signal);
    if (signal.aborted) return;
    const targetSection = sidebar.querySelector(
      fromArchive ? '[data-sidebar-section-id="threads"]' : ARCHIVED_SECTION,
    );
    const header = targetSection?.querySelector(
      '[data-sidebar-sticky-tier="label"]',
    );
    const waitForRow =
      fromArchive || Boolean(header?.querySelector('[aria-expanded="true"]'));
    const deadline = performance.now() + 160;
    let rowBounds: DOMRect | null;
    do {
      const targetLink = threadRows(sidebar).find(
        (candidate) =>
          candidate.dataset.sidebarThreadId === threadId &&
          isArchived(candidate) !== fromArchive &&
          visibleRect(candidate, bounds) !== null,
      );
      targetRow = targetLink?.closest(ROW) ?? null;
      rowBounds = visibleRect(targetRow, bounds);
      if (rowBounds || !waitForRow || performance.now() >= deadline) break;
      await afterSidebarLayout(signal);
      if (signal.aborted) return;
    } while (true);
    if (fromArchive && rowBounds === null) {
      cancel();
      return;
    }

    const target = rowBounds ??
      visibleRect(header, bounds) ?? {
        left: start.left,
        top: Math.min(bounds.bottom, innerHeight) - 46,
        width: start.width,
        height: start.height,
      };
    const unfold = rowBounds !== null;
    if (unfold) targetRow?.setAttribute(temporaryVisibilityAttr, "");

    const threadsBounds = fromArchive ? target : start;
    const archiveBounds = fromArchive ? start : target;
    if (fromArchive) positionOverlay(traveler, threadsBounds);
    const dx =
      archiveBounds.left +
      archiveBounds.width / 2 -
      threadsBounds.left -
      threadsBounds.width / 2;
    const dy =
      archiveBounds.top +
      archiveBounds.height / 2 -
      threadsBounds.top -
      threadsBounds.height / 2;
    const playPaper = (node: HTMLElement, frames: Keyframe[]) => {
      const animation = play(node, frames, {
        duration: TRANSFER_MS,
        fill: "both",
      });
      if (fromArchive) {
        animation.pause();
        animation.currentTime = TRANSFER_MS;
        animation.playbackRate = -1;
        animation.play();
      }
      return animation;
    };
    const shrunkStrip = {
      transform: `scale(${PAPER_SIZE / threadsBounds.width}, .84) skewX(-8deg)`,
      clipPath: FOLDED_PAPER,
      opacity: 0,
    };
    const hiddenBall = { transform: "rotate(-20deg) scale(.52)", opacity: 0 };
    playPaper(strip, [
      {
        transform: "scale(1) skewX(0deg)",
        clipPath: FLAT_PAPER,
        opacity: 1,
        offset: 0,
        easing: "ease-in",
      },
      {
        transform: "scale(.83, .96) skewX(-5deg)",
        clipPath: FOLDED_PAPER,
        opacity: 1,
        offset: 0.14,
      },
      {
        transform: "scale(.45, .93) skewX(10deg)",
        clipPath: FOLDED_PAPER,
        opacity: 1,
        offset: 0.23,
      },
      { ...shrunkStrip, offset: 0.35 },
      { ...shrunkStrip, offset: 0.81 },
      {
        transform: "scale(.66, .89) skewX(4deg)",
        clipPath: FOLDED_PAPER,
        opacity: unfold ? 1 : 0,
        offset: 0.92,
      },
      {
        transform: "scale(1) skewX(0deg)",
        clipPath: FLAT_PAPER,
        opacity: unfold ? 1 : 0,
        offset: 1,
      },
    ]);
    playPaper(folds, [
      { opacity: 0, offset: 0 },
      { opacity: 1, offset: 0.24 },
      { opacity: 1, offset: 0.87 },
      { opacity: 0, offset: 1 },
    ]);
    playPaper(ball, [
      { ...hiddenBall, offset: 0 },
      { ...hiddenBall, offset: 0.22 },
      { transform: "rotate(0deg) scale(1)", opacity: 1, offset: 0.35 },
      {
        transform: "rotate(108deg) scale(1.05)",
        opacity: 1,
        offset: 0.58,
      },
      {
        transform: "rotate(224deg) scale(1)",
        opacity: 1,
        offset: 0.79,
      },
      {
        transform: "rotate(260deg) scale(.58)",
        opacity: 0,
        offset: unfold ? 0.91 : 0.94,
      },
      {
        transform: "rotate(275deg) scale(.45)",
        opacity: 0,
        offset: 1,
      },
    ]);
    const landing = `translate(${dx}px, ${dy}px)`;
    const travel = playPaper(traveler, [
      { transform: "translate(0, 0)", offset: 0, easing: "ease-out" },
      {
        transform: "translate(0, -4px)",
        offset: 0.34,
        easing: "ease-in",
      },
      {
        transform: `translate(${dx * 0.35 + 39}px, ${dy * 0.18}px)`,
        offset: 0.51,
        easing: "ease-out",
      },
      {
        transform: `translate(${dx * 0.67 + 49}px, ${dy * 0.55}px)`,
        offset: 0.65,
        easing: "ease-in-out",
      },
      {
        transform: `translate(${dx}px, ${dy + 3}px)`,
        offset: 0.82,
        easing: EASING,
      },
      { transform: landing, offset: 0.92 },
      { transform: landing, offset: 1 },
    ]);

    for (const [row, top] of neighbors) {
      if (!(row instanceof HTMLElement) || !row.isConnected) continue;
      const shift = top - row.getBoundingClientRect().top;
      if (Math.abs(shift) <= 0.5) continue;
      const receiving =
        (row.closest(ARCHIVED_SECTION) !== null) !== fromArchive;
      play(row, [{ translate: `0 ${shift}px` }, { translate: "0 0" }], {
        duration: receiving ? 250 : 320,
        delay: receiving ? 446 : 156,
        easing: EASING,
        fill: "backwards",
      });
    }

    positionOverlay(arrival, target);
    document.body.insertBefore(arrival, traveler);
    const highlight = play(
      arrival,
      [
        { transform: "scale(.94, .82)", opacity: 0 },
        {
          transform: "scale(1.01, 1.06)",
          opacity: 1,
          offset: 0.3,
          easing: "ease-out",
        },
        { transform: "scale(1.07, 1.48)", opacity: 0 },
      ],
      { duration: 320, delay: 599, fill: "both" },
    );
    void highlight.finished.then(cancel, cancel);
    await travel.finished;
    source.removeAttribute(temporaryVisibilityAttr);
    targetRow?.removeAttribute(temporaryVisibilityAttr);
    traveler.remove();
  })().catch(cancel);

  return { cancel, finished };
}

export async function restoreWithThreadArchiveFlight(
  threadId: string | null,
  restore: () => Promise<unknown>,
): Promise<void> {
  const flight =
    threadId === null ? null : startThreadArchiveFlight(threadId, "restore");
  try {
    await restore();
  } catch (error) {
    flight?.cancel();
    throw error;
  }
  await flight?.finished;
}
