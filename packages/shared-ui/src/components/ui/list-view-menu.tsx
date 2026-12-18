import { useState, type ReactNode } from "react";
import { Button } from "./button";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "./coarse-pointer-sizing";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { useIsCompactViewport } from "./hooks/use-compact-viewport";
import { Icon, type IconName } from "./icon";
import { SIDEBAR_CONTROL_BUTTON_CLASS } from "./sidebar-row-classes";

export const LIST_VIEW_PAGE_CONTENT_CLASS = "w-max min-w-28 max-w-64";
export const LIST_VIEW_ORGANIZE_CONTENT_CLASS = "min-w-32";

const PAGE_ITEM_CLASS =
  "[&>[data-icon-root]:last-child]:size-3 [&>[data-icon-root]:last-child]:text-subtle-foreground";

export interface ListViewMenuPage {
  id: string;
  label: string;
  icon: IconName;
  contentClassName?: string;
  render: () => ReactNode;
}

export type ListViewSortDirection = "ascending" | "descending";

export interface ListViewSortOption<Value extends string> {
  value: Value;
  label: string;
  direction?: ListViewSortDirection;
}

function CheckSlot({
  checked,
  icon = "Check",
}: {
  checked: boolean;
  icon?: IconName;
}) {
  return (
    <span className="ml-auto inline-flex size-4 shrink-0 items-center justify-center">
      {checked && <Icon name={icon} className="size-4" />}
    </span>
  );
}

export function ListViewMenuSection({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenuGroup aria-label={label}>
      <DropdownMenuLabel>{label}</DropdownMenuLabel>
      {children}
    </DropdownMenuGroup>
  );
}

export function ListViewMenuCheckItem({
  checked,
  onToggle,
  title,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  title?: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenuItem
      role="menuitemcheckbox"
      aria-checked={checked}
      title={title}
      onSelect={(event) => {
        event.preventDefault();
        onToggle();
      }}
    >
      {children}
      <CheckSlot checked={checked} />
    </DropdownMenuItem>
  );
}

export function ListViewMenuRadioItem({
  checked,
  onSelect,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenuItem
      role="menuitemradio"
      aria-checked={checked}
      onSelect={(event) => {
        event.preventDefault();
        onSelect();
      }}
    >
      {children}
      <CheckSlot checked={checked} />
    </DropdownMenuItem>
  );
}

export function ListViewSortItems<Value extends string>({
  language = "en",
  options,
  value,
  direction,
  onChange,
}: {
  language?: "en" | "ru";
  options: readonly ListViewSortOption<Value>[];
  value: Value;
  direction: ListViewSortDirection | "default" | null;
  onChange: (value: Value, direction: ListViewSortDirection | null) => void;
}) {
  return (
    <DropdownMenuGroup aria-label={language === "ru" ? "Сортировка" : "Sort"}>
      {options.map((option) => {
        const selected = value === option.value;
        if (direction === null || option.direction === undefined)
          return (
            <ListViewMenuRadioItem
              key={option.value}
              checked={selected}
              onSelect={() => onChange(option.value, null)}
            >
              {option.label}
            </ListViewMenuRadioItem>
          );
        const current =
          direction === "default" ? option.direction : direction;
        const next = selected
          ? current === "ascending"
            ? "descending"
            : "ascending"
          : option.direction;
        const directionLabel =
          language === "ru"
            ? current === "ascending"
              ? "по возрастанию. Сортировать по убыванию"
              : "по убыванию. Сортировать по возрастанию"
            : `${current}. Sort ${next}`;
        return (
          <DropdownMenuItem
            key={option.value}
            role="menuitemradio"
            aria-checked={selected}
            aria-label={
              selected ? `${option.label}, ${directionLabel}` : option.label
            }
            onSelect={(event) => {
              event.preventDefault();
              onChange(option.value, next);
            }}
          >
            {option.label}
            {selected && <span className="sr-only">, {directionLabel}</span>}
            <CheckSlot
              checked={selected}
              icon={current === "ascending" ? "ArrowUp" : "ArrowDown"}
            />
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuGroup>
  );
}

export function ListViewMenuContents({
  language = "en",
  pages,
  compact,
  page,
  onPageChange,
  leading,
  trailing,
}: {
  language?: "en" | "ru";
  pages: readonly ListViewMenuPage[];
  compact: boolean;
  page: string | null;
  onPageChange: (page: string | null) => void;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const active = compact ? pages.find((entry) => entry.id === page) : undefined;
  if (active !== undefined) {
    return (
      <>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault();
            onPageChange(null);
          }}
        >
          <Icon name="ChevronLeft" />
          {language === "ru" ? "Назад" : "Back"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {active.render()}
      </>
    );
  }
  return (
    <>
      {leading}
      {pages.map((item) =>
        compact ? (
          <DropdownMenuItem
            key={item.id}
            className={PAGE_ITEM_CLASS}
            onSelect={(event) => {
              event.preventDefault();
              onPageChange(item.id);
            }}
          >
            <Icon name={item.icon} />
            {item.label}
            <Icon name="ChevronRight" className="ml-auto" />
          </DropdownMenuItem>
        ) : (
          <DropdownMenuSub key={item.id}>
            <DropdownMenuSubTrigger className={PAGE_ITEM_CLASS}>
              <Icon name={item.icon} />
              {item.label}
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent
                className={item.contentClassName ?? LIST_VIEW_PAGE_CONTENT_CLASS}
              >
                {item.render()}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        ),
      )}
      {trailing}
    </>
  );
}

export function ListViewMenu({
  label,
  language = "en",
  pages,
  leading,
  trailing,
  open,
  onOpenChange,
  onCloseAutoFocus,
  side = "right",
  align = "start",
  sideOffset = 8,
  triggerProps,
}: {
  label: string;
  language?: "en" | "ru";
  pages: readonly ListViewMenuPage[];
  leading?: ReactNode;
  trailing?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  triggerProps?: Record<`data-${string}`, string>;
}) {
  const compact = useIsCompactViewport();
  const [page, setPage] = useState<string | null>(null);
  const changeOpen = (next: boolean) => {
    if (!next) setPage(null);
    onOpenChange?.(next);
  };
  const actionsLabel =
    language === "ru" ? `Действия — ${label}` : `${label} actions`;
  const activePage = pages.find((entry) => entry.id === page);
  return (
    <DropdownMenu open={open} onOpenChange={changeOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={actionsLabel}
          className={SIDEBAR_CONTROL_BUTTON_CLASS}
          {...triggerProps}
        >
          <Icon
            name="MoreHorizontal"
            className={COARSE_POINTER_ICON_SIZE_CLASS}
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        onCloseAutoFocus={onCloseAutoFocus}
        mobileTitle={activePage?.label ?? actionsLabel}
      >
        <ListViewMenuContents
          language={language}
          pages={pages}
          compact={compact}
          page={page}
          onPageChange={setPage}
          leading={leading}
          trailing={trailing}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
