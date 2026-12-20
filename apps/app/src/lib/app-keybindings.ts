import type { AppCommandContext, AppKeybinding, AppShortcut } from "@pult/domain";
import { isMacKeyboardPlatform } from "@pult/domain";

export interface AppShortcutPresentation {
  ariaKeyshortcuts: string;
  label: string;
}

export function browserPlatform(): string {
  return typeof navigator === "undefined" ? "" : navigator.platform;
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true;
  }
  return (
    target.closest('[contenteditable]:not([contenteditable="false"])') !== null
  );
}

export function matchesAppCommandContext(
  binding: AppKeybinding,
  context: AppCommandContext,
): boolean {
  return (
    binding.when.all.every((key) => context[key]) &&
    binding.when.none.every((key) => !context[key])
  );
}

const SHORTCUT_KEY_GLYPHS: Readonly<Record<string, string>> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

export const SHORTCUT_MODIFIERS = [
  { flag: "ctrlKey", key: "Control", mac: "⌃", other: "Ctrl" },
  { flag: "altKey", key: "Alt", mac: "⌥", other: "Alt" },
  { flag: "shiftKey", key: "Shift", mac: "⇧", other: "Shift" },
  { flag: "metaKey", key: "Meta", mac: "⌘", other: "Meta" },
] as const;

export type ShortcutModifiers = Pick<
  KeyboardEvent,
  (typeof SHORTCUT_MODIFIERS)[number]["flag"]
>;

export function formatShortcutModifiers(
  modifiers: ShortcutModifiers,
  platform: string,
): string {
  const mac = isMacKeyboardPlatform(platform);
  return SHORTCUT_MODIFIERS.filter(({ flag }) => modifiers[flag])
    .map((modifier) => (mac ? modifier.mac : modifier.other))
    .join(mac ? " " : " + ");
}

export function formatAppShortcut(
  shortcut: AppShortcut,
  platform: string,
): string {
  const mac = isMacKeyboardPlatform(platform);
  const modifiers = formatShortcutModifiers(
    {
      ctrlKey: shortcut.control || (shortcut.mod && !mac),
      metaKey: shortcut.meta || (shortcut.mod && mac),
      altKey: shortcut.alt,
      shiftKey: shortcut.shift,
    },
    platform,
  );
  const key =
    shortcut.key.length === 1
      ? shortcut.key.toUpperCase()
      : (SHORTCUT_KEY_GLYPHS[shortcut.key] ?? shortcut.key);
  return modifiers ? [modifiers, key].join(mac ? " " : " + ") : key;
}

export function formatAppShortcutAria(
  shortcut: AppShortcut,
  platform: string,
): string {
  const useMetaForMod = isMacKeyboardPlatform(platform);
  const parts: string[] = [];
  if (shortcut.control || (shortcut.mod && !useMetaForMod)) {
    parts.push("Control");
  }
  if (shortcut.alt) parts.push("Alt");
  if (shortcut.shift) parts.push("Shift");
  if (shortcut.meta || (shortcut.mod && useMetaForMod)) parts.push("Meta");
  parts.push(
    shortcut.key.length === 1 ? shortcut.key.toUpperCase() : shortcut.key,
  );
  return parts.join("+");
}

export function presentAppShortcut(
  shortcut: AppShortcut,
  platform: string,
): AppShortcutPresentation {
  return {
    ariaKeyshortcuts: formatAppShortcutAria(shortcut, platform),
    label: formatAppShortcut(shortcut, platform),
  };
}

export function appShortcutMatchesQuery(
  shortcut: AppShortcut,
  platform: string,
  query: string,
): boolean {
  const tokens = query
    .toLowerCase()
    .split(/[\s+]+/u)
    .filter((token) => token.length > 0);
  if (query.trimEnd().endsWith("+")) tokens.push("+");
  if (tokens.length === 0) return false;
  const useMetaForMod = isMacKeyboardPlatform(platform);
  const modifiers = new Set<string>();
  if (shortcut.mod) modifiers.add("mod");
  if (shortcut.meta || (shortcut.mod && useMetaForMod)) {
    modifiers.add("cmd");
    modifiers.add("command");
    modifiers.add("meta");
  }
  if (shortcut.control || (shortcut.mod && !useMetaForMod)) {
    modifiers.add("ctrl");
    modifiers.add("control");
  }
  if (shortcut.alt) {
    modifiers.add("alt");
    modifiers.add("opt");
    modifiers.add("option");
  }
  if (shortcut.shift) modifiers.add("shift");
  const key = shortcut.key.toLowerCase();
  return tokens.every((token) => modifiers.has(token) || key.includes(token));
}
