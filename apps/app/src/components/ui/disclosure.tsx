import { useSetAtom } from "jotai";
import {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS } from "@pult/shared-ui/hover-reveal";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  observedBorderBoxBlockSize,
  observeSharedResize,
} from "@pult/shared-ui/lib/shared-resize-observer";
import { layoutAnimationInFlightCountAtom } from "./layoutAnimationAtoms.js";
import { CONTROL_HOVER_TRANSITION } from "@pult/shared-ui/motion";

const EXPANDABLE_PANEL_TRANSITION_MS = 200;

interface PanelHeightSync {
  isToggleAnimating: boolean;
  heightPx: number;
}
const useBrowserLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

interface ChevronProps {
  className?: string;
}

export const DISCLOSURE_FOCUS_CLASS =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
export const COLLAPSIBLE_HEADER_COLLAPSED_TONE_CLASS = `text-muted-foreground ${CONTROL_HOVER_TRANSITION} hover:text-foreground focus-visible:text-foreground`;
const COLLAPSIBLE_HEADER_EXPANDED_TONE_CLASS = "text-foreground";
export const COLLAPSIBLE_HEADER_STATIC_TONE_CLASS = "text-muted-foreground";
export const COLLAPSIBLE_HEADER_BUTTON_BASE_CLASS =
  "inline-flex max-w-full items-center gap-1 overflow-hidden py-0.5 text-left text-sm";
const COLLAPSIBLE_HEADER_TEXT_CLASS = "min-w-0 truncate";

function Chevron({ className }: ChevronProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("pult-icon-stroke", className)}
      aria-hidden="true"
      data-icon-root=""
    >
      <path d="M6 4l4 4-4 4" />
    </svg>
  );
}

export function getCollapsibleHeaderToneClass(isExpanded: boolean): string {
  return isExpanded
    ? COLLAPSIBLE_HEADER_EXPANDED_TONE_CLASS
    : COLLAPSIBLE_HEADER_COLLAPSED_TONE_CLASS;
}

interface CollapsibleHeaderProps {
  summaryContent: ReactNode;
  interactiveSummary?: boolean;
  toggleRef?: Ref<HTMLButtonElement>;
  toneClassName: string;
  summaryClassName?: string;
  className?: string;
  forceChevronVisible?: boolean;
  isExpanded?: boolean;
  onToggle?: () => void;
}

export function CollapsibleHeader({
  summaryContent,
  interactiveSummary,
  toggleRef,
  toneClassName,
  summaryClassName,
  className,
  forceChevronVisible = false,
  isExpanded = false,
  onToggle,
}: CollapsibleHeaderProps) {
  const summaryId = useId();
  const rootClassName = cn(
    COLLAPSIBLE_HEADER_BUTTON_BASE_CLASS,
    toneClassName,
    onToggle && "group/toggle cursor-pointer",
    onToggle && DISCLOSURE_FOCUS_CLASS,
    className,
  );
  const summaryClass = summaryClassName ?? COLLAPSIBLE_HEADER_TEXT_CLASS;

  if (!onToggle) {
    return (
      <div className={rootClassName}>
        <span className={summaryClass}>{summaryContent}</span>
      </div>
    );
  }

  const chevron = (
    <Chevron
      className={cn(
        "pointer-events-none size-3 shrink-0 origin-center text-subtle-foreground transition-[opacity,rotate] duration-200 ease-out motion-reduce:transition-none",
        isExpanded
          ? "rotate-90"
          : forceChevronVisible
            ? "opacity-100"
            : cn(
                "opacity-0 group-hover/toggle:opacity-100 group-focus-visible/toggle:opacity-100 group-focus-within/toggle:opacity-100",
                HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS,
              ),
      )}
    />
  );
  if (interactiveSummary) {
    return (
      <div
        className={cn(rootClassName, "relative focus-within:text-foreground")}
      >
        <button
          type="button"
          className={cn(
            "absolute inset-0 cursor-pointer",
            DISCLOSURE_FOCUS_CLASS,
          )}
          aria-expanded={isExpanded}
          ref={toggleRef}
          aria-labelledby={summaryId}
          onClick={onToggle}
        />
        <span
          id={summaryId}
          className={cn(
            summaryClass,
            "pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto [&_[role=link]]:pointer-events-auto",
          )}
        >
          {summaryContent}
        </span>
        {chevron}
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-expanded={isExpanded}
      onClick={onToggle}
      className={rootClassName}
      ref={toggleRef}
    >
      <span className={summaryClass}>{summaryContent}</span>
      {chevron}
    </button>
  );
}

export type ExpandablePanelIntentHandlers = Pick<
  HTMLAttributes<HTMLDivElement>,
  "onFocus" | "onPointerDown" | "onPointerEnter" | "onPointerLeave"
>;

interface ExpandablePanelProps {
  animate?: boolean;
  intentHandlers?: ExpandablePanelIntentHandlers;
  isExpanded: boolean;
  summaryContent: ReactNode;
  interactiveSummary?: boolean;
  toggleRef?: Ref<HTMLButtonElement>;
  headerToneClass: string;
  headerAction?: ReactNode;
  onToggle?: () => void;
  collapsedContent?: ReactNode;
  forceHeaderChevronVisible?: boolean;
  summaryContentClassName?: string;
  children?: ReactNode;
  renderBody?: () => ReactNode;
  className?: string;
  headerClassName?: string;
  contentClassName?: string;
}

interface AnimatedExpandablePanelContentProps {
  animate: boolean;
  collapsedContent: ReactNode;
  contentClassName?: string;
  isBodyExpanded: boolean;
  renderedBody: ReactNode;
}

function AnimatedExpandablePanelContent({
  animate,
  collapsedContent,
  contentClassName,
  isBodyExpanded,
  renderedBody,
}: AnimatedExpandablePanelContentProps) {
  const regionRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const toggleAnimationDeadlineRef = useRef(0);
  const previousBodyExpandedRef = useRef(isBodyExpanded);
  useBrowserLayoutEffect(() => {
    if (previousBodyExpandedRef.current === isBodyExpanded) return;
    previousBodyExpandedRef.current = isBodyExpanded;
    if (typeof ResizeObserver === "undefined") return;
    toggleAnimationDeadlineRef.current = animate
      ? performance.now() + EXPANDABLE_PANEL_TRANSITION_MS
      : 0;
    const region = regionRef.current;
    const target = contentRef.current;
    if (region && target) {
      const height = target.offsetHeight;
      region.style.transitionDuration = animate ? "" : "0s";
      region.style.height = `${height}px`;
    }
  }, [animate, isBodyExpanded]);

  useBrowserLayoutEffect(() => {
    const region = regionRef.current;
    const target = contentRef.current;
    if (!region || !target) {
      return;
    }

    const readHeightSync = (
      entry: ResizeObserverEntry | undefined,
    ): PanelHeightSync => {
      const observedHeight =
        entry === undefined ? undefined : observedBorderBoxBlockSize(entry);
      return {
        isToggleAnimating:
          performance.now() < toggleAnimationDeadlineRef.current,
        heightPx: observedHeight ?? target.offsetHeight,
      };
    };
    const writeHeightSync = ({
      heightPx,
      isToggleAnimating,
    }: PanelHeightSync) => {
      region.style.transitionDuration = isToggleAnimating ? "" : "0s";
      region.style.height = `${heightPx}px`;
    };

    region.style.transitionDuration = "0s";
    if (typeof ResizeObserver === "undefined") {
      return;
    }

    return observeSharedResize(target, {
      read: readHeightSync,
      write: writeHeightSync,
    });
  }, []);

  return (
    <div
      ref={regionRef}
      className="relative transition-[height] duration-200 ease-out motion-reduce:transition-none"
      style={{
        overflowX: "visible",
        overflowY: "clip",
      }}
    >
      <div ref={contentRef}>
        {isBodyExpanded ? (
          <div className={cn("px-2 pb-1 pt-0", contentClassName)}>
            {renderedBody}
          </div>
        ) : (
          collapsedContent
        )}
      </div>
    </div>
  );
}

export function ExpandablePanel({
  animate = true,
  intentHandlers,
  isExpanded,
  summaryContent,
  interactiveSummary,
  toggleRef,
  headerToneClass,
  headerAction,
  onToggle,
  collapsedContent,
  forceHeaderChevronVisible = false,
  summaryContentClassName,
  children,
  renderBody,
  className,
  headerClassName,
  contentClassName,
}: ExpandablePanelProps) {
  const hasCollapsedContent =
    collapsedContent !== undefined && collapsedContent !== null;
  const headerRootClassName = cn("px-2 py-1", headerClassName);
  const [closingBody, setClosingBody] = useState<{ body: ReactNode } | null>(
    null,
  );
  const isClosing = closingBody !== null;
  const renderedBodyRef = useRef<ReactNode>(null);
  const deferredIsExpanded = useDeferredValue(isExpanded);
  const expandedBody = useMemo(() => {
    if (!deferredIsExpanded) {
      return null;
    }
    return renderBody ? renderBody() : children;
  }, [children, deferredIsExpanded, renderBody]);
  const isBodyExpanded = isExpanded && (deferredIsExpanded || isClosing);

  const setLayoutAnimationInFlightCount = useSetAtom(
    layoutAnimationInFlightCountAtom,
  );
  const isFirstAnimationEffectRef = useRef(true);
  useBrowserLayoutEffect(() => {
    if (isFirstAnimationEffectRef.current) {
      isFirstAnimationEffectRef.current = false;
      return;
    }
    if (!animate) return;
    setLayoutAnimationInFlightCount((c) => c + 1);
    const releaseState = { released: false };
    const release = () => {
      if (releaseState.released) return;
      releaseState.released = true;
      setLayoutAnimationInFlightCount((c) => Math.max(0, c - 1));
    };
    const timer = window.setTimeout(release, EXPANDABLE_PANEL_TRANSITION_MS);
    return () => {
      window.clearTimeout(timer);
      release();
    };
  }, [animate, isBodyExpanded, setLayoutAnimationInFlightCount]);

  useBrowserLayoutEffect(() => {
    if (!deferredIsExpanded) {
      return;
    }
    renderedBodyRef.current = expandedBody;
  }, [deferredIsExpanded, expandedBody]);

  useBrowserLayoutEffect(() => {
    if (isExpanded) {
      return;
    }
    if (hasCollapsedContent || !animate) {
      renderedBodyRef.current = null;
      setClosingBody(null);
      return;
    }
    if (renderedBodyRef.current === null) {
      return;
    }
    setClosingBody({ body: renderedBodyRef.current });
    const timeout = setTimeout(() => {
      renderedBodyRef.current = null;
      setClosingBody(null);
    }, EXPANDABLE_PANEL_TRANSITION_MS);
    return () => clearTimeout(timeout);
  }, [animate, hasCollapsedContent, isExpanded]);
  const renderedBody =
    !isExpanded && !animate
      ? null
      : deferredIsExpanded
        ? expandedBody
        : closingBody !== null
          ? closingBody.body
          : null;

  return (
    <div
      className={cn("rounded-md text-muted-foreground", className)}
      {...intentHandlers}
    >
      <div
        className={cn(
          "group/timeline-row",
          headerAction && "flex min-w-0 items-center gap-1",
        )}
      >
        <CollapsibleHeader
          isExpanded={isExpanded}
          forceChevronVisible={forceHeaderChevronVisible}
          onToggle={onToggle}
          toneClassName={headerToneClass}
          className={headerRootClassName}
          summaryClassName={
            summaryContentClassName ?? COLLAPSIBLE_HEADER_TEXT_CLASS
          }
          summaryContent={summaryContent}
          interactiveSummary={interactiveSummary}
          toggleRef={toggleRef}
        />
        {headerAction}
      </div>
      {hasCollapsedContent ? (
        <AnimatedExpandablePanelContent
          animate={animate}
          collapsedContent={collapsedContent}
          contentClassName={contentClassName}
          isBodyExpanded={isBodyExpanded}
          renderedBody={isBodyExpanded ? renderedBody : null}
        />
      ) : (
        <div
          aria-hidden={!isBodyExpanded}
          inert={!isBodyExpanded}
          style={{ transitionDuration: animate ? undefined : "0s" }}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
            isBodyExpanded
              ? "pointer-events-auto grid-rows-[1fr] opacity-100"
              : "pointer-events-none grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="overflow-hidden">
            <div
              style={{ transitionDuration: animate ? undefined : "0s" }}
              className={cn(
                "px-2 pb-1 pt-0 transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none",
                isBodyExpanded
                  ? "translate-y-0 opacity-100"
                  : "-translate-y-1 opacity-0",
                contentClassName,
              )}
            >
              {renderedBody}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
