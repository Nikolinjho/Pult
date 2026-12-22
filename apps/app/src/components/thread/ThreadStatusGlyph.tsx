import { Icon, type IconName } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import type {
  PluginComposerThreadRowStatus,
  PluginSidebarThreadIndicator,
  PluginThreadStatusGlyphProps,
} from "@pult/plugin-sdk";
import {
  threadIndicatorLabel,
  visibleThreadRowStatus,
} from "@pult/plugin-sdk/internal/thread-status";
import { useTranslate } from "@/lib/i18n";
import { pluginIconName } from "@/components/plugin/PluginIcon";
import {
  SIDEBAR_STATUS_ICON_CLASS,
  SIDEBAR_SUCCESS_STATUS_COLOR_CLASS,
  SIDEBAR_SUCCESS_STATUS_DOT_CLASS,
  SIDEBAR_WORKING_STATUS_COLOR_CLASS,
} from "@pult/shared-ui/sidebar-row-classes";

const WORKING_ACTIVITY_ICONS = {
  workflow: "Workflow",
  "background-agent": "UserRoundPlus",
  "background-command": "Terminal",
  "plan-mode": "ListTodo",
} satisfies Partial<Record<PluginSidebarThreadIndicator, IconName>>;

const WAITING_ICONS = {
  "waiting-for-input": "CircleQuestion",
  "queued-waiting": "Clock",
} satisfies Partial<Record<PluginSidebarThreadIndicator, IconName>>;

function ThreadDraftIndicator({
  hideIdleLabel = false,
  isWorking,
  size,
}: {
  hideIdleLabel?: boolean;
  isWorking: boolean;
  size: "default" | "compact";
}) {
  const t = useTranslate();
  const label = t(
    threadIndicatorLabel(isWorking ? "working-draft" : "draft") ?? "",
  );
  return (
    <Icon
      name="Edit"
      className={cn(
        "pointer-events-none shrink-0",
        size === "compact" ? "size-3.5" : SIDEBAR_STATUS_ICON_CLASS,
        isWorking
          ? ["animate-shine-icon", SIDEBAR_WORKING_STATUS_COLOR_CLASS]
          : "text-muted-foreground",
      )}
      {...(!isWorking && hideIdleLabel
        ? { "aria-hidden": true }
        : { "aria-label": label })}
    />
  );
}

function PluginThreadRowStatusIndicator({
  status,
  size,
}: {
  status: PluginComposerThreadRowStatus;
  size: "default" | "compact";
}) {
  const iconSizeClass =
    size === "compact" ? "size-3.5" : SIDEBAR_STATUS_ICON_CLASS;
  if (status.tone === "running") {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center motion-safe:animate-pulse",
          iconSizeClass,
          "text-success",
        )}
      >
        <Icon
          name={pluginIconName(status.icon)}
          className={cn(
            "pointer-events-none shrink-0 animate-shine-icon",
            iconSizeClass,
          )}
          aria-label={status.label}
        />
      </span>
    );
  }

  return (
    <Icon
      name={pluginIconName(status.icon)}
      className={cn(
        "pointer-events-none shrink-0",
        iconSizeClass,
        status.tone === "success"
          ? SIDEBAR_SUCCESS_STATUS_COLOR_CLASS
          : status.tone === "error"
            ? "text-destructive"
            : "text-muted-foreground",
      )}
      aria-label={status.label}
    />
  );
}

export function ThreadStatusGlyph({
  indicator,
  archived = false,
  rowStatus = null,
  hideIdleDraftLabel = false,
  size = "default",
}: PluginThreadStatusGlyphProps) {
  const t = useTranslate();
  const iconSizeClass =
    size === "compact" ? "size-3.5" : SIDEBAR_STATUS_ICON_CLASS;
  if (archived) {
    return (
      <Icon
        name="Archive"
        className={iconSizeClass}
        aria-label={t("Archived thread")}
      />
    );
  }
  const shownRowStatus = visibleThreadRowStatus(indicator, rowStatus);
  if (shownRowStatus) {
    return (
      <PluginThreadRowStatusIndicator status={shownRowStatus} size={size} />
    );
  }

  const indicatorText = threadIndicatorLabel(indicator);
  const indicatorLabel = indicatorText === null ? undefined : t(indicatorText);

  switch (indicator) {
    case "unread-error":
    case "queued-failed":
      return (
        <Icon
          name="CircleX"
          className={cn("text-destructive", iconSizeClass)}
          aria-label={indicatorLabel}
        />
      );
    case "waiting-for-host":
      return (
        <span className="inline-flex" title={indicatorLabel}>
          <Icon
            name="CloudOff"
            className={cn("text-warning-text", iconSizeClass)}
            aria-label={indicatorLabel}
          />
        </span>
      );
    case "waiting-for-input":
    case "queued-waiting":
      return (
        <Icon
          name={WAITING_ICONS[indicator]}
          className={cn("text-muted-foreground/75", iconSizeClass)}
          aria-label={indicatorLabel}
        />
      );
    case "working-draft":
      return <ThreadDraftIndicator isWorking size={size} />;
    case "workflow":
    case "background-agent":
    case "background-command":
    case "plan-mode":
      return (
        <Icon
          name={WORKING_ACTIVITY_ICONS[indicator]}
          className={cn(
            "animate-shine-icon",
            SIDEBAR_WORKING_STATUS_COLOR_CLASS,
            iconSizeClass,
          )}
          aria-label={indicatorLabel}
        />
      );
    case "runtime":
      return (
        <Icon
          name="Loading"
          className={cn(
            "animate-spin motion-reduce:animate-none",
            SIDEBAR_WORKING_STATUS_COLOR_CLASS,
            iconSizeClass,
          )}
          aria-label={indicatorLabel}
        />
      );
    case "draft":
      return (
        <ThreadDraftIndicator
          hideIdleLabel={hideIdleDraftLabel}
          isWorking={false}
          size={size}
        />
      );
    case "unread-success":
      return (
        <span
          role="img"
          className={SIDEBAR_SUCCESS_STATUS_DOT_CLASS}
          aria-label={indicatorLabel}
        />
      );
    case "none":
      return null;
  }
}
