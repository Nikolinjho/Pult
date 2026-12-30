import type { ReactNode } from "react";
import type { AutomationResponse } from "./src/rpc-types";
import {
  formatSchedule,
  formatScheduleMetadata,
  scheduleLabels,
} from "./lib/format-schedule";
import { cn } from "@/lib/utils";
import { Icon, type IconName } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function automationErrorMessage(
  automation: Pick<
    AutomationResponse,
    "lastError" | "lastRunStatus" | "eventCheck"
  >,
): string | null {
  if (automation.eventCheck?.error) return automation.eventCheck.error;
  return automation.lastRunStatus === "running" ? null : automation.lastError;
}

export function automationScheduleItems(
  automation: Pick<
    AutomationResponse,
    "enabled" | "trigger" | "nextRunAt" | "runCount" | "lastRunStatus"
  >,
  surface: "overview" | "detail",
  language: "en" | "ru",
) {
  const schedule = formatSchedule(automation, language);
  const status = formatScheduleMetadata(automation, surface, language);
  const labels = scheduleLabels[language];
  const wrap = surface === "detail";
  const nextLabel =
    automation.trigger.triggerType === "event"
      ? labels.nextCheck
      : labels.nextRun;
  return [
    <AutomationMetadataItem
      key="schedule"
      icon="DateTime"
      iconLabel={labels.schedule}
      title={schedule}
      wrap={wrap}
    >
      {schedule}
    </AutomationMetadataItem>,
    status === null ? null : (
      <AutomationMetadataItem
        key="status"
        icon={status.isNextRun ? "CalendarCheckOut02" : undefined}
        iconLabel={status.isNextRun ? nextLabel : undefined}
        title={status.text}
        wrap={wrap}
      >
        {status.text}
      </AutomationMetadataItem>
    ),
  ];
}

export function AutomationMetadataItem({
  children,
  icon,
  iconLabel,
  title,
  wrap = false,
}: {
  children: ReactNode;
  icon?: IconName;
  iconLabel?: string;
  title?: string;
  wrap?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-4 min-w-0 gap-1.5",
        wrap
          ? "items-start whitespace-normal"
          : "items-center whitespace-nowrap leading-4",
      )}
    >
      {icon && iconLabel ? (
        <TooltipProvider delayDuration={250}>
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                role="img"
                aria-label={iconLabel}
                tabIndex={0}
                className="inline-flex shrink-0 items-center rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <Icon name={icon} className="size-3.5" aria-hidden />
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">{iconLabel}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : null}
      <span
        className={cn(
          "min-w-0",
          wrap ? "[overflow-wrap:anywhere]" : "truncate",
        )}
        title={title}
      >
        {children}
      </span>
    </span>
  );
}
