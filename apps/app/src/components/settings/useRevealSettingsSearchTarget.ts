import { useEffect } from "react";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { useLocation, useNavigationType } from "react-router-dom";
import { flashSearchTarget } from "@/lib/search-flash";
import { readSettingsSearchAnchor } from "./settings-search";
import { animateSettingsSearchFrame } from "./settings-search-frame";

const SETTINGS_SEARCH_REVEAL_TIMEOUT_MS = 5000;
const UNAVAILABLE =
  '[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"], [aria-busy="true"], :disabled';
const ACTIONS =
  'button, input:not([type="hidden"]), select, textarea, a[href], summary, [tabindex], [contenteditable="true"]';
const FIELDS = [
  'input:not([type="button"], [type="submit"], [type="reset"], [type="image"])',
  "select",
  "textarea",
  '[contenteditable="true"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="combobox"]',
  '[role="textbox"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[aria-haspopup="menu"]',
  '[aria-haspopup="listbox"]',
  "[aria-pressed]",
].join(",");

function available(element: HTMLElement): boolean {
  if (element.closest(UNAVAILABLE)) return false;
  if (element.checkVisibility) {
    return element.checkVisibility({ visibilityProperty: true });
  }
  for (
    let node: HTMLElement | null = element;
    node;
    node = node.parentElement
  ) {
    const style = window.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

function findSettingsSearchAnchor(anchor: string): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(
    "[data-settings-anchor]",
  )) {
    if (element.dataset.settingsAnchor === anchor && available(element))
      return element;
  }
  return null;
}

function focusTarget(row: HTMLElement): HTMLElement | null {
  let field: HTMLElement | null = null;
  for (const action of row.querySelectorAll<HTMLElement>(ACTIONS)) {
    if (
      (action.tabIndex < 0 && !action.isContentEditable) ||
      !available(action)
    )
      continue;
    if (field || !action.matches(FIELDS)) return row;
    field = action;
  }
  return field;
}

function markFocus(
  target: HTMLElement,
  clear: () => void,
  label: string | null,
) {
  const added: string[] = [];
  function add(name: string, value: string) {
    if (target.hasAttribute(name)) return;
    target.setAttribute(name, value);
    added.push(name);
  }
  if (target.hasAttribute("data-settings-anchor")) {
    add("tabindex", "-1");
    if (label && !target.hasAttribute("aria-labelledby")) {
      if (target.tagName === "DIV") add("role", "group");
      add("aria-label", label);
    }
  }
  add("data-settings-search-focus", "");
  target.focus({ preventScroll: true });

  const ignoreHeldKey = (event: KeyboardEvent) => {
    if (!event.repeat) {
      target.removeEventListener("keydown", ignoreHeldKey, true);
    } else if (isNonImeKey(event, "Enter") || isNonImeKey(event, " ")) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  target.addEventListener("keydown", ignoreHeldKey, true);
  target.addEventListener("blur", clear);
  return () => {
    target.removeEventListener("keydown", ignoreHeldKey, true);
    target.removeEventListener("blur", clear);
    for (const name of added) target.removeAttribute(name);
  };
}

function watchForTarget(
  root: HTMLElement,
  find: () => HTMLElement | null,
  onFound: (target: HTMLElement) => void | (() => void),
) {
  let release: void | (() => void);
  const observer = new MutationObserver(() => {
    const target = find();
    if (!target) return;
    stop();
    release = onFound(target);
  });
  const cancelEvents = ["input", "change", "focusin", "pointerdown"];
  for (const type of cancelEvents) root.addEventListener(type, stop, true);
  const timeout = window.setTimeout(stop, SETTINGS_SEARCH_REVEAL_TIMEOUT_MS);
  function stop() {
    observer.disconnect();
    window.clearTimeout(timeout);
    for (const type of cancelEvents) root.removeEventListener(type, stop, true);
  }
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributeFilter: [
      "data-settings-anchor",
      "hidden",
      "disabled",
      "inert",
      "aria-disabled",
      "aria-hidden",
      "aria-busy",
      "class",
      "style",
    ],
  });
  return () => {
    stop();
    if (release) release();
  };
}

function reveal(row: HTMLElement, state: unknown) {
  const navigation = typeof state === "object" && state !== null ? state : {};
  const source =
    "settingsSearchSource" in navigation &&
    navigation.settingsSearchSource instanceof DOMRect
      ? navigation.settingsSearchSource
      : null;
  const label =
    "settingsSearchLabel" in navigation &&
    typeof navigation.settingsSearchLabel === "string"
      ? navigation.settingsSearchLabel
      : null;
  const target = focusTarget(row);
  row.scrollIntoView({
    block: row.tagName === "SECTION" ? "start" : "center",
  });
  let releaseFocus = markFocus(target ?? row, clear, label);
  flashSearchTarget(row);
  const stopFrame = animateSettingsSearchFrame(source, row);
  let stopWaiting: (() => void) | undefined;
  if (!target) {
    stopWaiting = watchForTarget(
      row,
      () => focusTarget(row),
      (next) => {
        if (next === row || document.activeElement !== row) return;
        releaseFocus();
        releaseFocus = markFocus(next, clear, label);
      },
    );
  }

  function clear() {
    stopWaiting?.();
    releaseFocus();
    row.classList.remove("pult-search-flash");
    stopFrame?.();
  }
  return clear;
}

export function useRevealSettingsSearchTarget(): void {
  const { state, key } = useLocation();
  const navigationType = useNavigationType();
  const anchor =
    navigationType === "POP" ? null : readSettingsSearchAnchor(state);

  useEffect(() => {
    if (anchor === null) return;
    const element = findSettingsSearchAnchor(anchor);
    if (element) return reveal(element, state);

    return watchForTarget(
      document.body,
      () => findSettingsSearchAnchor(anchor),
      (row) => reveal(row, state),
    );
  }, [anchor, key, state]);
}
