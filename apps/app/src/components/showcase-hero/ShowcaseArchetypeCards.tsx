import { Icon } from "@pult/shared-ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import { cn } from "@pult/shared-ui/lib/utils";
import type { ShowcaseArchetype } from "./showcase-archetype";
import { accentInk, accentTint, neutral } from "./showcase-tokens";

export function ShowcaseExampleCard({
  icon,
  title,
  description,
  accentToken,
  tooltip,
  onClick,
}: {
  icon: ShowcaseArchetype["icon"];
  title: string;
  description: string;
  accentToken?: string;
  tooltip?: string;
  onClick: () => void;
}) {
  const card = (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex min-w-0 cursor-pointer flex-col items-start gap-1.5 rounded-lg border border-border",
        "bg-background p-3 text-start transition-colors duration-150 hover:duration-0",
        "hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-ring",
        "focus-visible:outline-none",
      )}
    >
      <div className="flex w-full items-center gap-2">
        <span
          className="flex size-6 shrink-0 items-center justify-center rounded-md"
          style={
            accentToken !== undefined
              ? {
                  background: accentTint(accentToken, 14),
                  color: accentInk(accentToken),
                }
              : {
                  background: neutral(5),
                  color: "var(--muted-foreground)",
                }
          }
        >
          <Icon name={icon} className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-sm font-medium text-foreground">
          {title}
        </span>
      </div>
      <span className="block min-h-[2lh] text-xs leading-normal text-muted-foreground [overflow-wrap:anywhere]">
        {description}
      </span>
    </button>
  );

  if (tooltip === undefined) return card;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{card}</TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}
