import { useEffect, useRef } from "react";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import "./nav-rail-lens.css";

function railButton(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLButtonElement>("button[data-nav-rail-control]:enabled")
    : null;
}

function bindRailLens(root: HTMLElement, lens: HTMLDivElement) {
  let active: HTMLButtonElement | null = null;
  let timer: number | undefined;

  function clear() {
    window.clearTimeout(timer);
    active?.removeAttribute("data-lens-active");
    active = null;
    lens.removeAttribute("data-visible");
    lens.removeAttribute("data-travel");
  }

  const place = () => {
    if (!active || active.disabled || !root.contains(active)) {
      clear();
      return;
    }
    const box = active.getBoundingClientRect();
    const bounds = root.getBoundingClientRect();
    lens.style.width = `${box.width}px`;
    lens.style.height = `${box.height}px`;
    lens.style.translate = `${box.left - bounds.left}px ${box.top - bounds.top}px`;
  };

  const show = (button: HTMLButtonElement) => {
    window.clearTimeout(timer);
    if (active === button) return;
    active?.removeAttribute("data-lens-active");
    lens.toggleAttribute("data-travel", active !== null);
    active = button;
    place();
    button.dataset.lensActive = "";
    lens.dataset.visible = "";
  };

  const enter = (event: PointerEvent) => {
    if (event.buttons || event.pointerType === "touch") return;
    const button = railButton(event.target);
    if (button) show(button);
  };
  const leave = (event: PointerEvent) => {
    if (
      !active ||
      active !== railButton(event.target) ||
      railButton(event.relatedTarget) === active
    )
      return;
    window.clearTimeout(timer);
    timer = window.setTimeout(clear, 90);
  };
  const focus = (event: FocusEvent) => {
    const button = railButton(event.target);
    if (button?.matches(":focus-visible")) show(button);
    else clear();
  };
  const blur = (event: FocusEvent) => {
    if (active === event.target && !railButton(event.relatedTarget)) clear();
  };
  const move = (event: PointerEvent) => {
    if (active && event.buttons) clear();
  };
  const observe = new MutationObserver(() => {
    if (active) place();
  });
  const abort = new AbortController();
  const options = { signal: abort.signal };
  root.addEventListener("pointerover", enter, options);
  root.addEventListener("pointerout", leave, options);
  root.addEventListener("pointermove", move, options);
  root.addEventListener("pointercancel", clear, options);
  root.addEventListener("focusin", focus, options);
  root.addEventListener("focusout", blur, options);
  root.addEventListener("dragstart", clear, options);
  root.addEventListener("scroll", clear, { ...options, capture: true });
  window.addEventListener("blur", clear, options);
  window.addEventListener("resize", clear, options);
  const nav = root.querySelector('[data-sidebar-navigation-placement="rail"]');
  if (nav)
    observe.observe(nav, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled"],
    });
  return () => {
    abort.abort();
    observe.disconnect();
    clear();
  };
}

export function NavRailLens() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    const lens = ref.current;
    const root = lens?.parentElement;
    if (!root || !lens || reduced) return;
    return bindRailLens(root, lens);
  }, [reduced]);
  return reduced ? null : (
    <div
      ref={ref}
      aria-hidden="true"
      className="pult-nav-rail-lens pointer-events-none absolute top-0 left-0 z-20 rounded-lg"
    />
  );
}
