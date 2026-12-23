import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Navigate } from "react-router-dom";
import { useRouteState } from "@/hooks/useRouteState";
import { Button } from "@pult/shared-ui/button";
import { COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import { Icon } from "@pult/shared-ui/icon";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  usePersistentOverlayFocus,
  useResponsiveDrawerRealization,
} from "@pult/shared-ui/responsive-overlay";
import { useBrowserDimmingOverlay } from "@/hooks/useBrowserDimmingModal";
import { getRootComposeRoutePath } from "@/lib/route-paths";
import { useInterfaceTourCopy } from "./interface-tour-copy";
import {
  tourCardPlacement,
  tourStepIndex,
  type TourKind,
  type TourStep,
} from "./interface-tour-targets";
import { useInterfaceTourTargets } from "./useInterfaceTourTargets";

type TourResult = "finished" | "closed";

interface InterfaceTourProps {
  initialTour?: TourKind;
  onClose: (result: TourResult) => void;
}

export function InterfaceTour({
  initialTour = "basics",
  onClose,
}: InterfaceTourProps) {
  const [tour, setTour] = useState(initialTour);
  const { isRootView, isThreadView } = useRouteState();
  if (!isRootView && (tour === "features" || !isThreadView)) {
    return <Navigate to={getRootComposeRoutePath()} />;
  }
  return (
    <TourOverlay
      key={tour}
      tour={tour}
      onShowFeatures={() => setTour("features")}
      onClose={onClose}
    />
  );
}

interface TourOverlayProps {
  tour: TourKind;
  onShowFeatures: () => void;
  onClose: (result: TourResult) => void;
}

function TourOverlay({ tour, onShowFeatures, onClose }: TourOverlayProps) {
  const copy = useInterfaceTourCopy();
  const label = tour === "features" ? copy.featuresLabel : copy.label;
  const overlay = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [result, setResult] = useState<TourResult | null>(null);
  const open = result === null;
  const close = useCallback(() => setResult("closed"), []);
  const compact = useIsCompactViewport();
  const { isContentRealized } = useResponsiveDrawerRealization({
    open,
    enabled: compact,
  });
  const { steps, width, height, workspaceReady, timedOut } =
    useInterfaceTourTargets(overlay, tour);
  const [selected, setSelected] = useState<TourStep | null>(null);
  const index = tourStepIndex(tour, steps, selected);
  const target = steps[index];
  const waiting =
    (compact && !isContentRealized) ||
    (!timedOut && (!steps.length || !workspaceReady));
  const current = waiting ? undefined : target;
  const step = current ? copy[current.id] : null;
  const first = index === 0;
  const last = index === steps.length - 1;
  const back = () => setSelected(steps[index - 1]?.id ?? null);
  const next = () => {
    const following = steps[index + 1];
    if (following) setSelected(following.id);
    else setResult("finished");
  };

  useBrowserDimmingOverlay(open);
  usePersistentOverlayFocus({ open, panelRef: overlay, requestClose: close });
  useLayoutEffect(() => {
    if (!open) return;
    const retainFocus = (event: FocusEvent) => {
      if (
        event.target instanceof HTMLElement &&
        !overlay.current?.contains(event.target) &&
        !event.target.closest('[aria-modal="true"]')
      ) {
        overlay.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("focusin", retainFocus);
    return () => document.removeEventListener("focusin", retainFocus);
  }, [open]);
  useEffect(() => {
    if (result !== null) onClose(result);
  }, [result, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      ref={overlay}
      data-pult-portaled-overlay=""
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-describedby={`${titleId} ${descriptionId}`}
      tabIndex={-1}
      className={cn(
        "fixed inset-0 z-50 overflow-hidden overscroll-contain text-foreground outline-none",
        !current && "bg-surface-scrim",
      )}
      onKeyDown={(event) => {
        if (!current || event.altKey || event.metaKey || event.ctrlKey) return;
        if (isNonImeKey(event, "ArrowLeft") && !first) back();
        else if (
          isNonImeKey(event, "ArrowRight") ||
          (isNonImeKey(event, "Enter") && event.target === event.currentTarget)
        )
          next();
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {current && (
        <div
          aria-hidden="true"
          data-tour-highlight={current.id}
          className="absolute cursor-pointer touch-none rounded-lg outline-2 outline-offset-2 outline-timeline-accent"
          style={{
            top: current.bounds.top,
            left: current.bounds.left,
            width: current.bounds.right - current.bounds.left,
            height: current.bounds.bottom - current.bounds.top,
            boxShadow:
              "0 0 0 100vmax color-mix(in oklab, var(--canvas) 70%, transparent)",
          }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={next}
        />
      )}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,var(--pult-safe-area-bottom,env(safe-area-inset-bottom)))] pl-[max(0.75rem,env(safe-area-inset-left))]"
        style={current && tourCardPlacement(current.bounds, width, height)}
      >
        <div className="pointer-events-auto flex max-h-full w-full max-w-80 flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {label}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS}
              aria-label={copy.close}
              onClick={close}
            >
              <Icon name="X" aria-hidden />
            </Button>
          </div>
          <div
            className="flex flex-col gap-1.5"
            aria-live="polite"
            aria-atomic="true"
          >
            {current && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {copy.progress(index + 1, steps.length)}
              </span>
            )}
            <h2 id={titleId} className="text-base font-semibold">
              {step?.title ?? (waiting ? copy.waiting : copy.unavailable)}
            </h2>
            <div id={descriptionId} className="space-y-2">
              {step && <p className="text-sm">{step.body}</p>}
              {current && first && (
                <p className="text-xs text-muted-foreground">{copy.hint}</p>
              )}
              {!waiting && (!current || last) && (
                <p className="text-xs text-muted-foreground">{copy.replay}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1">
            {(waiting || (current && !last)) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mr-auto px-2 text-muted-foreground"
                onClick={close}
              >
                {copy.skip}
              </Button>
            )}
            {current && !first && (
              <Button type="button" variant="ghost" size="sm" onClick={back}>
                {copy.back}
              </Button>
            )}
            {current && last && tour === "basics" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onShowFeatures}
              >
                {copy.showFeatures}
              </Button>
            )}
            {!waiting && (
              <Button type="button" size="sm" onClick={next}>
                {!current || last ? copy.finish : copy.next}
                <Icon
                  name={!current || last ? "Check" : "ArrowRight"}
                  aria-hidden
                />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
