import {
  useId,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@pult/shared-ui/lib/utils";
import { CONTROL_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import { useLanguage, useTranslate } from "@/lib/i18n";

import type { ContextCategory, ContextSnapshot } from "@pult/domain";
import {
  allocateCategoryCells,
  CONTEXT_METER_CELL_COUNT,
  countFilledCells,
  formatCategoryTokenCount,
} from "./thread-context-window-usage.js";

type ContextWindowDetails = Pick<ContextSnapshot, "categories">;

export interface CategoryHighlight {
  activeId: string | null;
  onHover: (id: string | null) => void;
  onFocus: (id: string | null) => void;
}

const CATEGORY_COLORS = [
  "var(--ansi-4)",
  "var(--ansi-2)",
  "color-mix(in oklch, var(--ansi-3) 60%, var(--ansi-1))",
  "var(--ansi-5)",
  "var(--ansi-1)",
  "var(--ansi-6)",
  "var(--ansi-8)",
];

function usedCategories(details: ContextWindowDetails) {
  return details.categories
    .filter((category) => category.kind === "used")
    .map((category, index) => ({
      category,
      color: CATEGORY_COLORS[index % CATEGORY_COLORS.length]!,
    }))
    .sort((a, b) => b.category.tokens - a.category.tokens);
}

function categoryShare(tokens: number, capacity: number, language: string) {
  const percent = (tokens / capacity) * 100;
  return `${percent.toLocaleString(language, {
    maximumFractionDigits: percent < 10 ? 1 : 0,
  })}%`;
}

function categoryHighlightProps(id: string, highlight: CategoryHighlight) {
  return {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== "touch") highlight.onHover(id);
    },
    onPointerLeave: () => highlight.onHover(null),
    onPointerCancel: () => highlight.onHover(null),
    onFocus: () => {
      highlight.onHover(null);
      highlight.onFocus(id);
    },
    onBlur: () => highlight.onFocus(null),
  };
}

export function ThreadContextWindowMeter({
  label,
  usedTokens,
  capacity,
  thresholdTokens,
  toneClass,
  details,
  highlight,
  onSelect,
}: {
  label: string;
  usedTokens: number;
  capacity: number;
  thresholdTokens: number | null;
  toneClass: string;
  details: ContextWindowDetails | null;
  highlight: CategoryHighlight;
  onSelect: (id: string) => void;
}) {
  const categories = details ? usedCategories(details) : [];
  const allocation = allocateCategoryCells(
    categories.map(({ category }) => category.tokens),
    capacity,
  );
  const owners = categories.flatMap(({ category, color }, index) =>
    Array.from({ length: allocation[index]! }, () => ({
      id: category.id,
      color,
    })),
  );
  const filled = details
    ? owners.length
    : countFilledCells(usedTokens, capacity);
  const reserveStart =
    thresholdTokens === null
      ? CONTEXT_METER_CELL_COUNT
      : (thresholdTokens / capacity) * CONTEXT_METER_CELL_COUNT;
  return (
    <div
      role="img"
      aria-label={label}
      data-context-meter=""
      className="flex h-6 items-end max-md:pointer-coarse:h-8"
    >
      {Array.from({ length: CONTEXT_METER_CELL_COUNT }, (_, index) => {
        const owner = owners[index];
        const active = owner !== undefined && owner.id === highlight.activeId;
        const dimmed = highlight.activeId !== null && !active;
        const reserved = index >= filled && index + 0.5 > reserveStart;
        return (
          <span
            key={index}
            data-context-category={owner?.id}
            data-context-reserve={reserved ? "" : undefined}
            className={cn(
              "flex h-full min-w-0 flex-1 items-end px-px",
              owner && "cursor-pointer",
            )}
            onPointerEnter={
              owner &&
              ((event) => {
                if (event.pointerType !== "touch") highlight.onHover(owner.id);
              })
            }
            onPointerLeave={owner && (() => highlight.onHover(null))}
            onClick={owner && (() => onSelect(owner.id))}
          >
            <span
              className={cn(
                "h-4/5 w-full origin-bottom rounded-full motion-safe:transition-[opacity,transform] motion-safe:duration-150",
                index < filled
                  ? !owner && cn("bg-current", toneClass)
                  : !reserved && "bg-border",
                active && "scale-y-125",
                dimmed && "opacity-20",
              )}
              style={
                owner
                  ? { backgroundColor: owner.color }
                  : reserved
                    ? {
                        backgroundImage:
                          "repeating-linear-gradient(135deg, var(--subtle-foreground) 0 1px, transparent 1px 3px)",
                      }
                    : undefined
              }
            />
          </span>
        );
      })}
    </div>
  );
}

export function ContextWindowReveal({
  open,
  id,
  children,
}: {
  open: boolean;
  id: string;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      aria-hidden={!open}
      inert={!open}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

function Disclosure({ expanded }: { expanded: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      aria-hidden="true"
      data-icon-root=""
      className={cn(
        "size-3 shrink-0 text-muted-foreground transition-transform duration-200 ease-out motion-reduce:transition-none",
        expanded && "rotate-90",
      )}
    >
      <path d="m6 4 4 4-4 4" />
    </svg>
  );
}

function EntryList({
  entries,
  translateLabels,
}: {
  entries: readonly { id: string; label: string; tokens: number }[];
  translateLabels: boolean;
}) {
  const t = useTranslate();
  const language = useLanguage();
  return (
    <div className="space-y-1 pt-0.5 pr-7 pb-2 pl-6.5 text-xs text-muted-foreground max-md:pointer-coarse:text-sm">
      {entries.map((entry) => (
        <div key={entry.id} className="flex items-baseline gap-3">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {translateLabels ? t(entry.label) : entry.label}
          </span>
          <span className="shrink-0 tabular-nums">
            {formatCategoryTokenCount(entry.tokens, language)}
          </span>
        </div>
      ))}
    </div>
  );
}

const ROW_CLASS =
  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none max-md:pointer-coarse:min-h-11 max-md:pointer-coarse:text-sm";

function CategoryRow({
  category,
  color,
  capacity,
  highlight,
}: {
  category: ContextCategory;
  color: string;
  capacity: number;
  highlight: CategoryHighlight | null;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const hasItems = category.entries.length > 0;
  const active = highlight?.activeId === category.id;
  const highlightProps =
    highlight && categoryHighlightProps(category.id, highlight);
  const summary = (
    <>
      <span
        aria-hidden="true"
        className="size-2.5 shrink-0 rounded-[3px]"
        style={{ backgroundColor: color }}
      />
      <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">
        {t(category.label)}
      </span>
      <span className="shrink-0 tabular-nums">
        {formatCategoryTokenCount(category.tokens, language)}
      </span>
      <span className="w-9 shrink-0 text-right tabular-nums text-muted-foreground">
        {categoryShare(category.tokens, capacity, language)}
      </span>
      {hasItems ? (
        <Disclosure expanded={expanded} />
      ) : (
        <span aria-hidden="true" className="size-3 shrink-0" />
      )}
    </>
  );
  const className = cn(
    ROW_CLASS,
    CONTROL_HOVER_TRANSITION,
    active && "bg-state-hover",
  );
  function focusRow(event: MouseEvent<HTMLElement>) {
    if (highlight) event.currentTarget.focus({ preventScroll: true });
  }

  return (
    <div>
      {hasItems ? (
        <button
          type="button"
          {...highlightProps}
          data-context-row={category.id}
          className={cn(className, "cursor-pointer")}
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={(event) => {
            focusRow(event);
            setExpanded((value) => !value);
          }}
        >
          {summary}
        </button>
      ) : (
        <div
          {...highlightProps}
          data-context-row={category.id}
          className={className}
          tabIndex={highlight ? 0 : undefined}
          onClick={focusRow}
        >
          {summary}
        </div>
      )}
      {hasItems ? (
        <ContextWindowReveal id={contentId} open={expanded}>
          <EntryList
            entries={category.entries}
            translateLabels={
              category.label === "Messages" ||
              category.label === "System prompt"
            }
          />
        </ContextWindowReveal>
      ) : null}
    </div>
  );
}

function DeferredSummary({
  categories,
}: {
  categories: readonly ContextCategory[];
}) {
  const t = useTranslate();
  const language = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const total = categories.reduce((sum, { tokens }) => sum + tokens, 0);
  return (
    <div className="mt-1 text-muted-foreground">
      <div className="mx-2 border-t border-border-hairline pb-1" />
      <button
        type="button"
        className={cn(
          ROW_CLASS,
          CONTROL_HOVER_TRANSITION,
          "cursor-pointer hover:bg-state-hover",
        )}
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="min-w-0 flex-1 text-left">
          {t("On demand, takes no space")}
        </span>
        <span className="shrink-0 tabular-nums">
          {formatCategoryTokenCount(total, language)}
        </span>
        <Disclosure expanded={expanded} />
      </button>
      <ContextWindowReveal id={contentId} open={expanded}>
        {categories.map((category) => {
          const label = category.label.replace(/\s*\(deferred\)$/i, "");
          return (
            <div key={category.id}>
              <p className="flex items-baseline gap-3 pr-7 pl-2 text-xs max-md:pointer-coarse:text-sm">
                <span className="min-w-0 flex-1">{t(label)}</span>
                <span className="shrink-0 tabular-nums">
                  {formatCategoryTokenCount(category.tokens, language)}
                </span>
              </p>
              <EntryList entries={category.entries} translateLabels={false} />
            </div>
          );
        })}
      </ContextWindowReveal>
    </div>
  );
}

export function ThreadContextWindowDetails({
  details,
  capacity,
  highlight,
}: {
  details: ContextWindowDetails;
  capacity: number;
  highlight: CategoryHighlight;
}) {
  const t = useTranslate();
  const deferred = details.categories.filter(
    (category) => category.kind === "deferred" && category.tokens > 0,
  );
  return (
    <div
      role="group"
      aria-label={t("In context")}
      className="mt-2 max-h-[min(32rem,55dvh)] overflow-y-auto overscroll-contain px-1"
    >
      {usedCategories(details).map(({ category, color }) => (
        <CategoryRow
          key={category.id}
          category={category}
          capacity={capacity}
          color={color}
          highlight={category.tokens > 0 ? highlight : null}
        />
      ))}
      {deferred.length > 0 ? <DeferredSummary categories={deferred} /> : null}
    </div>
  );
}
