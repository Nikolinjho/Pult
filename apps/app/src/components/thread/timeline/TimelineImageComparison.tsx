import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { Button } from "@pult/shared-ui/button";
import { COARSE_POINTER_PROMPT_ACTION_BUTTON_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { Icon } from "@pult/shared-ui/icon";
import { IMAGE_TRANSPARENCY_CHECKER_STYLE } from "@pult/shared-ui/lib/image-preview";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  constrainPanZoomOffset,
  createPanZoomTransform,
  usePanZoom,
} from "@/components/ui/pan-zoom";
import { useTranslate } from "@/lib/i18n";

interface ComparisonImage {
  src: string;
  alt: string;
}

interface ImageSize {
  width: number;
  height: number;
}

const ZOOM_LIMITS = { min: 1, max: 8 };

function useDividerBend(position: number) {
  const reducedMotion = usePrefersReducedMotion();
  const [offset, setOffset] = useState(0);
  const frame = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const straighten = useCallback(() => {
    stop();
    setOffset(0);
  }, [stop]);

  function drag(input: HTMLInputElement) {
    const delta = input.valueAsNumber - position;
    if (reducedMotion || !delta) return;
    const { width, height } = input.getBoundingClientRect();
    if (!width || !height) return;
    const limit = Math.min(5, (100 * Math.min(26, height * 0.035)) / width);
    const lag = delta * offset > 0 ? delta + offset : delta;
    const initial = Math.max(-limit, Math.min(limit, lag));
    stop();
    setOffset(initial);
    const start = performance.now();
    function settle(now: number) {
      const ms = Math.max(0, now - start);
      if (ms >= 380) {
        frame.current = null;
        setOffset(0);
        return;
      }
      setOffset(initial * Math.exp(-ms / 105) * Math.cos(ms / 92));
      frame.current = requestAnimationFrame(settle);
    }
    frame.current = requestAnimationFrame(settle);
  }

  const end = Math.max(0, Math.min(100, position - offset));
  const curve =
    reducedMotion || end === position
      ? null
      : `M ${end} 0 Q ${2 * position - end} 50 ${end} 100`;
  return { curve, drag, straighten };
}

function CurvedDivider({ curve, clipId }: { curve: string; clipId: string }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      fill="none"
    >
      <defs>
        <clipPath id={clipId} clipPathUnits="objectBoundingBox">
          <path transform="scale(0.01)" d={`${curve} H 100 V 0 Z`} />
        </clipPath>
      </defs>
      <path
        d={curve}
        vectorEffect="non-scaling-stroke"
        strokeWidth={4}
        className="stroke-background/70"
      />
      <path
        d={curve}
        vectorEffect="non-scaling-stroke"
        strokeWidth={2}
        className="stroke-foreground"
      />
    </svg>
  );
}

function ComparisonDivider({
  position,
  curve,
  clipId,
  onDrag,
  onChange,
  sweep,
  zoomed,
}: {
  position: number;
  curve: string | null;
  clipId: string;
  onDrag: (input: HTMLInputElement) => void;
  onChange: Dispatch<SetStateAction<number>>;
  zoomed: boolean;
  sweep: boolean;
}) {
  const t = useTranslate();
  useEffect(() => {
    const move = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      const left = isNonImeKey(event, "ArrowLeft");
      if (!left && !isNonImeKey(event, "ArrowRight")) return;
      event.preventDefault();
      onChange((current) =>
        Math.max(0, Math.min(100, current + (left ? -1 : 1))),
      );
    };
    window.addEventListener("keydown", move);
    return () => window.removeEventListener("keydown", move);
  }, [onChange]);

  return (
    <>
      {curve && <CurvedDivider curve={curve} clipId={clipId} />}
      <input
        type="range"
        min={0}
        max={100}
        step="any"
        value={position}
        aria-label={t("Divider position")}
        aria-valuetext={`${Math.round(position)}%`}
        onChange={(event) => onDrag(event.currentTarget)}
        onPointerDown={(event) => event.stopPropagation()}
        className="peer absolute inset-0 m-0 size-full cursor-ew-resize touch-none appearance-none opacity-0 [&::-moz-range-thumb]:w-0 [&::-webkit-slider-thumb]:w-0 [&::-webkit-slider-thumb]:appearance-none"
        style={{
          clipPath: zoomed
            ? `inset(0 calc(${100 - position}% - 1.5rem) 0 calc(${position}% - 1.5rem))`
            : undefined,
        }}
      />
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 flex w-0.5 -translate-x-1/2 items-center justify-center peer-focus-visible:[&>span]:ring-ring motion-safe:peer-hover:[&>span]:scale-110 motion-safe:peer-active:[&>span]:scale-90",
          !curve && "bg-foreground ring-1 ring-background/70",
          sweep &&
            "motion-safe:transition-[left] motion-safe:duration-300 motion-safe:ease-out",
        )}
        style={{ left: `${position}%` }}
      >
        <span className="flex size-8 motion-safe:transition-transform motion-safe:duration-200 shrink-0 items-center justify-center rounded-full bg-foreground text-background ring-2 ring-background">
          <Icon name="ChevronLeft" className="size-3.5" />
          <Icon name="ChevronRight" className="size-3.5" />
        </span>
      </div>
    </>
  );
}

export function TimelineImageComparison({
  before,
  after,
  onUnpin,
}: {
  before: ComparisonImage;
  after: ComparisonImage;
  onUnpin: () => void;
}) {
  const t = useTranslate();
  const [beforeSize, setBeforeSize] = useState<ImageSize | null>(null);
  const [afterSize, setAfterSize] = useState<ImageSize | null>(null);
  const [failed, setFailed] = useState(false);
  const [position, setPosition] = useState(50);
  const [sweep, setSweep] = useState(false);
  const clipId = useId();
  const { curve, drag, straighten } = useDividerBend(position);
  const moveDivider = useCallback<Dispatch<SetStateAction<number>>>(
    (next) => {
      straighten();
      setSweep(false);
      setPosition(next);
    },
    [straighten],
  );
  const reveal = (next: number) => {
    straighten();
    setSweep(true);
    setPosition(next);
  };
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const ready = !failed && beforeSize !== null && afterSize !== null;
  const sideBySide =
    ready &&
    (beforeSize.width !== afterSize.width ||
      beforeSize.height !== afterSize.height);
  const width = Math.max(beforeSize?.width ?? 1, afterSize?.width ?? 1);
  const height = Math.max(beforeSize?.height ?? 1, afterSize?.height ?? 1);
  const columns = sideBySide ? 2 : 1;
  const { isDragging, pointerHandlers, resetView, view, zoomAroundCenter } =
    usePanZoom({
      enabled: ready,
      limits: ZOOM_LIMITS,
      viewportElement: viewport,
      constrainView(view) {
        if (!viewport) return view;
        const size = {
          width: viewport.clientWidth / columns,
          height: viewport.clientHeight,
        };
        return constrainPanZoomOffset({
          contentSize: size,
          viewportSize: size,
          view,
        });
      },
    });
  const zoomed = view.scale > 1;
  const images = [
    { ...before, label: t("Before"), size: beforeSize, setSize: setBeforeSize },
    { ...after, label: t("After"), size: afterSize, setSize: setAfterSize },
  ];

  function renderCaption(index: 0 | 1) {
    const { label, size, alt } = images[index]!;
    const caption = (
      <span className="min-w-0 truncate">
        {label}
        {sideBySide && size && ` · ${size.width} × ${size.height}`}
        {alt && ` · ${alt}`}
      </span>
    );
    if (!ready || sideBySide)
      return <div className="min-w-0 truncate">{caption}</div>;
    const target = index === 0 ? 100 : 0;
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn(
          COARSE_POINTER_PROMPT_ACTION_BUTTON_CLASS,
          "min-w-0 flex-1 text-xs aria-pressed:bg-state-active",
          index === 0 ? "justify-start" : "justify-end",
        )}
        aria-pressed={position === target}
        onClick={() => reveal(position === target ? 50 : target)}
      >
        {index === 0 && <Icon aria-hidden name="ChevronLeft" />}
        {caption}
        {index === 1 && <Icon aria-hidden name="ChevronRight" />}
      </Button>
    );
  }

  return (
    <div className="mx-12 my-10 flex min-w-0 flex-1 cursor-default flex-col gap-3 self-stretch rounded-xl bg-popover p-3 text-popover-foreground max-sm:mx-0">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-auto flex items-center gap-2 text-sm font-medium max-sm:hidden">
          <Icon name="Columns2" className="size-4" />
          {t("Compare images")}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={COARSE_POINTER_PROMPT_ACTION_BUTTON_CLASS}
          onClick={onUnpin}
        >
          <Icon name="PinOff" />
          {t("Unpin")}
        </Button>
        <div
          role="group"
          aria-label={t("Comparison zoom")}
          className="flex gap-0.5 rounded-md bg-surface-recessed p-0.5 max-sm:ml-auto"
        >
          {[100, 125].map((zoom) => (
            <Button
              key={zoom}
              type="button"
              variant="ghost"
              size="sm"
              className={COARSE_POINTER_PROMPT_ACTION_BUTTON_CLASS}
              disabled={!ready}
              aria-pressed={view.scale === zoom / 100}
              onClick={() =>
                zoom === 100
                  ? resetView()
                  : zoomAroundCenter(zoom / 100 - view.scale)
              }
            >
              {zoom}%
            </Button>
          ))}
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center [container-type:size]">
        {!ready && (
          <span
            role={failed ? "alert" : "status"}
            className="rounded-lg bg-popover p-3 text-sm text-popover-foreground"
          >
            {failed
              ? t("Could not load images for comparison.")
              : t("Loading image…")}
          </span>
        )}
        <div
          ref={setViewport}
          className={cn(
            "relative isolate touch-none overflow-hidden rounded-lg select-none",
            !ready && "hidden",
            zoomed && (isDragging ? "cursor-grabbing" : "cursor-grab"),
          )}
          style={{
            width: `min(${width * columns}px, 100cqw, ${(100 * width * columns) / height}cqh)`,
            aspectRatio: (width * columns) / height,
          }}
          {...(zoomed ? pointerHandlers : {})}
        >
          {images.map(({ src, alt, label, size, setSize }, index) => (
            <div
              key={index}
              className={cn(
                "absolute inset-y-0 overflow-hidden",
                sweep &&
                  !sideBySide &&
                  index === 1 &&
                  "motion-safe:transition-[clip-path] motion-safe:duration-300 motion-safe:ease-out",
                sideBySide
                  ? index === 0
                    ? "left-0 w-1/2"
                    : "right-0 w-1/2"
                  : "inset-x-0",
              )}
              style={{
                clipPath:
                  !sideBySide && index === 1
                    ? curve
                      ? `url(#${clipId})`
                      : `inset(0 0 0 ${position}%)`
                    : undefined,
              }}
            >
              <div
                className={cn(
                  "flex size-full items-center justify-center",
                  !isDragging &&
                    "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out",
                )}
                style={{ transform: createPanZoomTransform(view) }}
              >
                <img
                  src={src}
                  alt={alt || label}
                  draggable={false}
                  className="h-auto"
                  style={{
                    ...IMAGE_TRANSPARENCY_CHECKER_STYLE,
                    width: size ? `${(100 * size.width) / width}%` : undefined,
                  }}
                  onLoad={({ currentTarget: image }) => {
                    if (!image.naturalWidth || !image.naturalHeight) {
                      setFailed(true);
                      return;
                    }
                    setSize({
                      width: image.naturalWidth,
                      height: image.naturalHeight,
                    });
                  }}
                  onError={() => setFailed(true)}
                />
              </div>
            </div>
          ))}
          {ready && !sideBySide && (
            <ComparisonDivider
              position={position}
              onChange={moveDivider}
              curve={curve}
              clipId={clipId}
              onDrag={(input) => {
                drag(input);
                setSweep(false);
                setPosition(input.valueAsNumber);
              }}
              sweep={sweep}
              zoomed={zoomed}
            />
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        {renderCaption(0)}
        {ready && !sideBySide && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
              COARSE_POINTER_PROMPT_ACTION_BUTTON_CLASS,
              "tabular-nums text-xs aria-pressed:bg-state-active",
            )}
            aria-label={t("Center divider")}
            aria-pressed={position === 50}
            onClick={() => reveal(50)}
          >
            <Icon aria-hidden name="Columns2" /> 50%
          </Button>
        )}
        {renderCaption(1)}
      </div>
    </div>
  );
}
