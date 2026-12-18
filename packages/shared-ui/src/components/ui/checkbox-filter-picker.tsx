import { useDeferredValue, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import {
  BRANCH_PICKER_CONTENT_CLASS_NAME,
  BranchPickerNavigation,
  BranchPickerRow,
  BranchPickerSearch,
} from "./branch-picker-primitives";
import { Button } from "./button";
import { Icon, type IconName } from "./icon";
import { LIST_HOVER_TRANSITION } from "./motion";
import { blurActiveKeyboardInputWithin } from "./overlay-trigger";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const ALL_VALUE = "\u0000all";
const MOBILE_CLASS_NAME = "h-[min(24rem,70dvh)]";

export interface CheckboxFilterOption {
  value: string;
  label: string;
  detail?: string;
}

export type CheckboxFilterSelection = readonly string[] | null;

export const CHECKBOX_FILTER_TRIGGER_CLASS = cn(
  LIST_HOVER_TRANSITION,
  "h-7 max-w-44 min-w-0 gap-1 rounded-md px-1.5 text-xs font-normal shadow-none hover:bg-state-hover data-[state=open]:bg-state-hover",
);

export function filterCheckboxOptions(
  options: readonly CheckboxFilterOption[],
  query: string,
): CheckboxFilterOption[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...options];
  return options.filter((option) => {
    const haystack = `${option.label} ${option.detail ?? ""}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function toggleCheckboxFilterValue(
  selection: CheckboxFilterSelection,
  options: readonly CheckboxFilterOption[],
  value: string,
): CheckboxFilterSelection {
  const all = options.map((option) => option.value);
  const current = selection ?? all;
  const next = current.includes(value)
    ? current.filter((entry) => entry !== value)
    : [...current, value];
  return all.every((entry) => next.includes(entry)) ? null : next;
}

export function checkboxFilterSummary(
  selection: CheckboxFilterSelection,
  options: readonly CheckboxFilterOption[],
  labels: { all: string; none: string; many: (count: number) => string },
): string {
  if (selection === null) return labels.all;
  const chosen = options.filter((option) => selection.includes(option.value));
  if (chosen.length === 0) return labels.none;
  if (chosen.length === 1) return chosen[0]!.label;
  return labels.many(chosen.length);
}

export function CheckboxFilterPicker({
  label,
  allLabel,
  triggerLabel,
  triggerIcon = "Filter",
  filterLabel,
  options,
  selection,
  onChange,
  searchPlaceholder,
  emptyText = "No matches.",
  align = "start",
}: {
  label: string;
  allLabel: string;
  triggerLabel: string;
  triggerIcon?: IconName;
  filterLabel?: string;
  options: readonly CheckboxFilterOption[];
  selection: CheckboxFilterSelection;
  onChange: (selection: CheckboxFilterSelection) => void;
  searchPlaceholder?: string;
  emptyText?: string;
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scrollRef.current !== null) scrollRef.current.scrollTop = 0;
  }, [deferredQuery]);
  const filtered = filterCheckboxOptions(options, deferredQuery);
  const searching = deferredQuery.trim().length > 0;
  const isChecked = (value: string) =>
    selection === null || selection.includes(value);
  const updateOpen = (next: boolean) => {
    if (!next) {
      blurActiveKeyboardInputWithin(inputRef.current);
      setQuery("");
    }
    setOpen(next);
  };
  return (
    <Popover open={open} onOpenChange={updateOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={filterLabel ?? `Filter by ${label.toLowerCase()}`}
          className={cn(
            CHECKBOX_FILTER_TRIGGER_CLASS,
            selection === null
              ? "text-muted-foreground hover:text-foreground"
              : "font-medium text-foreground",
          )}
        >
          <Icon name={triggerIcon} className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">{triggerLabel}</span>
          <Icon
            name="ChevronDown"
            className="size-3 shrink-0 text-muted-foreground"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        mobileClassName={MOBILE_CLASS_NAME}
        align={align}
        sideOffset={6}
        collisionPadding={16}
        mobileTitle={label}
        autoFocusRef={inputRef}
        className={cn(
          BRANCH_PICKER_CONTENT_CLASS_NAME,
          "max-md:min-h-0 max-md:flex-1 md:min-w-56",
        )}
      >
        <BranchPickerNavigation
          highlight={searching ? filtered[0]?.value : ALL_VALUE}
          query={deferredQuery}
        >
          <BranchPickerSearch
            inputRef={inputRef}
            query={query}
            onQueryChange={setQuery}
            ariaLabel={searchPlaceholder ?? `Search ${label.toLowerCase()}`}
            placeholder={searchPlaceholder ?? `Search ${label.toLowerCase()}`}
          />
          <div
            ref={scrollRef}
            role="group"
            aria-label={label}
            className="min-h-0 max-h-[60vh] overflow-y-auto overscroll-contain p-1 max-md:max-h-none max-md:flex-1 md:max-h-80"
            onWheel={(event) => event.stopPropagation()}
          >
            {searching ? null : (
              <>
                <BranchPickerRow
                  value={ALL_VALUE}
                  checkbox
                  selected={selection === null}
                  title={allLabel}
                  onSelect={() => onChange(selection === null ? [] : null)}
                >
                  <span className="min-w-0 flex-1 truncate">{allLabel}</span>
                </BranchPickerRow>
                <div className="-mx-1 my-1 h-px bg-border" />
              </>
            )}
            {filtered.map((option) => (
              <BranchPickerRow
                key={option.value}
                value={option.value}
                checkbox
                selected={isChecked(option.value)}
                title={option.detail ?? option.label}
                onSelect={() =>
                  onChange(
                    toggleCheckboxFilterValue(selection, options, option.value),
                  )
                }
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.detail !== undefined ? (
                  <span className="min-w-0 max-w-1/2 shrink truncate text-2xs text-subtle-foreground">
                    {option.detail}
                  </span>
                ) : null}
              </BranchPickerRow>
            ))}
            {filtered.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                {emptyText}
              </p>
            ) : null}
          </div>
        </BranchPickerNavigation>
      </PopoverContent>
    </Popover>
  );
}
