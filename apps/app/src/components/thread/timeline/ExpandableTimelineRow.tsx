import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { TimelineTitle } from "@pult/thread-view";
import {
  COLLAPSIBLE_HEADER_STATIC_TONE_CLASS,
  DISCLOSURE_FOCUS_CLASS,
  ExpandablePanel,
  getCollapsibleHeaderToneClass,
  type ExpandablePanelIntentHandlers,
} from "../../ui/disclosure.js";
import type { IconName } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  TimelineCallFilter,
  TimelineErrorCount,
} from "./TimelineCallFilter.js";
import { useTimelineRowExpansion } from "./TimelineReasoningExpansion.js";
import {
  TIMELINE_ROW_HEADER_CONTENT_CLASS_NAME,
  TimelineLeadingIcon,
  timelineRowHeaderClassName,
  timelineRowHorizontalPaddingClassName,
  type TimelineRowHorizontalPadding,
} from "./TimelineRowHeader.js";
import {
  TimelineTitleView,
  type TimelineTitleActionResolver,
} from "./TimelineTitleView.js";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";

interface ExpandableTimelineRowProps {
  reasoningExpansionKey?: string;
  callExpansionKey?: string;
  autoExpanded?: boolean;
  forceExpanded?: boolean;
  terminalAutoExpanded?: boolean;
  callCount?: number;
  renderBody: (errorsOnly: boolean) => ReactNode;
  title: TimelineTitle;
  titleContent?: ReactNode;
  collapsedPreview?: ReactNode;
  interactiveContent?: boolean;
  expandable?: boolean;
  horizontalPadding?: TimelineRowHorizontalPadding;
  leadingIcon?: IconName;
  leadingIconFallback?: IconName;
  leadingIconUrl?: string;
  leadingIconStyle?: CSSProperties;
  headerClassName?: string;
  summaryClassName?: string;
  onTitleAction?: TimelineTitleActionResolver;
  onIntent?: () => void;
}

type CollapsedPreviewClickEvent = MouseEvent<HTMLDivElement>;
type CollapsedPreviewFocusEvent = FocusEvent<HTMLDivElement>;
type CollapsedPreviewKeyboardEvent = KeyboardEvent<HTMLDivElement>;

interface InteractivePreviewTargetArgs {
  currentTarget: HTMLDivElement;
  target: EventTarget | null;
}

function headerToneClass(title: TimelineTitle, isExpanded: boolean): string {
  if (title.tone === "summary") {
    return "text-subtle-foreground transition-colors hover:text-muted-foreground focus-visible:text-muted-foreground";
  }
  return getCollapsibleHeaderToneClass(isExpanded);
}

function isInteractivePreviewTarget({
  currentTarget,
  target,
}: InteractivePreviewTargetArgs): boolean {
  if (!(target instanceof Element) || target === currentTarget) {
    return false;
  }
  return target.closest("a,button,input,select,textarea") !== null;
}

const HOVER_INTENT_DELAY_MS = 80;

function useRowIntentHandlers(
  onIntent: (() => void) | undefined,
): ExpandablePanelIntentHandlers | undefined {
  const hoverTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    },
    [],
  );
  if (onIntent === undefined) {
    return undefined;
  }
  const cancelHover = (): void => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };
  return {
    onPointerEnter: (event) => {
      if (event.pointerType !== "mouse") {
        return;
      }
      cancelHover();
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        onIntent();
      }, HOVER_INTENT_DELAY_MS);
    },
    onPointerLeave: cancelHover,
    onPointerDown: () => {
      cancelHover();
      onIntent();
    },
    onFocus: onIntent,
  };
}

function ExpandableTimelineRowComponent({
  autoExpanded = false,
  callCount,
  callExpansionKey,
  collapsedPreview,
  expandable = true,
  forceExpanded = false,
  headerClassName,
  horizontalPadding = "default",
  onIntent,
  leadingIcon,
  leadingIconFallback,
  leadingIconUrl,
  leadingIconStyle,
  onTitleAction,
  renderBody,
  reasoningExpansionKey,
  summaryClassName,
  terminalAutoExpanded = false,
  title,
  titleContent,
  interactiveContent = false,
}: ExpandableTimelineRowProps) {
  const [manualExpansionOverride, setManualExpansionOverride] =
    useTimelineRowExpansion(reasoningExpansionKey, callExpansionKey);
  const [terminalAutoExpandedLatch, setTerminalAutoExpandedLatch] =
    useState(terminalAutoExpanded);
  const [collapsedPreviewActive, setCollapsedPreviewActive] = useState(false);
  if (terminalAutoExpanded && !terminalAutoExpandedLatch) {
    setTerminalAutoExpandedLatch(true);
  }
  const isExpanded =
    expandable &&
    (forceExpanded ||
      (manualExpansionOverride ??
        (autoExpanded || terminalAutoExpanded || terminalAutoExpandedLatch)));
  const [previewResetExpanded, setPreviewResetExpanded] = useState(isExpanded);
  if (previewResetExpanded !== isExpanded) {
    setPreviewResetExpanded(isExpanded);
    if (isExpanded) {
      setCollapsedPreviewActive(false);
    }
  }
  const errorCount =
    title.decorations.find((item) => item.kind === "summary-status")
      ?.errorCount ?? 0;
  const [errorsOnly, setErrorsOnly] = useState(false);
  if (errorsOnly && (!isExpanded || errorCount === 0)) {
    setErrorsOnly(false);
  }
  const selectFilter = useCallback(
    (next: boolean) => {
      setManualExpansionOverride(true);
      setErrorsOnly(next);
    },
    [setManualExpansionOverride],
  );
  const toggleRef = useRef<HTMLButtonElement>(null);
  const returnFocusOnRemoval = useCallback((control: HTMLElement | null) => {
    if (!control) return;
    return () => {
      if (control.contains(control.ownerDocument.activeElement)) {
        toggleRef.current?.focus({ preventScroll: true });
      }
    };
  }, []);
  const renderPanelBody = useCallback(() => {
    if (callCount === undefined) return renderBody(false);
    return (
      <TimelineCallFilter
        count={callCount}
        controlRef={returnFocusOnRemoval}
        errorCount={errorCount}
        errorsOnly={errorsOnly}
        onChange={selectFilter}
      >
        {renderBody(errorsOnly)}
      </TimelineCallFilter>
    );
  }, [
    callCount,
    errorCount,
    errorsOnly,
    renderBody,
    returnFocusOnRemoval,
    selectFilter,
  ]);
  const intentHandlers = useRowIntentHandlers(onIntent);
  const horizontalPaddingClass =
    timelineRowHorizontalPaddingClassName(horizontalPadding);
  const handleToggle = useCallback((): void => {
    setManualExpansionOverride(!isExpanded);
  }, [isExpanded, setManualExpansionOverride]);
  const handleCollapsedPreviewClick = useCallback(
    (event: CollapsedPreviewClickEvent): void => {
      if (
        isInteractivePreviewTarget({
          currentTarget: event.currentTarget,
          target: event.target,
        })
      ) {
        return;
      }
      handleToggle();
    },
    [handleToggle],
  );
  const handleCollapsedPreviewKeyDown = useCallback(
    (event: CollapsedPreviewKeyboardEvent): void => {
      if (event.target !== event.currentTarget) {
        return;
      }
      if (!isNonImeKey(event, "Enter") && event.key !== " ") {
        return;
      }
      event.preventDefault();
      handleToggle();
    },
    [handleToggle],
  );
  const handleCollapsedPreviewBlur = useCallback(
    (event: CollapsedPreviewFocusEvent): void => {
      if (
        event.relatedTarget instanceof Node &&
        event.currentTarget.contains(event.relatedTarget)
      ) {
        return;
      }
      setCollapsedPreviewActive(false);
    },
    [],
  );

  return (
    <ExpandablePanel
      animate={manualExpansionOverride !== null || forceExpanded}
      toggleRef={toggleRef}
      interactiveSummary={
        interactiveContent ||
        title.action !== null ||
        title.segments.some((segment) => segment.link)
      }
      intentHandlers={intentHandlers}
      isExpanded={isExpanded}
      onToggle={expandable ? handleToggle : undefined}
      headerAction={
        errorCount > 0 ? (
          <TimelineErrorCount
            count={errorCount}
            controlRef={returnFocusOnRemoval}
            onShowErrors={() => selectFilter(true)}
          />
        ) : null
      }
      headerToneClass={
        expandable
          ? headerToneClass(title, isExpanded)
          : COLLAPSIBLE_HEADER_STATIC_TONE_CLASS
      }
      collapsedContent={
        collapsedPreview ? (
          <div
            ref={returnFocusOnRemoval}
            className={cn(
              horizontalPaddingClass,
              "pb-1 pt-0.5",
              expandable && "cursor-pointer",
              expandable && DISCLOSURE_FOCUS_CLASS,
            )}
            role={expandable && !interactiveContent ? "button" : undefined}
            tabIndex={expandable && !interactiveContent ? 0 : undefined}
            aria-expanded={
              expandable && !interactiveContent ? isExpanded : undefined
            }
            onClick={expandable ? handleCollapsedPreviewClick : undefined}
            onMouseEnter={
              expandable ? () => setCollapsedPreviewActive(true) : undefined
            }
            onMouseLeave={
              expandable ? () => setCollapsedPreviewActive(false) : undefined
            }
            onFocus={
              expandable ? () => setCollapsedPreviewActive(true) : undefined
            }
            onBlur={expandable ? handleCollapsedPreviewBlur : undefined}
            onKeyDown={
              expandable && !interactiveContent
                ? handleCollapsedPreviewKeyDown
                : undefined
            }
          >
            {collapsedPreview}
          </div>
        ) : null
      }
      summaryContent={
        <span
          className={cn(
            "inline-flex min-w-0 max-w-full items-center gap-1.5",
            summaryClassName,
          )}
        >
          <TimelineLeadingIcon
            icon={leadingIcon}
            fallback={leadingIconFallback}
            iconUrl={leadingIconUrl}
            style={leadingIconStyle}
          />
          {titleContent ?? (
            <TimelineTitleView title={title} onTitleAction={onTitleAction} />
          )}
        </span>
      }
      summaryContentClassName={TIMELINE_ROW_HEADER_CONTENT_CLASS_NAME}
      forceHeaderChevronVisible={
        expandable && !isExpanded && collapsedPreviewActive
      }
      className="w-full"
      headerClassName={cn(
        timelineRowHeaderClassName(horizontalPadding),
        errorCount > 0 && "min-w-0 flex-1",
        headerClassName,
      )}
      contentClassName={cn(horizontalPaddingClass, "pb-1 pt-0.5")}
      renderBody={renderPanelBody}
    />
  );
}

export const ExpandableTimelineRow = memo(ExpandableTimelineRowComponent);
