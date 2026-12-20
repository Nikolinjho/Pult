import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useTranslate } from "@/lib/i18n";
import { cn } from "@pult/shared-ui/lib/utils";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import {
  PALETTE_ACTION_BUCKETS,
  type PaletteAction,
} from "@/lib/command-palette/palette-action";
import { paletteActionIdForCommand } from "@/lib/command-palette/palette-app-commands";
import {
  rankPaletteActions,
  type RankedPaletteAction,
} from "@/lib/command-palette/palette-ranking";
import { usePaletteNavigationActions } from "@/lib/command-palette/use-palette-actions";
import type { PluginSettingsCandidate } from "@/components/settings/plugin-settings-entries";
import {
  PALETTE_SECTION_LABEL_CLASS,
  PaletteCursor,
  PaletteShell,
  PaletteShortcut,
} from "./PaletteShell";
import { COMMAND_PALETTE_INPUT } from "./PaletteInputBand";
import { isImeComposing, isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

const DRILL_IN_ACTION_IDS: ReadonlySet<string> = new Set([
  paletteActionIdForCommand("thread.search"),
  paletteActionIdForCommand("thread.searchHistory"),
]);

export interface CommandPaletteBodyProps {
  actions: readonly PaletteAction[];
  installedPlugins: readonly PluginSettingsCandidate[];
  recents: readonly string[];
  query: string;
  onQueryChange: (value: string) => void;
  onChoose: (action: PaletteAction) => void;
}

export function CommandPaletteBody({
  actions,
  installedPlugins,
  recents,
  query,
  onQueryChange,
  onChoose,
}: CommandPaletteBodyProps) {
  const t = useTranslate();
  const isCompactViewport = useIsCompactViewport();
  const listId = useId();
  const optionIdPrefix = useId();
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const navigationActions = usePaletteNavigationActions(installedPlugins);

  const availableActions = useMemo<readonly PaletteAction[]>(
    () => [...actions, ...navigationActions],
    [actions, navigationActions],
  );
  const commandQuery = query.startsWith(">") ? query.slice(1) : query;
  const ranked = useMemo(
    () =>
      rankPaletteActions({
        actions: availableActions,
        query: commandQuery,
        recentIds: recents,
      }),
    [availableActions, commandQuery, recents],
  );
  const isGroupedRoot = commandQuery.trim() === "";
  const rootGroups = useMemo(() => {
    const groups = PALETTE_ACTION_BUCKETS.map((bucket) => ({
      bucket,
      entries: ranked.filter((entry) => entry.action.bucket === bucket),
    })).filter((group) => group.entries.length > 0);
    return groups.map((group, index) => ({
      ...group,
      startIndex: groups
        .slice(0, index)
        .reduce((total, prior) => total + prior.entries.length, 0),
    }));
  }, [ranked]);
  const visibleEntries = useMemo(
    () =>
      isGroupedRoot ? rootGroups.flatMap((group) => group.entries) : ranked,
    [isGroupedRoot, ranked, rootGroups],
  );
  const activeIndex =
    visibleEntries.length === 0
      ? -1
      : Math.min(highlightedIndex, visibleEntries.length - 1);

  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollOnNextHighlightRef = useRef(false);
  useEffect(() => {
    if (!scrollOnNextHighlightRef.current) return;
    scrollOnNextHighlightRef.current = false;
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (isImeComposing(event)) return;
      if (visibleEntries.length === 0) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        scrollOnNextHighlightRef.current = true;
        setHighlightedIndex((current) =>
          current + 1 >= visibleEntries.length ? 0 : current + 1,
        );
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        scrollOnNextHighlightRef.current = true;
        setHighlightedIndex((current) =>
          current <= 0 ? visibleEntries.length - 1 : current - 1,
        );
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        scrollOnNextHighlightRef.current = true;
        setHighlightedIndex(0);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        scrollOnNextHighlightRef.current = true;
        setHighlightedIndex(visibleEntries.length - 1);
        return;
      }
      if (isNonImeKey(event, "Enter")) {
        const choice = visibleEntries[activeIndex];
        if (choice === undefined) return;
        event.preventDefault();
        onChoose(choice.action);
      }
    },
    [activeIndex, onChoose, visibleEntries],
  );

  return (
    <PaletteShell
      activeDescendantId={
        activeIndex === -1 ? undefined : `${optionIdPrefix}-${activeIndex}`
      }
      inputDescription={t(COMMAND_PALETTE_INPUT.description)}
      inputLabel={t(COMMAND_PALETTE_INPUT.label)}
      listId={listId}
      listLabel={t("Commands")}
      listRef={listRef}
      onInputChange={(value) => {
        onQueryChange(value);
        setHighlightedIndex(0);
        if (listRef.current !== null) listRef.current.scrollTop = 0;
      }}
      onInputKeyDown={handleKeyDown}
      placeholder={t(COMMAND_PALETTE_INPUT.placeholder)}
      value={query}
    >
      {!isGroupedRoot && visibleEntries.length === 0 ? (
        <p className="px-3 py-4 text-center text-sm text-muted-foreground">
          {t("No matching commands")}
        </p>
      ) : isGroupedRoot ? (
        rootGroups.map((group) => {
          const labelId = `${optionIdPrefix}-${group.bucket.toLowerCase()}-label`;
          return (
            <div
              key={group.bucket}
              role="group"
              aria-labelledby={labelId}
              data-palette-bucket={group.bucket}
            >
              <div id={labelId} className={PALETTE_SECTION_LABEL_CLASS}>
                {t(group.bucket)}
              </div>
              {group.entries.map((entry, index) => {
                const visibleIndex = group.startIndex + index;
                return (
                  <PaletteRow
                    key={entry.action.id}
                    entry={entry}
                    id={`${optionIdPrefix}-${visibleIndex}`}
                    isActive={visibleIndex === activeIndex}
                    isDrillIn={DRILL_IN_ACTION_IDS.has(entry.action.id)}
                    showShortcut={!isCompactViewport}
                    onActivate={() => {
                      setHighlightedIndex(visibleIndex);
                    }}
                    onSelect={() => onChoose(entry.action)}
                  />
                );
              })}
            </div>
          );
        })
      ) : (
        visibleEntries.map((entry, index) => (
          <PaletteRow
            key={entry.action.id}
            entry={entry}
            matchedByKeyword={entry.positions.length === 0}
            id={`${optionIdPrefix}-${index}`}
            isActive={index === activeIndex}
            isDrillIn={DRILL_IN_ACTION_IDS.has(entry.action.id)}
            showShortcut={!isCompactViewport}
            onActivate={() => {
              setHighlightedIndex(index);
            }}
            onSelect={() => onChoose(entry.action)}
          />
        ))
      )}
    </PaletteShell>
  );
}

function PaletteRow({
  entry,
  id,
  isActive,
  isDrillIn,
  matchedByKeyword = false,
  showShortcut,
  onActivate,
  onSelect,
}: {
  entry: RankedPaletteAction;
  id: string;
  isActive: boolean;
  isDrillIn: boolean;
  matchedByKeyword?: boolean;
  showShortcut: boolean;
  onActivate: () => void;
  onSelect: () => void;
}) {
  const t = useTranslate();
  const metadataGroup =
    entry.action.group === "Browser" || entry.action.id.startsWith("plugin:")
      ? entry.action.group
      : null;
  const title = isDrillIn ? `${entry.action.title}…` : entry.action.title;
  const shortcut = showShortcut ? entry.action.shortcut : null;
  const hasTrailing = metadataGroup !== null || shortcut !== null || isDrillIn;
  return (
    <div
      id={id}
      role="option"
      aria-selected={isActive}
      data-palette-action-kind={isDrillIn ? "drill-in" : "terminal"}
      className={cn(
        "flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm outline-none",
        "relative isolate motion-safe:transition-colors motion-safe:duration-150",
        isActive && "bg-state-hover text-foreground",
      )}
      onPointerMove={onActivate}
      onClick={onSelect}
    >
      {isActive && <PaletteCursor />}
      <span
        className={cn(
          "min-w-0 truncate motion-safe:transition-transform motion-safe:duration-200",
          isActive && "motion-safe:translate-x-1",
        )}
      >
        <HighlightedTitle title={title} positions={entry.positions} />
        {matchedByKeyword ? (
          <span className="block truncate text-xs text-muted-foreground">
            {t("Matched by keyword")}
          </span>
        ) : null}
      </span>
      {hasTrailing ? (
        <span
          className={cn(
            "ml-auto flex shrink-0 items-center gap-2 motion-safe:transition-transform motion-safe:duration-200",
            isActive && "motion-safe:-translate-x-1",
          )}
        >
          {metadataGroup === null ? null : (
            <span className="text-xs text-muted-foreground">
              {metadataGroup === "Browser" ? t("Browser") : metadataGroup}
            </span>
          )}
          {shortcut === null ? null : (
            <PaletteShortcut>{shortcut.label}</PaletteShortcut>
          )}
          {isDrillIn ? (
            <span className="sr-only">{t("Opens a search view")}</span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

function HighlightedTitle({
  title,
  positions,
}: {
  title: string;
  positions: readonly number[];
}) {
  if (positions.length === 0) return <>{title}</>;
  const emphasized = new Set(positions);
  return (
    <>
      {[...title].map((character, index) =>
        emphasized.has(index) ? (
          <span key={index} className="font-semibold text-foreground">
            {character}
          </span>
        ) : (
          <span key={index}>{character}</span>
        ),
      )}
    </>
  );
}
