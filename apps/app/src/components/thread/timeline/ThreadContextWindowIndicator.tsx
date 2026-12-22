import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useLanguage, useTranslate } from "@/lib/i18n";
import {
  getAutoCompactEstimate,
  getCurrentContextSnapshot,
} from "@pult/thread-view";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pult/shared-ui/popover";
import type { ThreadContextWindowUsage } from "@pult/server-contract";
import { useHoverPopover } from "../../ui/hooks/use-hover-popover.js";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  calculateContextWindowUsagePercent,
  contextWindowFillPercent,
  formatCompactTokenCount,
  formatUsageCost,
} from "./thread-context-window-usage.js";

import {
  ContextWindowReveal,
  ThreadContextWindowDetails,
  ThreadContextWindowSegments,
} from "./ThreadContextWindowDetails.js";

interface ThreadContextWindowCardProps {
  usage: ThreadContextWindowUsage;
  className?: string;
  pinned?: boolean;
}

interface ThreadContextWindowIndicatorProps {
  usage: ThreadContextWindowUsage;
  defaultOpen?: boolean;
}

const CONTEXT_WINDOW_POPOVER_CLOSE_DELAY_MS = 60;
export function ThreadContextWindowCard({
  usage,
  className,
  pinned = false,
}: ThreadContextWindowCardProps) {
  const language = useLanguage();
  const t = useTranslate();
  const currentSnapshot = getCurrentContextSnapshot(usage);
  const details = usage.snapshot?.categories.length
    ? usage.snapshot
    : undefined;
  const stale = !!details && !currentSnapshot;
  const estimate = getAutoCompactEstimate(currentSnapshot);
  const [detailsExpanded, setDetailsExpanded] = useState(pinned);
  const [wasPinned, setWasPinned] = useState(pinned);
  if (pinned !== wasPinned) {
    setWasPinned(pinned);
    if (pinned) setDetailsExpanded(true);
  }
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const findCategory = (id: string | null) =>
    id === null
      ? undefined
      : details?.categories.find(
          (category) =>
            category.id === id &&
            category.kind === "used" &&
            category.tokens > 0,
        );
  const highlight = {
    active: findCategory(hoveredId) ?? findCategory(focusedId),
    onHover: setHoveredId,
    onFocus: setFocusedId,
  };
  const expanded = !!details && detailsExpanded;
  const detailsId = useId();
  const usedPercent = calculateContextWindowUsagePercent(usage);
  const toneClass =
    usedPercent >= 90
      ? "text-destructive-text"
      : usedPercent >= 75
        ? "text-warning-text"
        : "text-muted-foreground";

  const count = (value: number) => formatCompactTokenCount(value, language);
  const windowTokensLabel = count(usage.modelContextWindow);
  const titleLabel = t(
    usage.estimated ? "Estimated context" : "Context window",
  );
  const tokenCounts = (
    <span className="tabular-nums text-muted-foreground">
      {t("Tokens")}{" "}
      <span className={cn(expanded && "font-medium text-foreground")}>
        {count(usage.usedTokens)}
      </span>{" "}
      / {windowTokensLabel}
    </span>
  );
  const percentage = (
    <span className={cn("shrink-0 font-medium tabular-nums", toneClass)}>
      {t("{percent}% used").replace("{percent}", String(usedPercent))}
    </span>
  );

  return (
    <div
      className={cn(
        "@container/context-window w-56 rounded-md border bg-popover p-2 text-popover-foreground shadow-md max-md:pointer-coarse:px-4",
        (estimate || language === "ru") && "w-72",
        details &&
          "transition-[width] duration-200 ease-out motion-reduce:transition-none",
        expanded && "w-90",
        className,
      )}
    >
      <div className="flex flex-col gap-2 text-xs max-md:pointer-coarse:gap-3 max-md:pointer-coarse:text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={cn(
              "text-muted-foreground",
              expanded && "font-medium text-foreground",
            )}
          >
            {titleLabel}
          </span>
          {estimate ? tokenCounts : percentage}
        </div>
        {estimate ? (
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <span className="font-medium tabular-nums">
              {t("Until auto-compaction ≈ {count}").replace(
                "{count}",
                count(estimate.remainingTokens),
              )}
            </span>
            {percentage}
          </div>
        ) : null}
        <div className={cn("relative w-full", expanded && "order-2")}>
          <div
            className={cn(
              "relative h-1.5 overflow-hidden rounded-full bg-border transition-[height] duration-200 motion-reduce:transition-none max-md:pointer-coarse:h-2",
              expanded && "h-5 max-md:pointer-coarse:h-7",
            )}
          >
            <div
              className={cn(
                "h-full rounded-full bg-current motion-safe:transition-[width,opacity] motion-safe:duration-300 motion-safe:ease-out",
                toneClass,
                expanded && "opacity-0",
              )}
              style={{ width: `${contextWindowFillPercent(usage)}%` }}
            />
            {details ? (
              <ThreadContextWindowSegments
                details={details}
                modelContextWindow={details.contextWindowTokens}
                visible={expanded}
                highlight={highlight}
              />
            ) : null}
          </div>
          {estimate ? (
            <div
              aria-hidden="true"
              data-context-threshold=""
              className="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-warning-text"
              style={{
                left: `${(estimate.thresholdTokens / usage.modelContextWindow) * 100}%`,
              }}
            />
          ) : null}
        </div>
        {estimate ? (
          <div className="order-3 flex items-baseline gap-2 tabular-nums text-muted-foreground">
            <span>0</span>
            <span className="ml-auto text-warning-text">
              {t("Threshold {count}").replace(
                "{count}",
                count(estimate.thresholdTokens),
              )}
            </span>
            <span>{windowTokensLabel}</span>
          </div>
        ) : (
          <div
            className={cn(
              "flex items-baseline justify-between gap-2 tabular-nums text-muted-foreground",
              expanded && "order-1",
            )}
          >
            {tokenCounts}
            <span>
              {t("{percent}% left").replace(
                "{percent}",
                String(100 - usedPercent),
              )}
            </span>
          </div>
        )}
        {usage.cost ? (
          <div className="order-3 flex items-baseline justify-between gap-2 tabular-nums text-muted-foreground">
            <span>{t("Session cost")}</span>
            <span>{formatUsageCost(usage.cost, language)}</span>
          </div>
        ) : null}
      </div>
      {details ? (
        <div className="-mx-2 max-md:pointer-coarse:-mx-4">
          <ContextWindowReveal id={detailsId} open={detailsExpanded}>
            {stale ? (
              <p className="mt-2 px-2 text-xs text-muted-foreground max-md:pointer-coarse:px-4">
                {t("Breakdown measured {time}. Shares of {window}.")
                  .replace(
                    "{time}",
                    new Date(details.capturedAt).toLocaleString(language, {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    }),
                  )
                  .replace("{window}", count(details.contextWindowTokens))}
              </p>
            ) : null}
            <ThreadContextWindowDetails
              details={details}
              capacity={details.contextWindowTokens}
              highlight={highlight}
            />
          </ContextWindowReveal>
        </div>
      ) : null}
      {pinned && !details ? (
        <p className="mt-2 border-t border-border-hairline pt-2 text-xs text-muted-foreground">
          {t("No context breakdown yet. Not every provider reports it.")}
        </p>
      ) : null}
      {estimate ? (
        <p className="mt-2 border-t border-border-hairline pt-2 text-xs text-muted-foreground">
          {t("Estimate at the last measurement")}
        </p>
      ) : null}
      {details ? (
        <button
          type="button"
          className="ml-auto mt-2 flex cursor-pointer items-center gap-1.5 rounded-xs text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:pointer-coarse:mt-3 max-md:pointer-coarse:py-1 max-md:pointer-coarse:text-sm"
          aria-expanded={detailsExpanded}
          aria-controls={detailsId}
          onClick={() => {
            setHoveredId(null);
            setFocusedId(null);
            setDetailsExpanded((value) => !value);
          }}
        >
          {t(detailsExpanded ? "Hide details" : "Show details")}
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            aria-hidden="true"
            data-icon-root=""
            className={cn(
              "size-3 transition-transform duration-200 ease-out motion-reduce:transition-none",
              detailsExpanded && "rotate-180",
            )}
          >
            <path d="m4 6 4 4 4-4" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}

export function ThreadContextWindowIndicator({
  usage,
  defaultOpen,
}: ThreadContextWindowIndicatorProps) {
  const t = useTranslate();
  const hasDetails = !!usage.snapshot?.categories.length;
  const [pinned, setPinned] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const focusContentRef = useRef(false);
  const {
    open: hoverOpen,
    triggerHoverProps,
    contentHoverProps,
    handleOpenChange,
  } = useHoverPopover({
    closeDelayMs: hasDetails ? 200 : CONTEXT_WINDOW_POPOVER_CLOSE_DELAY_MS,
    hoverableContent: hasDetails || pinned,
  });
  const open = defaultOpen || pinned || hoverOpen;

  const setCardOpen = (nextOpen: boolean) => {
    if (!nextOpen) setPinned(false);
    handleOpenChange(nextOpen);
  };

  const togglePinned = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    focusContentRef.current = event.detail === 0;
    setPinned(!pinned);
    handleOpenChange(!pinned);
  };

  useEffect(() => {
    if (!pinned || !focusContentRef.current) return;
    const frame = window.requestAnimationFrame(() =>
      contentRef.current?.focus(),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [pinned]);

  const usedPercent = calculateContextWindowUsagePercent(usage);
  const visualPercent = Math.min(Math.max(usedPercent, 0), 100);

  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - visualPercent / 100);

  const toneClass =
    usedPercent >= 90
      ? "text-destructive-text"
      : usedPercent >= 75
        ? "text-warning-text"
        : "text-muted-foreground";

  const titleLabel = t(
    usage.estimated ? "Estimated context" : "Context window",
  );

  return (
    <Popover open={open} onOpenChange={setCardOpen}>
      <PopoverTrigger ref={triggerRef} onClick={togglePinned} asChild>
        <button
          type="button"
          {...triggerHoverProps}
          className="-m-1 inline-flex size-8 cursor-pointer max-md:pointer-coarse:my-0 max-md:pointer-coarse:-mr-3 max-md:pointer-coarse:-ml-1 max-md:pointer-coarse:h-11 max-md:w-auto max-md:gap-1.5 max-md:pointer-coarse:pl-2 max-md:pointer-coarse:pr-3.5 items-center justify-center rounded-full motion-safe:transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t("Context window {percent}% used").replace(
            "{percent}",
            String(usedPercent),
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "hidden text-xs tabular-nums max-md:inline",
              toneClass,
            )}
          >
            {usedPercent}%
          </span>
          <svg
            viewBox="0 0 16 16"
            className={cn("size-4", toneClass)}
            aria-hidden="true"
          >
            <circle
              cx="8"
              cy="8"
              r={radius}
              fill="none"
              strokeWidth="3"
              className="stroke-border-hairline"
            />
            <circle
              cx="8"
              cy="8"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300 motion-safe:ease-out"
              transform="rotate(-90 8 8)"
            />
          </svg>
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        onEscapeKeyDown={() => {
          if (pinned) triggerRef.current?.focus();
        }}
        onFocusOutside={(event) => {
          if (pinned) event.preventDefault();
        }}
        side="top"
        align="end"
        sideOffset={8}
        {...contentHoverProps}
        mobileTitle={titleLabel}
        className="w-auto border-0 bg-transparent p-0 shadow-none motion-reduce:animate-none! max-md:p-0"
      >
        <ThreadContextWindowCard
          usage={usage}
          pinned={pinned}
          className="max-md:w-full max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:px-4 max-md:pt-2 max-md:pb-[max(1rem,env(safe-area-inset-bottom))] max-md:shadow-none"
        />
      </PopoverContent>
    </Popover>
  );
}
