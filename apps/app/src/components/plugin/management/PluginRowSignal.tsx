import type { ReactNode } from "react";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import type { PluginRowStatusSignal } from "./plugin-status";

export function PluginSignalLogo({
  children,
  signal,
  onStatusClick,
}: {
  children: ReactNode;
  signal: PluginRowStatusSignal | null;
  onStatusClick: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <span className="relative flex size-6 items-center justify-center">
      {children}
      {signal ? (
        <span className="absolute -bottom-1 -right-1">
          <PluginRowSignalView
            signal={signal}
            statusPresentation="badge"
            onStatusClick={onStatusClick}
          />
        </span>
      ) : null}
    </span>
  );
}

export function PluginRowSignalView({
  signal,
  onStatusClick,
  statusPresentation = "standalone",
}: {
  signal: PluginRowStatusSignal;
  onStatusClick: (trigger: HTMLButtonElement) => void;
  statusPresentation?: "standalone" | "badge";
}) {
  const statusDescription =
    signal.detail === null ? signal.label : `${signal.label}: ${signal.detail}`;

  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "shrink-0 rounded-full",
              statusPresentation === "badge"
                ? "size-4 bg-card ring-2 ring-card hover:bg-card"
                : "size-7",
              signal.tone === "error"
                ? "text-destructive hover:text-destructive"
                : signal.tone === "warning"
                  ? "text-warning-text hover:text-warning-text"
                  : "text-muted-foreground hover:text-muted-foreground",
            )}
            aria-label={statusDescription}
            onClick={(event) => onStatusClick(event.currentTarget)}
          >
            <Icon
              name={signal.icon}
              className={statusPresentation === "badge" ? "size-3.5" : "size-4"}
              aria-hidden
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{statusDescription}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
