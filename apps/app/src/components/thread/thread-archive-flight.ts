import { APP_OVERLAY_LAYER } from "@/components/ui/app-overlay-layers";

const ARCHIVED_SECTION = '[data-sidebar-section-id="archived"]';
const THREAD_LINK = "[data-sidebar-thread-id]";
const CRUMPLE_MS = 260;
const FLIGHT_MS = 500;
const FLAT_PAPER =
  "polygon(0 0, 22% 0, 48% 0, 77% 0, 100% 0, 100% 100%, 77% 100%, 48% 100%, 22% 100%, 0 100%)";
const FOLDED_PAPER =
  "polygon(0 12%, 22% 0, 48% 14%, 77% 3%, 100% 23%, 98% 88%, 77% 92%, 48% 82%, 22% 100%, 3% 81%)";

function findThreadLink(scope: ParentNode, threadId: string) {
  return Array.from(scope.querySelectorAll<HTMLElement>(THREAD_LINK)).find(
    (link) => link.dataset.sidebarThreadId === threadId,
  );
}

function visibleRect(element: Element | null | undefined, within?: DOMRect) {
  const rect = element?.getBoundingClientRect();
  if (
    rect === undefined ||
    rect.width <= 0 ||
    rect.height <= 0 ||
    rect.right <= Math.max(0, within?.left ?? 0) ||
    rect.left >= Math.min(innerWidth, within?.right ?? innerWidth) ||
    rect.bottom <= Math.max(0, within?.top ?? 0) ||
    rect.top >= Math.min(innerHeight, within?.bottom ?? innerHeight)
  ) {
    return null;
  }
  return rect;
}

function getDestination(sidebar: Element, threadId: string, bounds: DOMRect) {
  const section = sidebar.querySelector(ARCHIVED_SECTION);
  const row = section && findThreadLink(section, threadId);
  const target =
    visibleRect(row?.closest("[data-sidebar-rename-row]"), bounds) ??
    visibleRect(
      section?.querySelector('[data-sidebar-sticky-tier="label"]'),
      bounds,
    );
  if (target !== null) {
    return {
      x: target.left + target.width / 2,
      y: target.top + target.height / 2,
    };
  }
  return {
    x: bounds.left + bounds.width / 2,
    y: Math.min(bounds.bottom, innerHeight) - 46,
  };
}

export function startThreadArchiveFlight(threadId: string, title: string) {
  if (typeof HTMLElement.prototype.animate !== "function" || document.hidden) {
    return null;
  }
  const motionPreference = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  );
  if (motionPreference?.matches) return null;
  const links = document.querySelectorAll<HTMLElement>(THREAD_LINK);
  const link = Array.from(links).find(
    (candidate) =>
      candidate.dataset.sidebarThreadId === threadId &&
      candidate.closest(ARCHIVED_SECTION) === null &&
      visibleRect(candidate) !== null,
  );
  const sidebar = link?.closest('[data-sidebar="sidebar"]');
  const bounds = visibleRect(sidebar);
  const source = link?.closest("[data-sidebar-rename-row]");
  const start = bounds && visibleRect(source, bounds);
  if (sidebar == null || start === null) return null;

  const traveler = document.createElement("div");
  traveler.dataset.threadArchiveFlight = "";
  traveler.setAttribute("aria-hidden", "true");
  Object.assign(traveler.style, {
    left: `${start.left}px`,
    top: `${start.top}px`,
    width: `${start.width}px`,
    height: `${start.height}px`,
    zIndex: String(APP_OVERLAY_LAYER.toast - 1),
  });

  const strip = document.createElement("div");
  strip.className = "bb-archive-paper-strip";
  strip.textContent = title;
  const ball = document.createElement("div");
  ball.className = "bb-archive-paper-ball";
  traveler.append(strip, ball);
  document.body.append(traveler);

  const controller = new AbortController();
  const { signal } = controller;
  const animations: Animation[] = [];
  const cancel = () => {
    if (signal.aborted) return;
    controller.abort();
    for (const animation of animations) animation.cancel();
    traveler.remove();
  };
  window.addEventListener("resize", cancel, { signal });
  motionPreference?.addEventListener("change", cancel, { signal });
  document.addEventListener("visibilitychange", cancel, { signal });

  const finished = (async () => {
    const crumple = { duration: CRUMPLE_MS, fill: "both" } as const;
    animations.push(
      strip.animate(
        [
          { transform: "scale(1)", clipPath: FLAT_PAPER, opacity: 1 },
          {
            transform: "scale(.78, .97) skewX(-6deg)",
            clipPath: FOLDED_PAPER,
            opacity: 1,
            offset: 0.36,
          },
          {
            transform: "scale(.4, .9) skewX(10deg)",
            clipPath: FOLDED_PAPER,
            opacity: 1,
            offset: 0.66,
          },
          {
            transform: `scale(${18 / start.width}, .63) skewX(-8deg)`,
            clipPath: FOLDED_PAPER,
            opacity: 0,
          },
        ],
        crumple,
      ),
      ball.animate(
        [
          { opacity: 0, transform: "rotate(-22deg) scale(.55)" },
          { opacity: 0, transform: "rotate(-22deg) scale(.55)", offset: 0.62 },
          { opacity: 1, transform: "rotate(0deg) scale(1)" },
        ],
        crumple,
      ),
    );
    await Promise.all(animations.map((animation) => animation.finished));
    const destination = getDestination(
      sidebar,
      threadId,
      sidebar.getBoundingClientRect(),
    );
    const dx = destination.x - start.left - start.width / 2;
    const dy = destination.y - start.top - start.height / 2;
    const arc = Math.min(49, Math.max(15, innerWidth - start.right - 12));
    traveler.dataset.threadArchiveFlight = "flying";
    const flight = { duration: FLIGHT_MS, fill: "both" } as const;
    const movement = traveler.animate(
      [
        { transform: "translate(0, 0)", easing: "ease-in" },
        {
          transform: `translate(${dx * 0.35 + arc * 0.8}px, ${dy * 0.18 - 4}px)`,
          offset: 0.26,
          easing: "ease-out",
        },
        {
          transform: `translate(${dx * 0.67 + arc}px, ${dy * 0.55}px)`,
          offset: 0.5,
          easing: "ease-in-out",
        },
        { transform: `translate(${dx}px, ${dy}px)`, offset: 0.83 },
        { transform: `translate(${dx}px, ${dy}px)` },
      ],
      flight,
    );
    const tumble = ball.animate(
      [
        { transform: "rotate(0deg) scale(1)", opacity: 1 },
        { transform: "rotate(195deg) scale(1.04)", opacity: 1, offset: 0.62 },
        { transform: "rotate(253deg) scale(.65)", opacity: 1, offset: 0.82 },
        { transform: "rotate(275deg) scale(.42)", opacity: 0 },
      ],
      flight,
    );
    animations.push(movement, tumble);
    await Promise.all([movement.finished, tumble.finished]);
  })()
    .catch(() => {})
    .finally(cancel);

  return { cancel, finished };
}
