import type { Terminal } from "ghostty-web";
import { logicalBufferLines } from "./terminal-buffer-text";
import type {
  TerminalSearchOptions,
  TerminalSearchResult,
} from "./TerminalFindBar";

interface Match {
  start: number;
  end: number;
}

function collectMatches(
  terminal: Terminal,
  query: string,
  caseSensitive: boolean,
) {
  const literal = query.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const pattern = new RegExp(literal, caseSensitive ? "gu" : "giu");
  const matches: Match[] = [];
  for (const { text, cells } of logicalBufferLines(terminal.buffer.active)) {
    for (const found of text.matchAll(pattern)) {
      const first = cells[found.index]!;
      const last = cells[found.index + found[0].length - 1]!;
      matches.push({
        start: first.row * terminal.cols + first.column,
        end: last.row * terminal.cols + last.column + last.width,
      });
    }
  }
  return matches;
}

export function createGhosttySearch(terminal: Terminal) {
  const listeners = new Set<(result: TerminalSearchResult) => void>();
  let matches: Match[] = [];
  let resultIndex = -1;
  let query = "";
  let caseSensitive = false;
  let dirty = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;

  function emitResult() {
    for (const listener of listeners)
      listener({ resultIndex, resultCount: matches.length });
  }

  function cancelRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
  }

  function clearDecorations() {
    cancelRefresh();
    matches = [];
    resultIndex = -1;
    query = "";
    dirty = false;
    terminal.clearSelection();
    emitResult();
  }

  function find(
    term: string,
    options: TerminalSearchOptions,
    direction: 1 | -1,
    reveal: boolean,
  ) {
    if (!term) {
      clearDecorations();
      return false;
    }
    const anchor = matches[resultIndex]?.start;
    const changed =
      term !== query || Boolean(options.caseSensitive) !== caseSensitive;
    const recollect = changed || dirty;
    if (recollect) {
      cancelRefresh();
      dirty = false;
      query = term;
      caseSensitive = Boolean(options.caseSensitive);
      matches = collectMatches(terminal, query, caseSensitive);
    }
    if (matches.length === 0) {
      resultIndex = -1;
      terminal.clearSelection();
      emitResult();
      return false;
    }

    if (!recollect && !options.incremental) {
      resultIndex = (resultIndex + direction + matches.length) % matches.length;
    } else if (anchor === undefined || (changed && !options.incremental)) {
      resultIndex = direction === 1 ? 0 : matches.length - 1;
    } else if (direction === 1 || options.incremental) {
      const index = matches.findIndex(({ start }) =>
        options.incremental ? start >= anchor : start > anchor,
      );
      resultIndex = index < 0 ? 0 : index;
    } else {
      let index = matches.length - 1;
      while (index >= 0 && matches[index]!.start >= anchor) index--;
      resultIndex = index < 0 ? matches.length - 1 : index;
    }

    const { start, end } = matches[resultIndex]!;
    const row = Math.floor(start / terminal.cols);
    if (reveal) {
      const history = terminal.getScrollbackLength();
      const top = history - terminal.viewportY;
      const lastRow = Math.floor((end - 1) / terminal.cols);
      if (row < top || lastRow >= top + terminal.rows) {
        const visibleSpace = Math.max(0, terminal.rows - (lastRow - row + 1));
        terminal.scrollToLine(history - row + Math.floor(visibleSpace / 2));
      }
    }
    terminal.select(start % terminal.cols, row, end - start);
    emitResult();
    return true;
  }

  return {
    findNext: (term: string, options: TerminalSearchOptions = {}) =>
      find(term, options, 1, true),
    findPrevious: (term: string, options: TerminalSearchOptions = {}) =>
      find(term, options, -1, true),
    onDidChangeResults(listener: (result: TerminalSearchResult) => void) {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    clearDecorations,
    refresh() {
      if (!query) return;
      dirty = true;
      if (refreshTimer === undefined) {
        refreshTimer = setTimeout(
          () => find(query, { incremental: true, caseSensitive }, 1, false),
          200,
        );
      }
    },
    dispose() {
      cancelRefresh();
      listeners.clear();
    },
  };
}
