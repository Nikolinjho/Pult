import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefCallback,
} from "react";
import { cn } from "@pult/shared-ui/lib/utils";
import { CONTROL_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import { COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { ToggleGroup, ToggleGroupItem } from "@pult/shared-ui/toggle-group";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { useLanguage } from "@/lib/i18n";
import { TimelineCallExpansionContext } from "./TimelineReasoningExpansion.js";

const russianPlural = new Intl.PluralRules("ru");

function russianErrorCount(count: number) {
  const form = russianPlural.select(count);
  const noun = form === "one" ? "ошибка" : form === "few" ? "ошибки" : "ошибок";
  return `${count} ${noun}`;
}

export function TimelineErrorCount({
  count,
  controlRef,
  onShowErrors,
}: {
  count: number;
  controlRef: RefCallback<HTMLElement>;
  onShowErrors: () => void;
}) {
  const russian = useLanguage() === "ru";
  const label = russian
    ? russianErrorCount(count)
    : `${count} ${count === 1 ? "error" : "errors"}`;
  const action = russian
    ? "Показать только ошибки инструментов"
    : "Show only tool errors";
  return (
    <button
      type="button"
      aria-label={`${action} · ${label}`}
      ref={controlRef}
      onClick={onShowErrors}
      className={cn(
        "mr-2 shrink-0 rounded bg-destructive/10 px-1.5 text-xs leading-5 font-medium text-destructive-text tabular-nums hover:bg-destructive/20 focus-visible:outline-2 focus-visible:outline-ring max-md:pointer-coarse:h-7",
        CONTROL_HOVER_TRANSITION,
        "motion-reduce:transition-none",
      )}
    >
      {label}
    </button>
  );
}

const filterItemClass = cn(
  COARSE_POINTER_COMPACT_ROW_HEIGHT_CLASS,
  "relative gap-1.5 rounded px-2 text-xs text-muted-foreground tabular-nums data-[state=on]:bg-transparent data-[state=on]:text-foreground motion-reduce:transition-none",
);

export function TimelineCallFilter({
  count,
  controlRef,
  errorCount,
  errorsOnly,
  onChange,
  children,
}: {
  count: number;
  controlRef: RefCallback<HTMLElement>;
  errorCount: number;
  errorsOnly: boolean;
  onChange: (errorsOnly: boolean) => void;
  children: ReactNode;
}) {
  const russian = useLanguage() === "ru";
  const [expansions] = useState(() => new Map<string, boolean>());
  const reducedMotion = usePrefersReducedMotion();
  const results = useRef<HTMLDivElement>(null);
  const previous = useRef(errorsOnly);
  useLayoutEffect(() => {
    if (previous.current === errorsOnly) return;
    previous.current = errorsOnly;
    if (reducedMotion) return;
    const animation = results.current?.animate?.(
      [
        { opacity: 0.25, transform: `translateY(${errorsOnly ? 8 : -8}px)` },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 280, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [errorsOnly, reducedMotion]);

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {errorCount > 0 && (
        <ToggleGroup
          ref={controlRef}
          type="single"
          aria-label={russian ? "Фильтр вызовов" : "Filter tool calls"}
          value={errorsOnly ? "errors" : "all"}
          onValueChange={(value) => {
            if (value) onChange(value === "errors");
          }}
          className="relative grid max-w-full grid-cols-2 gap-0 self-start rounded-md bg-muted/60 p-0.5"
        >
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-0.5 right-1/2 rounded shadow-xs motion-safe:transition-[translate,background-color] motion-safe:duration-300 motion-safe:ease-out",
              errorsOnly
                ? "translate-x-full bg-destructive/15"
                : "bg-surface-raised",
            )}
          />
          <ToggleGroupItem
            value="all"
            className={filterItemClass}
            onFocus={() => {
              if (errorsOnly) onChange(false);
            }}
          >
            {russian ? "Все" : "All"} <span>{count}</span>
          </ToggleGroupItem>
          <ToggleGroupItem
            value="errors"
            className={cn(
              filterItemClass,
              "data-[state=on]:text-destructive-text",
            )}
            onFocus={() => {
              if (!errorsOnly) onChange(true);
            }}
          >
            {russian ? "Ошибки" : "Errors"} <span>{errorCount}</span>
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      <TimelineCallExpansionContext.Provider value={expansions}>
        <div ref={results}>{children}</div>
      </TimelineCallExpansionContext.Provider>
    </div>
  );
}
