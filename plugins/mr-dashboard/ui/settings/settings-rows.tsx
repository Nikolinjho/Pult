import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";

export function SettingsCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3.5">
      <div className="divide-y divide-border">{children}</div>
    </div>
  );
}

export function SettingRow({
  label,
  description,
  anchor,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  anchor?: string;
  children?: ReactNode;
}) {
  return (
    <div
      data-settings-anchor={anchor}
      className="flex w-full min-w-0 flex-row items-start justify-between gap-5 py-2.5 first:pt-0 last:pb-0"
    >
      <div className="min-w-0 flex-1">
        <div className="min-w-0 text-sm font-normal text-foreground">
          {label}
        </div>
        {description === undefined ? null : (
          <div className="mt-0.5 text-xs leading-snug text-subtle-foreground">
            {description}
          </div>
        )}
      </div>
      {children === undefined ? null : (
        <div className="flex shrink-0 items-center justify-end gap-2 self-center">
          {children}
        </div>
      )}
    </div>
  );
}

export function ChoiceDropdown<Value extends string>({
  label,
  value,
  options,
  onSelect,
  disabled,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onSelect: (value: Value) => void;
  disabled?: boolean;
}) {
  const current = options.find((option) => option.value === value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label={label}
          className="h-7 w-44 justify-between border-border/60 bg-card px-2 text-xs"
        >
          <span className="min-w-0 truncate">{current?.label ?? value}</span>
          <Icon name="ChevronDown" className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-[var(--radix-dropdown-menu-trigger-width)]"
      >
        {options.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onSelect={() => onSelect(option.value)}
          >
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function InlineError({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p className="text-xs text-destructive-text" role="alert">
      {message}
    </p>
  );
}
