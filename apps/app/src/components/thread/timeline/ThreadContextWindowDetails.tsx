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

type ContextWindowDetails = Pick<ContextSnapshot, "categories">;

interface CategoryHighlight {
  active: ContextCategory | undefined;
  onHover: (id: string | null) => void;
  onFocus: (id: string | null) => void;
}

const CATEGORY_COLORS = [
  "var(--ansi-4)",
  "var(--ansi-1)",
  "var(--ansi-3)",
  "var(--ansi-5)",
  "var(--ansi-6)",
  "var(--ansi-2)",
  "var(--ansi-8)",
];

function categoryShare(tokens: number, capacity: number, language: string) {
  const percent = ((tokens / capacity) * 100).toLocaleString(language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${percent}%`;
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

export function ThreadContextWindowSegments({
  details,
  modelContextWindow,
  visible,
  highlight,
}: {
  details: ContextWindowDetails;
  modelContextWindow: number;
  visible: boolean;
  highlight: CategoryHighlight;
}) {
  const t = useTranslate();
  const language = useLanguage();
  return (
    <div
      role="group"
      aria-label={t("In context")}
      aria-hidden={!visible}
      inert={!visible}
      className="absolute inset-0 flex"
    >
      {details.categories
        .filter((category) => category.kind === "used")
        .map((category, index) => {
          if (!category.tokens) return null;
          const dimmed =
            highlight.active && highlight.active.id !== category.id;
          return (
            <button
              key={category.id}
              type="button"
              disabled={!visible}
              aria-label={t(category.label)}
              aria-description={`${t("Tokens")} ${category.tokens.toLocaleString(language)} · ${categoryShare(category.tokens, modelContextWindow, language)}`}
              data-context-category={category.id}
              {...categoryHighlightProps(category.id, highlight)}
              onClick={(event) =>
                event.currentTarget.focus({ preventScroll: true })
              }
              className={cn(
                "relative h-full min-w-0 shrink-0 cursor-pointer focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring motion-safe:transition-[width,opacity] motion-safe:duration-200",
                dimmed && "opacity-20",
              )}
              style={{
                width: `${(category.tokens / modelContextWindow) * 100}%`,
              }}
            >
              <span
                className={cn(
                  "block size-full origin-left transition-transform duration-300 ease-out motion-reduce:transition-none",
                  !visible && "scale-x-0",
                  dimmed && "scale-y-75",
                )}
                style={{
                  backgroundColor:
                    CATEGORY_COLORS[index % CATEGORY_COLORS.length],
                  transitionDelay:
                    visible && !highlight.active
                      ? `${Math.min(index, 6) * 30}ms`
                      : undefined,
                }}
              />
            </button>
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

function CategoryRow({
  category,
  color,
  capacity,
  highlight,
}: {
  category: ContextCategory;
  color: string;
  capacity: number;
  highlight?: CategoryHighlight;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const hasItems = category.entries.length > 0;
  const inWindow = category.kind !== "deferred";
  const label = inWindow
    ? category.label
    : category.label.replace(/\s*\(deferred\)$/i, "");
  const active = highlight?.active?.id === category.id;
  const highlightProps =
    highlight && categoryHighlightProps(category.id, highlight);
  function handleClick(event: MouseEvent<HTMLElement>) {
    if (highlight) event.currentTarget.focus({ preventScroll: true });
    if (hasItems) setExpanded((value) => !value);
  }
  const summary = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "size-3 shrink-0 rounded-[3px] motion-safe:transition-transform motion-safe:duration-200",
          active && "scale-125",
          category.kind === "free" || category.kind === "reserved"
            ? "border border-border"
            : null,
        )}
        style={{
          backgroundColor: category.kind === "used" ? color : "var(--border)",
        }}
      />
      <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">
        {t(label)}
      </span>
      <span className="flex shrink-0 items-baseline gap-2 tabular-nums @max-[20rem]/context-window:flex-col @max-[20rem]/context-window:items-end @max-[20rem]/context-window:gap-0">
        <span>{category.tokens.toLocaleString(language)}</span>
        {inWindow ? (
          <span className="w-12 text-right text-xs text-muted-foreground">
            {categoryShare(category.tokens, capacity, language)}
          </span>
        ) : null}
      </span>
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
          !hasItems && "invisible",
        )}
      >
        <path d="m6 4 4 4-4 4" />
      </svg>
    </>
  );
  const summaryClassName = cn(
    "flex w-full items-center gap-2 rounded-xs py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:pointer-coarse:text-sm",
    category.kind === "used" ? "text-foreground" : "text-muted-foreground",
    CONTROL_HOVER_TRANSITION,
    "motion-reduce:transition-none",
    active && "bg-state-hover",
  );

  return (
    <div>
      {hasItems ? (
        <button
          type="button"
          {...highlightProps}
          className={cn(summaryClassName, "cursor-pointer")}
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={handleClick}
        >
          {summary}
        </button>
      ) : (
        <div
          {...highlightProps}
          className={summaryClassName}
          tabIndex={highlight ? 0 : undefined}
          onClick={highlight ? handleClick : undefined}
        >
          {summary}
        </div>
      )}
      {hasItems ? (
        <ContextWindowReveal id={contentId} open={expanded}>
          <div
            className={cn(
              "space-y-1 pb-2 pl-5 pr-5 text-xs text-muted-foreground max-md:pointer-coarse:text-sm",
              inWindow && "pr-[4.75rem] @max-[20rem]/context-window:pr-5",
            )}
          >
            {category.entries.map((item) => (
              <div key={item.id} className="flex items-baseline gap-3">
                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                  {label === "Messages" || label === "System prompt"
                    ? t(item.label)
                    : item.label}
                </span>
                <span className="shrink-0 tabular-nums">
                  {item.tokens.toLocaleString(language)}
                </span>
              </div>
            ))}
          </div>
        </ContextWindowReveal>
      ) : null}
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
  const language = useLanguage();
  const { active } = highlight;
  const used = details.categories.filter(
    (category) => category.kind === "used",
  );
  const remaining = details.categories.filter(
    (category) => category.kind === "free" || category.kind === "reserved",
  );
  const deferred = details.categories.filter(
    (category) => category.kind === "deferred",
  );

  return (
    <div className="mt-2">
      <div className="mx-2 border-t border-border-hairline pt-2 pb-1 text-xs font-medium max-md:mx-4">
        <h3 className={active ? "sr-only" : "text-muted-foreground"}>
          {t("In context")}
        </h3>
        {active ? (
          <div
            key={active.id}
            data-context-preview={active.id}
            className="flex items-center justify-between gap-2 text-foreground motion-safe:animate-in motion-safe:fade-in-25 motion-safe:slide-in-from-bottom-1 motion-safe:duration-200"
          >
            <span className="truncate">{t(active.label)}</span>
            <span className="shrink-0 tabular-nums">
              {active.tokens.toLocaleString(language)} ·{" "}
              {categoryShare(active.tokens, capacity, language)}
            </span>
          </div>
        ) : null}
      </div>
      <div className="max-h-[min(32rem,55dvh)] overflow-y-auto overscroll-contain">
        <div className="px-2 max-md:px-4">
          {used.map((category, index) => (
            <CategoryRow
              key={category.id}
              category={category}
              capacity={capacity}
              color={CATEGORY_COLORS[index % CATEGORY_COLORS.length]}
              highlight={category.tokens > 0 ? highlight : undefined}
            />
          ))}
          {remaining.length > 0 ? (
            <div className="mt-1 border-t border-border-hairline pt-1">
              {remaining.map((category) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  capacity={capacity}
                  color="var(--muted-foreground)"
                />
              ))}
            </div>
          ) : null}
          {deferred.length > 0 ? (
            <section className="mt-2 border-t border-border-hairline pt-2">
              <h3 className="text-xs font-medium text-muted-foreground">
                {t("Available on demand")}
              </h3>
              <p className="mt-1 mb-1 text-xs text-muted-foreground">
                {t("Loaded when needed. Excluded from current usage.")}
              </p>
              {deferred.map((category) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  capacity={capacity}
                  color="var(--muted-foreground)"
                />
              ))}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
