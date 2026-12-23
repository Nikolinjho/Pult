import { useDiffLanguage } from "@pult/shared-ui/git-diff/files-view";
import {
  DEFAULT_DIFF_FILE_FILTERS,
  hasDiffFileFilters,
  type DiffFileFilters,
} from "@pult/shared-ui/git-diff/file-filters";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@pult/shared-ui/button";
import { useMeasuredValue } from "@pult/shared-ui/hooks/use-measured-value";
import {
  COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
  COARSE_POINTER_COMPACT_ICON_SIZE_CLASS,
  COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS,
  COARSE_POINTER_TEXT_SM_CLASS,
} from "@pult/shared-ui/coarse-pointer-sizing";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { Icon } from "@pult/shared-ui/icon";
import { Skeleton } from "@pult/shared-ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import { DiffStatsTally } from "@pult/shared-ui/diff-stats-tally";
import {
  formatChangeSummary,
  renderChangeSummary,
} from "../workspace-change-summary.js";
import {
  formatCommitCount,
  formatCommitDate,
  formatCommitTime,
  groupCommitsByDay,
} from "./commit-days.js";
import type { CodeOverflowMode } from "@pult/plugin-sdk";
import type {
  CodeOverflowModeChangeHandler,
  GitDiffDisplayMode,
  GitDiffDisplayModeChangeHandler,
} from "./git-diff-view-preferences.js";
import { cn } from "@pult/shared-ui/lib/utils";
import type { GitDiffStats } from "@pult/shared-ui/git-diff/parsing";

const GIT_DIFF_SELECTOR_MENU_MIN_WIDTH = "20rem";

export interface GitDiffSelectionOption {
  value: string;
  label: string;
  monoPrefix?: string;
  authoredAt?: number;
}

type CommitSelectionOption = GitDiffSelectionOption & { authoredAt: number };

function isCommitOption(
  option: GitDiffSelectionOption,
): option is CommitSelectionOption {
  return option.authoredAt !== undefined;
}

function CommitTime({
  timestamp,
  label,
  className,
}: {
  timestamp: number;
  label: string;
  className?: string;
}) {
  const date = new Date(timestamp);
  return (
    <time
      dateTime={date.toISOString()}
      className={cn(
        "shrink-0 text-xs text-muted-foreground tabular-nums",
        className,
      )}
    >
      {label}
    </time>
  );
}

function GitDiffSelectorItem({
  option,
  isSelected,
  onChange,
}: {
  option: GitDiffSelectionOption;
  isSelected: boolean;
  onChange: (value: string) => void;
}) {
  const language = useDiffLanguage();
  return (
    <DropdownMenuItem
      onSelect={() => onChange(option.value)}
      className="flex items-center justify-between gap-2"
    >
      <span
        className="flex min-w-0 flex-1 items-baseline gap-2"
        title={
          option.monoPrefix
            ? `${option.monoPrefix} ${option.label}`
            : option.label
        }
      >
        {option.monoPrefix ? (
          <span className="shrink-0 font-mono text-muted-foreground">
            {option.monoPrefix}
          </span>
        ) : null}
        <span className="truncate">{option.label}</span>
      </span>
      {isCommitOption(option) ? (
        <CommitTime
          timestamp={option.authoredAt}
          label={formatCommitTime(option.authoredAt, language)}
        />
      ) : null}
      <Icon
        name="Check"
        className={cn(
          COARSE_POINTER_COMPACT_ICON_SIZE_CLASS,
          isSelected ? "opacity-100" : "opacity-0",
        )}
      />
    </DropdownMenuItem>
  );
}

function GitDiffSelectorItems({
  value,
  options,
  onChange,
}: Pick<GitDiffSelectorProps, "value" | "options" | "onChange">) {
  const language = useDiffLanguage();
  const [now] = useState(() => Date.now());
  const ranges = options.filter((option) => !isCommitOption(option));
  const days = groupCommitsByDay(options.filter(isCommitOption), now, language);
  const renderItem = (option: GitDiffSelectionOption) => (
    <GitDiffSelectorItem
      key={option.value}
      option={option}
      isSelected={option.value === value}
      onChange={onChange}
    />
  );
  return (
    <>
      {ranges.map(renderItem)}
      {days.length > 0 ? <DropdownMenuSeparator /> : null}
      {days.map((day) => (
        <DropdownMenuGroup key={day.key} aria-label={day.label}>
          <DropdownMenuLabel
            className={cn(
              "sticky top-0 z-10 bg-popover pt-2",
              day.isToday && "text-foreground",
            )}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="truncate">{day.label}</span>
              <span className="shrink-0 font-normal text-muted-foreground">
                {formatCommitCount(day.commits.length, language)}
              </span>
            </span>
          </DropdownMenuLabel>
          {day.commits.map(renderItem)}
        </DropdownMenuGroup>
      ))}
    </>
  );
}

interface GitDiffSelectorProps {
  value: string;
  options: readonly GitDiffSelectionOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  panelWidthPx: number;
}

function GitDiffSelector({
  value,
  options,
  onChange,
  disabled,
  panelWidthPx,
}: GitDiffSelectorProps) {
  const language = useDiffLanguage();
  const selectedOption = options.find((option) => option.value === value);
  const selectedLabel = selectedOption?.label ?? value;
  const selectedMonoPrefix = selectedOption?.monoPrefix;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className={cn(
            "@container/diff-selector h-8 w-full min-w-0 justify-between gap-2 rounded-lg border border-border bg-transparent px-2.5 font-normal max-md:pointer-coarse:h-10",
            COARSE_POINTER_TEXT_SM_CLASS,
            disabled && "opacity-60",
          )}
        >
          <span className="flex min-w-0 items-baseline gap-2">
            {selectedMonoPrefix ? (
              <span className="shrink-0 font-mono text-muted-foreground">
                {selectedMonoPrefix}
              </span>
            ) : null}
            <span className="truncate">{selectedLabel}</span>
          </span>
          {selectedOption !== undefined && isCommitOption(selectedOption) ? (
            <CommitTime
              timestamp={selectedOption.authoredAt}
              label={formatCommitDate(selectedOption.authoredAt, language)}
              className="ml-auto hidden @xs/diff-selector:inline"
            />
          ) : null}
          <Icon
            name="ChevronDown"
            className={cn(
              COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS,
              "text-muted-foreground",
            )}
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto"
        style={{
          maxWidth: `min(var(--radix-popper-available-width), max(${GIT_DIFF_SELECTOR_MENU_MIN_WIDTH}, ${panelWidthPx}px))`,
        }}
      >
        <GitDiffSelectorItems
          value={value}
          options={options}
          onChange={onChange}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MergeRequestDiffToolbar({
  mergeRequestLink,
  selectionValue,
  selectionOptions,
  onSelectionChange,
}: {
  mergeRequestLink: ReactNode;
  selectionValue: string;
  selectionOptions: readonly GitDiffSelectionOption[];
  onSelectionChange: (value: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null!);
  const rootWidth = useMeasuredValue(rootRef, readContentBoxWidth, 0);
  return (
    <div ref={rootRef} className="flex items-center gap-2 px-4 py-3">
      <GitDiffSelector
        value={selectionValue}
        options={selectionOptions}
        onChange={onSelectionChange}
        panelWidthPx={rootWidth}
      />
      {mergeRequestLink}
    </div>
  );
}

interface GitDiffToolbarProps {
  mergeRequestLink: ReactNode;
  selectionValue: string;
  selectionOptions: readonly GitDiffSelectionOption[];
  onSelectionChange: (value: string) => void;
  isSelectorDisabled: boolean;

  stats: GitDiffStats;
  isStatsLoading: boolean;
  totalFilesCount: number;
  isTruncated: boolean;

  fileFilter: string;
  filters: DiffFileFilters;
  onFiltersChange: (filters: DiffFileFilters) => void;
  extensionCounts: readonly (readonly [string, number])[];
  onFileFilterChange: (value: string) => void;

  isCollapseAllDisabled: boolean;
  collapseAllDisabledReason: "No changes" | null;
  onSetAllCollapsed: (collapsed: boolean) => void;

  displayMode: GitDiffDisplayMode;
  onDisplayModeChange: GitDiffDisplayModeChangeHandler;

  lineOverflowMode: CodeOverflowMode;
  onLineOverflowModeChange: CodeOverflowModeChangeHandler;

  ignoreWhitespace: boolean;
  onIgnoreWhitespaceChange: (ignoreWhitespace: boolean) => void;
}

function readContentBoxWidth(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return Math.max(
    0,
    element.clientWidth -
      (Number.parseFloat(style.paddingLeft) || 0) -
      (Number.parseFloat(style.paddingRight) || 0),
  );
}

export function GitDiffToolbar({
  mergeRequestLink,
  selectionValue,
  selectionOptions,
  onSelectionChange,
  isSelectorDisabled,
  stats,
  isStatsLoading,
  totalFilesCount,
  isTruncated,
  fileFilter,
  filters,
  onFiltersChange,
  extensionCounts,
  onFileFilterChange,
  isCollapseAllDisabled,
  collapseAllDisabledReason,
  onSetAllCollapsed,
  displayMode,
  onDisplayModeChange,
  lineOverflowMode,
  onLineOverflowModeChange,
  ignoreWhitespace,
  onIgnoreWhitespaceChange,
}: GitDiffToolbarProps) {
  const ru = useDiffLanguage() === "ru";
  const rootRef = useRef<HTMLDivElement>(null!);
  const rootWidth = useMeasuredValue(rootRef, readContentBoxWidth, 0);
  const changeTally = { ...stats, lineStatsComplete: true };
  const completeSummary = formatChangeSummary(changeTally, ru);
  const truncatedFilesLabel = ru
    ? `Файлов — ${stats.filesCount}+`
    : `${stats.filesCount}+ file${stats.filesCount === 1 ? "" : "s"}`;
  const hasShownLineChanges = stats.insertions > 0 || stats.deletions > 0;
  const isFiltering = Boolean(fileFilter.trim()) || hasDiffFileFilters(filters);
  const filteredFilesLabel = ru
    ? `Файлов — ${stats.filesCount} из ${totalFilesCount}${isTruncated ? "+" : ""}`
    : `${stats.filesCount} of ${totalFilesCount}${isTruncated ? "+" : ""} files`;

  return (
    <div ref={rootRef} className="px-4 pb-3 pt-3">
      <div
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
        data-testid="git-diff-toolbar-layout"
      >
        <div
          className={cn(
            "flex min-w-0 grow-[999] items-center gap-2",
            mergeRequestLink ? "basis-56" : "basis-48",
          )}
          data-testid="git-diff-toolbar-selector-slot"
        >
          <GitDiffSelector
            value={selectionValue}
            options={selectionOptions}
            onChange={onSelectionChange}
            disabled={isSelectorDisabled}
            panelWidthPx={rootWidth}
          />
          {mergeRequestLink}
        </div>
        <div
          className="flex min-w-0 flex-1 basis-auto flex-wrap items-center gap-x-3 gap-y-2"
          data-testid="git-diff-toolbar-details"
        >
          <span
            className={cn(
              "min-w-0 max-w-full shrink-0 truncate pl-2.5 text-muted-foreground",
              COARSE_POINTER_TEXT_SM_CLASS,
            )}
            data-testid="git-diff-toolbar-summary"
            title={
              isStatsLoading
                ? undefined
                : isFiltering
                  ? ru
                    ? `Под фильтр подходят ${stats.filesCount} из ${totalFilesCount}${isTruncated ? "+" : ""}`
                    : `${stats.filesCount} of ${totalFilesCount}${isTruncated ? "+" : ""} changed files match the filter`
                  : isTruncated
                    ? ru
                      ? `Показано файлов — ${stats.filesCount}. Добавлено строк — ${stats.insertions}, удалено — ${stats.deletions}`
                      : `Showing the first ${stats.filesCount} changed file${stats.filesCount === 1 ? "" : "s"}; shown slice: ${stats.insertions} insertion${stats.insertions === 1 ? "" : "s"}, ${stats.deletions} deletion${stats.deletions === 1 ? "" : "s"}`
                    : completeSummary
            }
          >
            {isStatsLoading ? (
              <Skeleton
                role="status"
                aria-label={ru ? "Загрузка изменений" : "Loading changes"}
                className="inline-block h-3 w-24 rounded-sm align-middle"
              />
            ) : isFiltering ? (
              <>
                {filteredFilesLabel}
                {hasShownLineChanges ? (
                  <>
                    {" · "}
                    <DiffStatsTally
                      insertions={stats.insertions}
                      deletions={stats.deletions}
                    />
                  </>
                ) : null}
              </>
            ) : isTruncated ? (
              <>
                {truncatedFilesLabel}
                {hasShownLineChanges ? (
                  <>
                    {ru ? " · показано " : " · shown "}
                    <DiffStatsTally
                      insertions={stats.insertions}
                      deletions={stats.deletions}
                    />
                  </>
                ) : null}
              </>
            ) : (
              renderChangeSummary(
                changeTally,
                ru,
                "max-md:pointer-coarse:sr-only",
              )
            )}
          </span>
          <div
            className="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-1"
            data-testid="git-diff-toolbar-actions"
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(
                    COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
                    "relative text-muted-foreground",
                  )}
                  disabled={isStatsLoading}
                  aria-label={ru ? "Фильтр файлов" : "Filter files"}
                  aria-pressed={isFiltering}
                >
                  <Icon name="Filter" />
                  {isFiltering ? (
                    <span className="absolute right-1 top-1 size-1.5 rounded-full bg-foreground" />
                  ) : null}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="max-h-80 overflow-y-auto min-w-48"
              >
                <DropdownMenuLabel>
                  {ru ? "Расширения файлов" : "File extensions"}
                </DropdownMenuLabel>
                <DropdownMenuCheckboxItem
                  checked={filters.selectedExtensions.length === 0}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={() =>
                    onFiltersChange({ ...filters, selectedExtensions: [] })
                  }
                >
                  {ru ? "Все типы" : "All types"}
                </DropdownMenuCheckboxItem>
                {extensionCounts.map(([extension, count]) => (
                  <DropdownMenuCheckboxItem
                    key={extension}
                    checked={filters.selectedExtensions.includes(extension)}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) =>
                      onFiltersChange({
                        ...filters,
                        selectedExtensions: checked
                          ? [...filters.selectedExtensions, extension]
                          : filters.selectedExtensions.filter(
                              (value) => value !== extension,
                            ),
                      })
                    }
                  >
                    <span className="flex w-full items-center justify-between gap-6">
                      <span>
                        {extension || (ru ? "Без расширения" : "No extension")}
                      </span>
                      <span className="rounded-full bg-muted px-1.5 text-muted-foreground tabular-nums">
                        {count}
                      </span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={filters.showDeleted}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={(showDeleted) =>
                    onFiltersChange({ ...filters, showDeleted })
                  }
                >
                  {ru ? "Удалённые файлы" : "Deleted files"}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={filters.showViewed}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={(showViewed) =>
                    onFiltersChange({ ...filters, showViewed })
                  }
                >
                  {ru ? "Просмотренные файлы" : "Viewed files"}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!isFiltering}
                  onSelect={() => {
                    onFiltersChange(DEFAULT_DIFF_FILE_FILTERS);
                    onFileFilterChange("");
                  }}
                >
                  {ru ? "Сбросить фильтры" : "Reset filters"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <TooltipProvider delayDuration={300}>
              {([true, false] as const).map((collapsed) => {
                const label = collapsed
                  ? ru
                    ? "Свернуть все файлы"
                    : "Collapse all files"
                  : ru
                    ? "Развернуть все файлы"
                    : "Expand all files";
                return (
                  <Tooltip key={label}>
                    <TooltipTrigger asChild>
                      <span
                        className="inline-flex shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        role={isCollapseAllDisabled ? "group" : undefined}
                        aria-label={isCollapseAllDisabled ? label : undefined}
                        tabIndex={isCollapseAllDisabled ? 0 : undefined}
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={cn(
                            COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
                            "text-muted-foreground",
                          )}
                          onClick={() => onSetAllCollapsed(collapsed)}
                          disabled={isCollapseAllDisabled}
                          aria-label={label}
                        >
                          <Icon name={collapsed ? "Minimize2" : "Maximize2"} />
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      {collapseAllDisabledReason && ru
                        ? "Нет изменений"
                        : (collapseAllDisabledReason ?? label)}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </TooltipProvider>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(
                    COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
                    "text-muted-foreground",
                  )}
                  aria-label={
                    ru ? "Настройки просмотра изменений" : "Diff settings"
                  }
                >
                  <Icon name="Settings" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuCheckboxItem
                  checked={displayMode === "unified"}
                  onCheckedChange={() => onDisplayModeChange("unified")}
                >
                  {ru ? "В одну колонку" : "Unified"}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={displayMode === "split"}
                  onCheckedChange={() => onDisplayModeChange("split")}
                >
                  {ru ? "В две колонки" : "Split"}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={lineOverflowMode === "wrap"}
                  onCheckedChange={(checked) =>
                    onLineOverflowModeChange(checked ? "wrap" : "scroll")
                  }
                >
                  {ru ? "Переносить строки" : "Wrap lines"}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={ignoreWhitespace}
                  onCheckedChange={onIgnoreWhitespaceChange}
                >
                  {ru ? "Скрыть изменения пробелов" : "Hide whitespace"}
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    </div>
  );
}
