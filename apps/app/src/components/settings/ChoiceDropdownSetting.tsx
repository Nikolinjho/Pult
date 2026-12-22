import { useTranslate } from "@/lib/i18n";
import type { ReactNode } from "react";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { COARSE_POINTER_ICON_SIZE_CLASS } from "@pult/shared-ui/coarse-pointer-sizing";
import { Button } from "@pult/shared-ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@pult/shared-ui/dropdown-menu";
import { SettingsWithControl } from "@/components/ui/settings-section";

export interface ChoiceDropdownOption<Key extends string = string> {
  key: Key;
  title: string;
  description: string;
  disabled?: boolean;
}

export function ChoiceDropdownSetting<Key extends string>({
  label,
  description,
  triggerAriaLabel,
  options,
  selected,
  onSelect,
  disabled = false,
  children,
}: {
  label: string;
  description: ReactNode;
  triggerAriaLabel: string;
  options: readonly ChoiceDropdownOption<Key>[];
  selected: Pick<ChoiceDropdownOption<Key>, "key" | "title">;
  onSelect: (key: Key) => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslate();
  return (
    <SettingsWithControl label={label} description={description}>
      <div className="flex w-full min-w-0 items-center gap-2 @min-[36rem]/settings:w-auto">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-auto min-h-8 min-w-0 flex-1 justify-between py-1 @min-[36rem]/settings:w-40 @min-[36rem]/settings:flex-none"
              aria-label={`${t(triggerAriaLabel)}: ${t(selected.title)}`}
              disabled={disabled}
            >
              <span className="min-w-0 whitespace-normal wrap-anywhere text-left">
                {t(selected.title)}
              </span>
              <Icon
                name="ChevronDown"
                className="size-3.5 text-muted-foreground"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            {options.map((option) => (
              <DropdownMenuItem
                key={option.key}
                role="menuitemradio"
                aria-checked={selected.key === option.key}
                disabled={option.disabled}
                onSelect={() => onSelect(option.key)}
                className="flex items-start gap-2"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="whitespace-normal wrap-anywhere">
                    {t(option.title)}
                  </span>
                  <span className="whitespace-normal break-words text-xs text-muted-foreground">
                    {t(option.description)}
                  </span>
                </span>
                <Icon
                  name="Check"
                  className={cn(
                    "ml-auto mt-0.5",
                    selected.key !== option.key && "opacity-0",
                    COARSE_POINTER_ICON_SIZE_CLASS,
                  )}
                />
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {children}
      </div>
    </SettingsWithControl>
  );
}
