import {
  useEffect,
  useEffectEvent,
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
  contextWindowTone,
  formatCompactTokenCount,
  formatUsageCost,
  type ContextWindowTone,
} from "./thread-context-window-usage.js";
import { formatShortMessageTime } from "./message-time.js";

import {
  ThreadContextCompactionControl,
  type ThreadContextCompaction,
} from "./ThreadContextCompactionControl.js";
import {
  ContextWindowReveal,
  ThreadContextWindowDetails,
  ThreadContextWindowMeter,
} from "./ThreadContextWindowDetails.js";

interface ThreadContextWindowCardProps {
  usage: ThreadContextWindowUsage;
  compaction?: ThreadContextCompaction | null;
  className?: string;
  pinned?: boolean;
}

interface ThreadContextWindowIndicatorProps {
  usage: ThreadContextWindowUsage;
  compaction?: ThreadContextCompaction | null;
  defaultOpen?: boolean;
  onOpen?: () => void;
}

const CONTEXT_WINDOW_POPOVER_CLOSE_DELAY_MS = 60;
const TONE_CLASS: Record<ContextWindowTone, string> = {
  normal: "text-muted-foreground",
  warning: "text-warning-text",
  critical: "text-destructive-text",
};

function getUsageTone(usage: ThreadContextWindowUsage) {
  const estimate = getAutoCompactEstimate(getCurrentContextSnapshot(usage));
  const tone = contextWindowTone(usage, estimate?.thresholdTokens ?? null);
  return { estimate, tone };
}

export function ThreadContextWindowCard({
  usage,
  compaction = null,
  className,
  pinned = false,
}: ThreadContextWindowCardProps) {
  const language = useLanguage();
  const t = useTranslate();
  const [now] = useState(() => new Date());
  const cardRef = useRef<HTMLDivElement>(null);
  const details = usage.snapshot?.categories.length
    ? usage.snapshot
    : undefined;
  const stale = !!details && !getCurrentContextSnapshot(usage);
  const { estimate, tone } = getUsageTone(usage);
  const [detailsExpanded, setDetailsExpanded] = useState(pinned);
  const [wasPinned, setWasPinned] = useState(pinned);
  if (pinned !== wasPinned) {
    setWasPinned(pinned);
    if (pinned) setDetailsExpanded(true);
  }
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const expanded = !!details && detailsExpanded;
  const isSelectable = (id: string | null) =>
    id !== null &&
    !!details?.categories.some(
      (category) =>
        category.id === id && category.kind === "used" && category.tokens > 0,
    );
  const highlight = {
    activeId: isSelectable(hoveredId)
      ? hoveredId
      : isSelectable(focusedId)
        ? focusedId
        : null,
    onHover: setHoveredId,
    onFocus: setFocusedId,
  };
  const detailsId = useId();
  const usedPercent = calculateContextWindowUsagePercent(usage);
  const count = (value: number) => formatCompactTokenCount(value, language);
  const usedPercentLabel = t("Context window {percent}% used").replace(
    "{percent}",
    String(usedPercent),
  );
  const thresholdPercent = estimate
    ? (estimate.thresholdTokens / usage.modelContextWindow) * 100
    : null;
  const remainingLabel = estimate
    ? t(
        tone === "warning"
          ? "Auto-compaction soon: ≈ {count} left"
          : "Until auto-compaction ≈ {count}",
      ).replace("{count}", count(estimate.remainingTokens))
    : t("{percent}% left").replace("{percent}", String(100 - usedPercent));
  const detailsToggle =
    details && !pinned ? (
      <button
        type="button"
        className={cn(
          "ml-auto block cursor-pointer rounded-xs text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          compaction === null && "mt-2",
        )}
        aria-expanded={detailsExpanded}
        aria-controls={detailsId}
        onClick={() => {
          setHoveredId(null);
          setFocusedId(null);
          setDetailsExpanded((value) => !value);
        }}
      >
        {t(detailsExpanded ? "Hide details" : "Show details")}
      </button>
    ) : null;

  return (
    <div
      ref={cardRef}
      className={cn(
        "w-64 rounded-md border bg-popover p-3 text-popover-foreground shadow-md",
        (estimate || language === "ru") && "w-72",
        details &&
          "transition-[width] duration-200 ease-out motion-reduce:transition-none",
        expanded && "w-85",
        className,
      )}
    >
      <div className="text-xs max-md:pointer-coarse:text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <span
            className={cn(
              "text-xl font-semibold tabular-nums",
              tone !== "normal" && TONE_CLASS[tone],
            )}
          >
            {usedPercent}%
          </span>
          <span className="tabular-nums text-muted-foreground">
            {t(
              usage.estimated
                ? "≈ {used} of {window} tokens"
                : "{used} of {window} tokens",
            )
              .replace("{used}", count(usage.usedTokens))
              .replace("{window}", count(usage.modelContextWindow))}
          </span>
        </div>
        <p className={cn("tabular-nums", TONE_CLASS[tone])}>{remainingLabel}</p>
        <div className="mt-2">
          <ThreadContextWindowMeter
            label={usedPercentLabel}
            usedTokens={usage.usedTokens}
            capacity={
              expanded ? details.contextWindowTokens : usage.modelContextWindow
            }
            thresholdTokens={estimate?.thresholdTokens ?? null}
            toneClass={TONE_CLASS[tone]}
            details={expanded ? details : null}
            highlight={highlight}
            onSelect={(id) => {
              const row = Array.from(
                cardRef.current?.querySelectorAll<HTMLElement>(
                  "[data-context-row]",
                ) ?? [],
              ).find((element) => element.dataset.contextRow === id);
              row?.focus();
            }}
          />
          {thresholdPercent !== null ? (
            <p
              data-context-threshold=""
              className="mt-1 min-w-fit text-right whitespace-nowrap text-muted-foreground"
              style={{ width: `${thresholdPercent}%` }}
            >
              {t("auto-compaction")}
            </p>
          ) : null}
        </div>
      </div>
      {details ? (
        <div className="-mx-3">
          <ContextWindowReveal id={detailsId} open={detailsExpanded}>
            {stale ? (
              <p className="mt-2 px-3 text-xs text-muted-foreground">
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
        <p className="mt-2 text-xs text-muted-foreground max-md:pointer-coarse:text-sm">
          {t("No context breakdown yet. Not every provider reports it.")}
        </p>
      ) : null}
      {usage.cost ? (
        <div className="mt-2 flex items-baseline justify-between gap-2 text-xs tabular-nums text-muted-foreground max-md:pointer-coarse:text-sm">
          <span>{t("Session cost")}</span>
          <span>{formatUsageCost(usage.cost, language)}</span>
        </div>
      ) : null}
      {usage.compactions ? (
        <div className="mt-2 flex items-baseline justify-between gap-2 text-xs tabular-nums max-md:pointer-coarse:text-sm">
          <span>{t("Compactions")}</span>
          <span className="text-right">
            {t("{count}, last: {time}")
              .replace("{count}", String(usage.compactions.count))
              .replace(
                "{time}",
                formatShortMessageTime(
                  Date.parse(usage.compactions.lastCompactedAt),
                  now,
                  language,
                ),
              )}
          </span>
        </div>
      ) : null}
      {compaction ? (
        <ThreadContextCompactionControl
          {...compaction}
          trailing={detailsToggle}
        />
      ) : (
        detailsToggle
      )}
    </div>
  );
}

export function ThreadContextWindowIndicator({
  usage,
  compaction = null,
  defaultOpen,
  onOpen,
}: ThreadContextWindowIndicatorProps) {
  const t = useTranslate();
  const interactive = !!usage.snapshot?.categories.length || !!compaction;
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
    closeDelayMs: interactive ? 200 : CONTEXT_WINDOW_POPOVER_CLOSE_DELAY_MS,
    hoverableContent: interactive || pinned,
  });
  const open = defaultOpen || pinned || hoverOpen;
  const notifyOpen = useEffectEvent(() => onOpen?.());
  useEffect(() => {
    if (open) notifyOpen();
  }, [open]);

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

  const compactionCount = usage.compactions?.count ?? 0;
  const ringSize = compactionCount > 0 ? 20 : 16;
  const strokeWidth = compactionCount > 0 ? 2.25 : 3;
  const center = ringSize / 2;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - visualPercent / 100);

  const { estimate, tone } = getUsageTone(usage);
  const toneClass = TONE_CLASS[tone];
  const thresholdAngle = estimate
    ? (estimate.thresholdTokens / usage.modelContextWindow) * 360
    : null;

  const titleLabel = t(
    usage.estimated ? "Estimated context" : "Context window",
  );

  return (
    <Popover open={open} onOpenChange={setCardOpen}>
      <PopoverTrigger ref={triggerRef} onClick={togglePinned} asChild>
        <button
          type="button"
          {...triggerHoverProps}
          className={cn(
            "-m-1 inline-flex size-8 cursor-pointer max-md:pointer-coarse:my-0 max-md:pointer-coarse:-mr-3 max-md:pointer-coarse:-ml-1 max-md:pointer-coarse:h-11 max-md:w-auto max-md:gap-1.5 max-md:pointer-coarse:pl-2 max-md:pointer-coarse:pr-3.5 items-center justify-center rounded-full motion-safe:transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            tone !== "normal" && "w-auto gap-1.5 px-2",
          )}
          aria-label={t(
            compactionCount > 0
              ? "Context window {percent}% used, compactions: {count}"
              : "Context window {percent}% used",
          )
            .replace("{percent}", String(usedPercent))
            .replace("{count}", String(compactionCount))}
        >
          <span
            aria-hidden="true"
            className={cn(
              "text-xs tabular-nums",
              tone === "normal" && "hidden max-md:inline",
              toneClass,
            )}
          >
            {usedPercent}%
          </span>
          <span className="relative inline-grid" aria-hidden="true">
            <svg
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              className={cn(
                compactionCount > 0 ? "size-5" : "size-4",
                toneClass,
              )}
            >
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                strokeWidth={strokeWidth}
                className="stroke-border-hairline"
              />
              <circle
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300 motion-safe:ease-out"
                transform={`rotate(-90 ${center} ${center})`}
              />
              {thresholdAngle !== null ? (
                <line
                  data-context-ring-threshold=""
                  x1={center}
                  y1="0"
                  x2={center}
                  y2={strokeWidth + 0.25}
                  strokeWidth="1.25"
                  className="stroke-foreground"
                  transform={`rotate(${thresholdAngle} ${center} ${center})`}
                />
              ) : null}
            </svg>
            {compactionCount > 0 ? (
              <span
                data-context-ring-compactions=""
                className="absolute inset-0 grid place-items-center text-2xs leading-none font-semibold tabular-nums text-foreground"
              >
                {compactionCount}
              </span>
            ) : null}
          </span>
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
          compaction={compaction}
          pinned={pinned}
          className="max-md:w-full max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:px-4 max-md:pt-2 max-md:pb-[max(1rem,env(safe-area-inset-bottom))] max-md:shadow-none"
        />
      </PopoverContent>
    </Popover>
  );
}
