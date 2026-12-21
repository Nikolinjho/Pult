import type { KeyboardEvent } from "react";
import type { Translate } from "@/lib/i18n";

export const MODEL_PICKER_MENU_WIDTH_CLASS_NAME = "w-max min-w-64 max-w-80";

export function serviceTierModeLabel(label: string, t: Translate): string {
  if (label === "Fast") return t("Fast mode");
  if (label === "Ultrafast") return t("Ultrafast mode");
  return t("{tier} mode").replace("{tier}", label);
}

interface ModelLabelParts {
  base: string;
  tag: string | null;
}

export function splitModelLabelTag(label: string): ModelLabelParts {
  const match = label.match(/^(.*\S)\s*\(([^()]+)\)$/u);
  if (!match) {
    return { base: label, tag: null };
  }
  return { base: match[1], tag: match[2] };
}

export function navigateModelRows(
  event: KeyboardEvent<HTMLElement>,
  list: HTMLElement | null = event.currentTarget,
) {
  if (
    !list ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    (event.key !== "ArrowDown" && event.key !== "ArrowUp")
  ) {
    return;
  }
  const items = Array.from(
    list.querySelectorAll<HTMLButtonElement>("button:enabled"),
  );
  if (items.length === 0) return;
  event.preventDefault();
  const index = items.findIndex((item) => item === document.activeElement);
  const step = event.key === "ArrowDown" ? 1 : -1;
  const next =
    index < 0
      ? step > 0
        ? 0
        : items.length - 1
      : (index + step + items.length) % items.length;
  items[next]?.focus();
}
