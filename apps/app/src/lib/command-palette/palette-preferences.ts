import { atomWithStorage } from "jotai/utils";
import { createJsonLocalStorage } from "@/lib/browser-storage";
import { createThreadArchiveFilterAtom } from "@/lib/thread-lifecycle-filter";
import {
  HISTORY_TIME_RANGES,
  type HistoryTimeRange,
} from "./palette-history-search";

export const paletteThreadLifecyclesAtom = createThreadArchiveFilterAtom(
  "pult.palette.threadArchiveFilter",
);

export const PALETTE_THREAD_SORT_OPTIONS = [
  { value: "relevance", label: "Relevance" },
  { value: "updated", label: "Updated at" },
  { value: "created", label: "Created at" },
] as const;

export type PaletteThreadSort =
  (typeof PALETTE_THREAD_SORT_OPTIONS)[number]["value"];

function isPaletteThreadSort(value: unknown): value is PaletteThreadSort {
  return PALETTE_THREAD_SORT_OPTIONS.some((option) => option.value === value);
}

export const paletteThreadSortAtom = atomWithStorage<PaletteThreadSort>(
  "pult.palette.threadSort",
  "relevance",
  createJsonLocalStorage(isPaletteThreadSort),
  { getOnInit: true },
);

export type PaletteThreadSortDirection = "ascending" | "descending";

function isPaletteThreadSortDirection(
  value: unknown,
): value is PaletteThreadSortDirection {
  return value === "ascending" || value === "descending";
}

export const paletteThreadSortDirectionAtom =
  atomWithStorage<PaletteThreadSortDirection>(
    "pult.palette.threadSortDirection",
    "descending",
    createJsonLocalStorage(isPaletteThreadSortDirection),
    { getOnInit: true },
  );

function isOptionalIdList(value: unknown): value is string[] | null {
  return (
    value === null ||
    (Array.isArray(value) && value.every((entry) => typeof entry === "string"))
  );
}

export const historyProjectFilterAtom = atomWithStorage<string[] | null>(
  "pult.palette.historyProjects",
  null,
  createJsonLocalStorage(isOptionalIdList),
  { getOnInit: true },
);

export const historyAgentFilterAtom = atomWithStorage<string[] | null>(
  "pult.palette.historyAgents",
  null,
  createJsonLocalStorage(isOptionalIdList),
  { getOnInit: true },
);

function isHistoryTimeRange(value: unknown): value is HistoryTimeRange {
  return HISTORY_TIME_RANGES.some((range) => range.value === value);
}

export const historyTimeRangeAtom = atomWithStorage<HistoryTimeRange>(
  "pult.palette.historyTimeRange",
  "any",
  createJsonLocalStorage(isHistoryTimeRange),
  { getOnInit: true },
);
