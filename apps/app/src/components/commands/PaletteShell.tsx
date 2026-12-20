import {
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEventHandler,
  type ReactNode,
  type Ref,
} from "react";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import { useComposedRefs } from "@radix-ui/react-compose-refs";
import { cn } from "@pult/shared-ui/lib/utils";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { useScrollOverflowState } from "@/components/thread/timeline/useScrollOverflowState";
import { PaletteModeChip, type PaletteModeChipProps } from "./PaletteModeChip";
import { PALETTE_INPUT_CLASS, PaletteInputBand } from "./PaletteInputBand";

export const PALETTE_SECTION_LABEL_CLASS =
  "px-2 py-1 text-xs font-normal leading-5 text-subtle-foreground";

export function PaletteShortcut({ children }: { children: string }) {
  return (
    <kbd
      aria-hidden="true"
      className="pointer-events-none inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-sm bg-state-hover/50 px-1.5 py-1 font-sans text-xs font-normal leading-none tabular-nums text-subtle-foreground"
    >
      {children}
    </kbd>
  );
}

export function PaletteCursor() {
  return (
    <span
      aria-hidden
      data-palette-cursor
      className="pointer-events-none absolute inset-0 -z-10 origin-top rounded-[inherit] bg-timeline-accent/10 before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-timeline-accent"
    />
  );
}

interface PaletteShellProps {
  activeDescendantId?: string;
  children: ReactNode;
  inputDescription: string;
  inputLabel: string;
  inputRef?: Ref<HTMLInputElement>;
  listId: string;
  listLabel: string;
  listRef?: Ref<HTMLDivElement>;
  modeChip?: PaletteModeChipProps;
  inputAccessory?: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  onInputChange: (value: string) => void;
  onInputKeyDown: KeyboardEventHandler<HTMLInputElement>;
  placeholder: string;
  value: string;
}

export function PaletteShell({
  activeDescendantId,
  children,
  inputDescription,
  inputLabel,
  inputRef,
  listId,
  listLabel,
  listRef,
  modeChip,
  inputAccessory,
  toolbar,
  footer,
  onInputChange,
  onInputKeyDown,
  placeholder,
  value,
}: PaletteShellProps) {
  const isCompact = useIsCompactViewport();
  const inputDescriptionId = useId();
  const {
    scrollRef: overflowScrollRef,
    topSentinelRef,
    bottomSentinelRef,
    aboveOverflow,
    belowOverflow,
  } = useScrollOverflowState<HTMLDivElement>({
    measureOverflow: true,
  });
  const viewportRef = useRef<HTMLDivElement>(null);
  const previousRow = useRef<HTMLElement | null>(null);
  const composedListRef = useComposedRefs(
    listRef,
    overflowScrollRef,
    viewportRef,
  );
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const cursor = viewport?.querySelector<HTMLElement>(
      "[data-palette-cursor]",
    );
    const row = cursor?.parentElement;
    const from = previousRow.current;
    previousRow.current = row ?? null;
    if (
      !viewport ||
      !cursor ||
      !row ||
      !from ||
      from === row ||
      !viewport.contains(from) ||
      !cursor.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;

    const start = from.getBoundingClientRect();
    const end = row.getBoundingClientRect();
    const delta = start.top - end.top;
    if (!delta || !end.height || Math.abs(delta) > viewport.clientHeight)
      return;
    const movement = cursor.animate(
      [
        {
          transform:
            "translateY(" +
            delta +
            "px) scaleY(" +
            start.height / end.height +
            ")",
        },
        { transform: "none" },
      ],
      { duration: 210, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" },
    );
    return () => movement.cancel();
  }, [activeDescendantId, value]);
  const resultsMask =
    aboveOverflow && belowOverflow
      ? "linear-gradient(to bottom, transparent 0, black 1.5rem, black calc(100% - 1.5rem), transparent 100%)"
      : aboveOverflow
        ? "linear-gradient(to bottom, transparent 0, black 1.5rem, black 100%)"
        : belowOverflow
          ? "linear-gradient(to bottom, black 0, black calc(100% - 1.5rem), transparent 100%)"
          : undefined;

  return (
    <TooltipProvider>
      <PaletteInputBand>
        {modeChip === undefined ? null : <PaletteModeChip {...modeChip} />}
        <input
          ref={inputRef}
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={activeDescendantId}
          aria-describedby={inputDescriptionId}
          aria-label={inputLabel}
          autoComplete="off"
          spellCheck={false}
          className={cn(PALETTE_INPUT_CLASS, isCompact && "text-base")}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={onInputKeyDown}
        />
        <span id={inputDescriptionId} className="sr-only">
          {inputDescription}
        </span>
        {inputAccessory}
      </PaletteInputBand>
      {toolbar}
      <div
        className={cn(
          "relative min-h-0 overflow-hidden rounded-b-[inherit] bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200",
          modeChip
            ? "motion-safe:slide-in-from-right-4"
            : "motion-safe:slide-in-from-bottom-2",
        )}
        data-palette-results-clip
      >
        <div
          ref={composedListRef}
          id={listId}
          role="listbox"
          aria-label={listLabel}
          className={`${isCompact ? "h-full" : "max-h-[min(24rem,50dvh)]"} overflow-y-auto p-1`}
          style={{
            WebkitMaskImage: resultsMask,
            maskImage: resultsMask,
          }}
          data-palette-results-viewport
        >
          <div
            ref={topSentinelRef}
            aria-hidden
            className="-mb-px h-px w-full"
            data-palette-scroll-sentinel="top"
          />
          {children}
          <div
            ref={bottomSentinelRef}
            aria-hidden
            className="h-px w-full"
            data-palette-scroll-sentinel="bottom"
          />
        </div>
      </div>
      {footer}
    </TooltipProvider>
  );
}
