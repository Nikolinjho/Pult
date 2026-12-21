import type { ReactNode } from "react";
import { Pill } from "@pult/shared-ui/pill";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";

export function ProvenancePill({
  label,
  tooltip,
  accessibleLabel,
}: {
  label: string;
  tooltip?: ReactNode;
  accessibleLabel?: string;
}) {
  const badge = (
    <span
      role={accessibleLabel ? "note" : undefined}
      aria-label={accessibleLabel}
      tabIndex={tooltip === undefined ? undefined : 0}
      className="inline-flex max-w-full rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <Pill
        variant="secondary"
        size="sm"
        className="min-w-0 rounded-md border-0 bg-surface-recessed/45 px-2 py-1 text-2xs font-medium leading-none text-subtle-foreground shadow-none"
      >
        {label}
      </Pill>
    </span>
  );
  if (tooltip === undefined) return badge;
  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip>
        <TooltipTrigger asChild>{badge}</TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
