import { useLayoutEffect, useState, type RefObject } from "react";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import { findTourTargets, type TourTarget } from "./interface-tour-targets";

interface TourSnapshot {
  steps: TourTarget[];
  workspaceReady: boolean;
  width: number;
  height: number;
}

export function useInterfaceTourTargets(
  overlayRef: RefObject<HTMLElement | null>,
) {
  const [snapshot, setSnapshot] = useState<TourSnapshot>({
    steps: [],
    width: 0,
    height: 0,
    workspaceReady: false,
  });
  const [timedOut, setTimedOut] = useState(false);

  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;

    const timer = window.setTimeout(() => setTimedOut(true), 2500);
    const stop = observeTourTargets(overlay, setSnapshot);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [overlayRef]);

  return { ...snapshot, timedOut };
}

function observeTourTargets(
  overlay: HTMLElement,
  update: (snapshot: TourSnapshot) => void,
) {
  let frame: number | null = null;
  let stopResize: (() => void) | undefined;
  let previous: TourTarget[] = [];
  let width = 0;
  let workspaceReady = false;
  let height = 0;
  const schedule = () => {
    if (frame === null) frame = window.requestAnimationFrame(measure);
  };
  const measure = () => {
    frame = null;
    const steps = findTourTargets(overlay);
    const ready =
      workspaceReady ||
      document.querySelector(
        '[data-app-composer-role="primary"], [data-thread-window]',
      ) !== null;
    const changed =
      steps.length !== previous.length ||
      steps.some(({ element }, index) => previous[index]?.element !== element);
    if (changed) {
      stopResize?.();
      stopResize = observeSharedResize(
        steps.map(({ element }) => element),
        { read: () => undefined, write: schedule },
      );
    }
    if (
      !changed &&
      ready === workspaceReady &&
      width === window.innerWidth &&
      height === window.innerHeight &&
      steps.every(({ bounds }, index) => {
        const before = previous[index]?.bounds;
        return (
          before?.left === bounds.left &&
          before.top === bounds.top &&
          before.right === bounds.right &&
          before.bottom === bounds.bottom
        );
      })
    )
      return;
    previous = steps;
    width = window.innerWidth;
    height = window.innerHeight;
    workspaceReady = ready;
    update({ steps, width, height, workspaceReady });
  };
  const observer = new MutationObserver((records) => {
    if (records.some(({ target }) => !overlay.contains(target))) schedule();
  });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: [
      "hidden",
      "inert",
      "aria-hidden",
      "aria-expanded",
      "aria-disabled",
      "aria-busy",
      "disabled",
      "class",
      "style",
      "data-focused",
      "data-promptbox-model-control",
    ],
    childList: true,
    subtree: true,
  });
  window.addEventListener("resize", schedule);
  document.addEventListener("scroll", schedule, true);
  document.addEventListener("transitionend", schedule, true);
  measure();
  return () => {
    observer.disconnect();
    stopResize?.();
    window.removeEventListener("resize", schedule);
    document.removeEventListener("scroll", schedule, true);
    document.removeEventListener("transitionend", schedule, true);
    if (frame !== null) window.cancelAnimationFrame(frame);
  };
}
