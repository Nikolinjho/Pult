import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useAtom } from "jotai";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import { Button } from "@pult/shared-ui/button";
import {
  CHECKBOX_FILTER_TRIGGER_CLASS,
  CheckboxFilterPicker,
  checkboxFilterSummary,
  type CheckboxFilterSelection,
} from "@pult/shared-ui/checkbox-filter-picker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { Icon } from "@pult/shared-ui/icon";
import { ListViewMenuRadioItem } from "@pult/shared-ui/list-view-menu";
import { cn } from "@pult/shared-ui/lib/utils";
import { isImeComposing, isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { PaletteSearchDate } from "./PaletteSearchDate";
import { useRouteNavigate } from "@/components/ui/app-route-anchor";
import { ThreadTitle } from "@/components/thread/ThreadTitleMentions";
import { useSidebarNavigation } from "@/hooks/queries/sidebar-navigation-query";
import { useSystemProviders } from "@/hooks/queries/system-queries";
import {
  hasHistorySearchableQuery,
  useHistorySearch,
  useHistorySearchIndex,
} from "@/hooks/queries/history-search-queries";
import {
  buildHistorySearchRows,
  HISTORY_TIME_RANGES,
  historySearchNotice,
  historyTimeRangeLabel,
  historyTimeRangeSince,
  type HistorySearchNotice,
  type HistorySearchRow,
} from "@/lib/command-palette/palette-history-search";
import {
  historyAgentFilterAtom,
  historyProjectFilterAtom,
  historyTimeRangeAtom,
} from "@/lib/command-palette/palette-preferences";
import { useTranslate } from "@/lib/i18n";
import { getSettingsRoutePath, getThreadRoutePath } from "@/lib/route-paths";
import { PaletteStatusMessage } from "./ThreadSearchPalettePlaceholder";
import { PaletteCursor, PaletteShell } from "./PaletteShell";

export const HISTORY_SEARCH_INPUT = {
  label: "Search history",
  placeholder: "Describe what you are looking for…",
};

export function historySearchModeChip(onExit: () => void, isCompact: boolean) {
  return {
    icon: "Brain" as const,
    label: "History",
    clearLabel: "Return to commands",
    onClear: onExit,
    hideShortcut: isCompact,
  };
}

function TimeRangePicker({
  value,
  onChange,
}: {
  value: (typeof HISTORY_TIME_RANGES)[number]["value"];
  onChange: (value: (typeof HISTORY_TIME_RANGES)[number]["value"]) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Filter by time"
          className={cn(
            CHECKBOX_FILTER_TRIGGER_CLASS,
            value === "any"
              ? "text-muted-foreground hover:text-foreground"
              : "font-medium text-foreground",
          )}
        >
          <Icon name="Clock" className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">
            {historyTimeRangeLabel(value)}
          </span>
          <Icon
            name="ChevronDown"
            className="size-3 shrink-0 text-muted-foreground"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" mobileTitle="Time">
        {HISTORY_TIME_RANGES.map((range) => (
          <ListViewMenuRadioItem
            key={range.value}
            checked={range.value === value}
            onSelect={() => onChange(range.value)}
          >
            {range.label}
          </ListViewMenuRadioItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NoticeBand({
  notice,
  onOpenSettings,
}: {
  notice: HistorySearchNotice;
  onOpenSettings: () => void;
}) {
  if (notice.kind === "none") return null;
  if (notice.kind === "indexing") {
    const percent =
      notice.total === 0 ? 100 : Math.floor((notice.indexed / notice.total) * 100);
    return (
      <div
        className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground"
        data-history-search-notice="indexing"
      >
        <span className="min-w-0 truncate">
          Indexing history: {notice.indexed.toLocaleString()} of{" "}
          {notice.total.toLocaleString()} messages
        </span>
        <span
          aria-hidden
          className="h-1 w-24 shrink-0 overflow-hidden rounded-full bg-state-hover"
        >
          <span
            className="block h-full rounded-full bg-success-foreground"
            style={{ width: `${percent}%` }}
          />
        </span>
      </div>
    );
  }
  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground"
      data-history-search-notice={notice.kind}
    >
      <Icon
        name={notice.kind === "error" ? "AlertTriangle" : "Info"}
        className="size-3.5 shrink-0"
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate" title={notice.message}>
        {notice.kind === "setup"
          ? "Showing keyword matches. Search by meaning needs an embedding service."
          : `Search by meaning failed: ${notice.message}`}
      </span>
      {notice.kind === "setup" ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 shrink-0 px-1.5 text-xs"
          onClick={onOpenSettings}
        >
          Set up
        </Button>
      ) : null}
    </div>
  );
}

function HistorySearchResultRow({ row }: { row: HistorySearchRow }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex min-w-0 items-center gap-2">
        <ThreadTitle
          title={row.title}
          highlightRanges={[]}
          className="min-w-0 flex-1 truncate font-medium text-foreground"
        />
        <span className="shrink-0 text-xs tabular-nums text-subtle-foreground">
          {row.matchLabel}
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span
          className="min-w-0 flex-1 truncate text-xs leading-4 text-subtle-foreground"
          data-history-search-metadata
        >
          {row.metadata}
        </span>
        <PaletteSearchDate timestamp={row.timestamp} />
      </span>
      <ThreadTitle
        title={row.snippet.text}
        highlightRanges={row.snippet.highlightRanges}
        className="mt-0.5 line-clamp-2 text-xs leading-4 text-muted-foreground"
        data-history-search-snippet
      />
    </span>
  );
}

export function HistorySearchPaletteMode({
  query,
  onQueryChange: setQuery,
  onExit,
  runAfterClose,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  onExit: () => void;
  runAfterClose: (run: () => void) => void;
}) {
  const t = useTranslate();
  const listId = useId();
  const optionIdPrefix = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const navigate = useRouteNavigate();
  const isCompact = useIsCompactViewport();
  const [now] = useState(() => Date.now());
  const [projectSelection, setProjectSelection] = useAtom(
    historyProjectFilterAtom,
  );
  const [agentSelection, setAgentSelection] = useAtom(historyAgentFilterAtom);
  const [timeRange, setTimeRange] = useAtom(historyTimeRangeAtom);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const navigation = useSidebarNavigation();
  const providers = useSystemProviders();
  const index = useHistorySearchIndex();

  const projectOptions = useMemo(
    () =>
      [
        ...(navigation.data?.projects ?? []),
        ...(navigation.data === undefined
          ? []
          : [navigation.data.personalProject]),
      ].map((project) => ({ value: project.id, label: project.name })),
    [navigation.data],
  );
  const agentOptions = useMemo(
    () =>
      (providers.data ?? []).map((provider) => ({
        value: provider.id,
        label: provider.displayName,
      })),
    [providers.data],
  );
  const projectNamesById = useMemo(
    () => new Map(projectOptions.map((option) => [option.value, option.label])),
    [projectOptions],
  );
  const providerNamesById = useMemo(
    () => new Map(agentOptions.map((option) => [option.value, option.label])),
    [agentOptions],
  );
  const filters = useMemo(
    () => ({
      query,
      projectIds: projectSelection,
      providerIds: agentSelection,
      since: historyTimeRangeSince(timeRange, now),
      includeArchived: true,
    }),
    [agentSelection, now, projectSelection, query, timeRange],
  );
  const search = useHistorySearch(filters);
  const rows = useMemo(
    () =>
      buildHistorySearchRows({
        response: search.data,
        projectNamesById,
        providerNamesById,
        now,
      }),
    [now, projectNamesById, providerNamesById, search.data],
  );
  const notice = historySearchNotice({
    semantic: search.data?.semantic ?? index.data?.semantic ?? null,
    index:
      index.data === undefined || index.data.semantic.kind !== "ready"
        ? null
        : index.data,
  });
  if (rows.length === 0 && highlightedIndex !== 0) setHighlightedIndex(0);
  const activeIndex =
    rows.length === 0 ? -1 : Math.min(highlightedIndex, rows.length - 1);
  const scrollOnNextHighlightRef = useRef(false);
  useEffect(() => {
    if (!scrollOnNextHighlightRef.current) return;
    scrollOnNextHighlightRef.current = false;
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const openRow = useCallback(
    (row: HistorySearchRow) => {
      runAfterClose(() =>
        navigate(
          getThreadRoutePath({ projectId: row.projectId, threadId: row.threadId }),
          {
            state:
              row.messageSeq === null
                ? undefined
                : { searchMessageSeq: row.messageSeq, searchThreadId: row.threadId },
          },
        ),
      );
    },
    [navigate, runAfterClose],
  );
  const openSettings = useCallback(() => {
    runAfterClose(() => navigate(getSettingsRoutePath("ai-services")));
  }, [navigate, runAfterClose]);

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (
      isNonImeKey(event, "Escape") ||
      (event.key === "Backspace" && query.length === 0)
    ) {
      event.preventDefault();
      event.stopPropagation();
      onExit();
      return;
    }
    if (rows.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      scrollOnNextHighlightRef.current = true;
      setHighlightedIndex(
        event.key === "ArrowDown"
          ? (activeIndex + 1) % rows.length
          : activeIndex <= 0
            ? rows.length - 1
            : activeIndex - 1,
      );
      return;
    }
    if (isNonImeKey(event, "Enter")) {
      const row = rows[activeIndex];
      if (row === undefined) return;
      event.preventDefault();
      openRow(row);
    }
  };

  const searchable = hasHistorySearchableQuery(query);
  let emptyMessage: string | null = null;
  if (rows.length === 0) {
    emptyMessage = !searchable
      ? "Describe a change, a bug, or a decision to find the thread"
      : search.isPending
        ? "Searching history"
        : search.isError
          ? "Couldn’t search history"
          : "No matching threads";
  }
  const serviceName =
    search.data?.semantic.kind === "ready"
      ? search.data.semantic.serviceName
      : index.data?.semantic.kind === "ready"
        ? index.data.semantic.serviceName
        : null;

  return (
    <PaletteShell
      activeDescendantId={
        activeIndex < 0 ? undefined : `${optionIdPrefix}-${activeIndex}`
      }
      inputDescription={t(
        "Enter opens the thread at that message. Use Escape to return to commands.",
      )}
      inputLabel={t(HISTORY_SEARCH_INPUT.label)}
      inputRef={inputRef}
      listId={listId}
      listLabel={t("History search results")}
      listRef={listRef}
      modeChip={historySearchModeChip(onExit, isCompact)}
      onInputChange={(value) => {
        setQuery(value);
        setHighlightedIndex(0);
        if (listRef.current !== null) listRef.current.scrollTop = 0;
      }}
      onInputKeyDown={handleInputKeyDown}
      placeholder={t(HISTORY_SEARCH_INPUT.placeholder)}
      value={query}
      toolbar={
        <div className="border-b border-border bg-background" data-history-search-toolbar>
          <div className="flex min-w-0 items-center gap-1 px-2 py-1">
            <CheckboxFilterPicker
              label="Projects"
              allLabel="All projects"
              triggerLabel={checkboxFilterSummary(projectSelection, projectOptions, {
                all: "All projects",
                none: "No projects",
                many: (count) => `${count} projects`,
              })}
              triggerIcon="Folder"
              options={projectOptions}
              selection={projectSelection}
              onChange={(next: CheckboxFilterSelection) =>
                setProjectSelection(next === null ? null : [...next])
              }
              searchPlaceholder="Search projects…"
              emptyText="No projects match."
            />
            <TimeRangePicker value={timeRange} onChange={setTimeRange} />
            <CheckboxFilterPicker
              label="Agents"
              allLabel="Any agent"
              triggerLabel={checkboxFilterSummary(agentSelection, agentOptions, {
                all: "Any agent",
                none: "No agents",
                many: (count) => `${count} agents`,
              })}
              triggerIcon="Bot"
              options={agentOptions}
              selection={agentSelection}
              onChange={(next: CheckboxFilterSelection) =>
                setAgentSelection(next === null ? null : [...next])
              }
              searchPlaceholder="Search agents…"
              emptyText="No agents match."
            />
            <span className="ml-auto hidden min-w-0 truncate pl-2 text-xs text-subtle-foreground sm:block">
              {serviceName === null ? "By keywords" : `By meaning · ${serviceName}`}
            </span>
          </div>
          <NoticeBand notice={notice} onOpenSettings={openSettings} />
        </div>
      }
      footer={
        isCompact ? null : (
          <div className="border-t border-border px-3 py-1.5 text-xs text-subtle-foreground">
            ↑↓ to move · Enter opens the thread at that message
          </div>
        )
      }
    >
      {emptyMessage !== null ? (
        <PaletteStatusMessage>{t(emptyMessage)}</PaletteStatusMessage>
      ) : (
        rows.map((row, rowIndex) => (
          <div
            key={row.id}
            id={`${optionIdPrefix}-${rowIndex}`}
            role="option"
            aria-selected={rowIndex === activeIndex}
            className={cn(
              "flex min-w-0 cursor-pointer select-none rounded-md px-2 py-1.5 text-left text-sm",
              "relative isolate motion-safe:transition-colors motion-safe:duration-150",
              rowIndex === activeIndex && "bg-state-hover text-foreground",
            )}
            onClick={() => openRow(row)}
            onPointerMove={() => setHighlightedIndex(rowIndex)}
            data-history-search-row
          >
            {rowIndex === activeIndex && <PaletteCursor />}
            <HistorySearchResultRow row={row} />
          </div>
        ))
      )}
    </PaletteShell>
  );
}
