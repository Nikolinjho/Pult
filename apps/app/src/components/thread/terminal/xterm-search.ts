import type { SearchAddon } from "@xterm/addon-search";
import type { TerminalSearch, TerminalSearchOptions } from "./TerminalFindBar";

function decoratedOptions(options?: TerminalSearchOptions) {
  const styles = getComputedStyle(document.documentElement);
  const match = styles.getPropertyValue("--ansi-3").trim();
  const active = styles.getPropertyValue("--foreground").trim();
  return {
    ...options,
    decorations: {
      matchBorder: match,
      matchOverviewRuler: match,
      activeMatchBorder: active,
      activeMatchColorOverviewRuler: active,
    },
  };
}

export function createXtermSearch(addon: SearchAddon): TerminalSearch {
  return {
    findNext: (query, options) =>
      addon.findNext(query, decoratedOptions(options)),
    findPrevious: (query, options) =>
      addon.findPrevious(query, decoratedOptions(options)),
    onDidChangeResults: (listener) => addon.onDidChangeResults(listener),
    clearDecorations: () => addon.clearDecorations(),
  };
}
