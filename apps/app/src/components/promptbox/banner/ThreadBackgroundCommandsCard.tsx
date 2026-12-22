import { useLayoutEffect, useRef, useState } from "react";
import {
  isBackgroundAgentTaskType,
  type InterfaceLanguage,
} from "@pult/domain";
import type { TimelineWorkflowWorkRow } from "@pult/server-contract";
import {
  PROMPT_STACK_CARD_HEADER_BUTTON_CLASS,
  PROMPT_STACK_CARD_ROW_HEIGHT,
  PromptStackCard,
} from "@/components/promptbox/banner/PromptStackCard";
import { LiveDurationText } from "@/components/thread/timeline/LiveDurationText";
import { Icon } from "@pult/shared-ui/icon";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import {
  activityIconClass,
  activityMetaClass,
  activityRowClass,
  activityTextClass,
} from "@pult/shared-ui/activity-row-styles";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
  PromptStackCountSlot,
  PromptStackHoverChevron,
  useDisclosureFocusHandoff,
  AnimatedDisclosureBody,
} from "@pult/shared-ui/prompt-stack-disclosure";
import {
  fillTemplate,
  pluralLabel,
  type Translate,
  useLanguage,
  useTranslate,
} from "@/lib/i18n";

const BODY_ID = "thread-background-commands-card-body";
const TOGGLE_ID = "thread-background-commands-card-toggle";
const COMPACT_PROMPT_SHELL_MAX_WIDTH_REM = 34;
const DEFAULT_ROOT_FONT_SIZE_PX = 16;

function isCompactPromptShellWidth(width: number): boolean {
  const parsedRootFontSize =
    typeof window === "undefined"
      ? Number.NaN
      : Number.parseFloat(
          window.getComputedStyle(document.documentElement).fontSize,
        );
  const rootFontSize = Number.isFinite(parsedRootFontSize)
    ? parsedRootFontSize
    : DEFAULT_ROOT_FONT_SIZE_PX;
  return width <= COMPACT_PROMPT_SHELL_MAX_WIDTH_REM * rootFontSize;
}

interface BackgroundActivityDisplay {
  icon: "Terminal" | "UserRoundPlus";
  label: string;
  runningPrefix: string;
}

function backgroundActivityDisplay(
  row: TimelineWorkflowWorkRow,
): BackgroundActivityDisplay {
  if (isBackgroundAgentTaskType(row.taskType)) {
    return {
      icon: "UserRoundPlus",
      label: "Background agent",
      runningPrefix: "Running background agent:",
    };
  }
  return {
    icon: "Terminal",
    label: "Background command",
    runningPrefix: "Running background command:",
  };
}

function backgroundActivityGroupLabel(
  rows: readonly TimelineWorkflowWorkRow[],
): string {
  const hasAgent = rows.some((row) => isBackgroundAgentTaskType(row.taskType));
  const hasCommand = rows.some(
    (row) => !isBackgroundAgentTaskType(row.taskType),
  );
  if (hasAgent && hasCommand) {
    return "Background activity";
  }
  return hasAgent ? "Background agents" : "Background commands";
}

function backgroundActivityModel(row: TimelineWorkflowWorkRow): string | null {
  return isBackgroundAgentTaskType(row.taskType) ? row.model : null;
}

function backgroundActivityAriaLabel(
  row: TimelineWorkflowWorkRow,
  t: Translate,
  label = backgroundActivityDisplay(row).label,
): string {
  const model = backgroundActivityModel(row);
  const activity = `${t(label)}: ${row.description}`;
  return model
    ? `${activity} · ${fillTemplate(t("Model {model}"), { model })}`
    : activity;
}

function compactBackgroundActivityLabel(
  rows: readonly TimelineWorkflowWorkRow[],
  language: InterfaceLanguage,
): string {
  const agentCount = rows.filter((row) =>
    isBackgroundAgentTaskType(row.taskType),
  ).length;
  const commandCount = rows.length - agentCount;
  if (commandCount === 0) {
    return pluralLabel(language, agentCount, {
      en: [
        "Running {count} background agent",
        "Running {count} background agents",
      ],
      ru: [
        "Работает {count} фоновый агент",
        "Работают {count} фоновых агента",
        "Работает {count} фоновых агентов",
      ],
    });
  }
  if (agentCount === 0) {
    return pluralLabel(language, commandCount, {
      en: [
        "Running {count} background command",
        "Running {count} background commands",
      ],
      ru: [
        "Работает {count} фоновая команда",
        "Работают {count} фоновые команды",
        "Работает {count} фоновых команд",
      ],
    });
  }
  return pluralLabel(language, rows.length, {
    en: [
      "Running {count} background activities",
      "Running {count} background activities",
    ],
    ru: [
      "Работает {count} фоновый процесс",
      "Работают {count} фоновых процесса",
      "Работает {count} фоновых процессов",
    ],
  });
}

function BackgroundActivitySummary({
  row,
  showDuration,
}: {
  row: TimelineWorkflowWorkRow;
  showDuration: boolean;
}) {
  const t = useTranslate();
  const display = backgroundActivityDisplay(row);
  const model = backgroundActivityModel(row);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1 text-left">
      <span
        className={cn(
          "shrink-0 whitespace-nowrap",
          activityMetaClass("active"),
        )}
      >
        {t(display.runningPrefix)}
      </span>
      <span
        className={cn("min-w-0 truncate", activityTextClass("active"))}
        title={row.description}
      >
        {row.description}
      </span>
      {model ? (
        <span
          className={cn(
            "shrink-0 whitespace-nowrap font-mono text-2xs",
            activityMetaClass("active"),
          )}
          title={`${t("Model")}: ${model}`}
        >
          {model}
        </span>
      ) : null}
      {showDuration ? (
        <span
          className={cn("shrink-0 tabular-nums", activityMetaClass("active"))}
        >
          <LiveDurationText startedAt={row.startedAt} />
        </span>
      ) : null}
    </span>
  );
}

interface ThreadBackgroundCommandsCardProps {
  commands: TimelineWorkflowWorkRow[];
  isExpanded: boolean;
  onToggle: () => void;
}

function readIsCompactCard(width: number): boolean | null {
  return width > 0 ? isCompactPromptShellWidth(width) : null;
}

export function ThreadBackgroundCommandsCard({
  commands,
  isExpanded,
  onToggle,
}: ThreadBackgroundCommandsCardProps) {
  const language = useLanguage();
  const t = useTranslate();
  const isCompactViewport = useIsCompactViewport();
  const cardRef = useRef<HTMLElement>(null);
  const [isCompactCard, setIsCompactCard] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (card === null || typeof ResizeObserver === "undefined") return;
    setIsCompactCard(readIsCompactCard(card.getBoundingClientRect().width));
    return observeSharedResize(card, {
      read: (entry) =>
        readIsCompactCard(
          entry?.borderBoxSize?.[0]?.inlineSize ??
            card.getBoundingClientRect().width,
        ),
      write: setIsCompactCard,
    });
  }, []);
  const { triggerRef, collapseRef, onTriggerClick, onCollapseClick } =
    useDisclosureFocusHandoff(isExpanded, onToggle);
  const primary = commands[0];
  if (!primary) {
    return null;
  }
  const others = commands.slice(1);
  const hasMore = others.length > 0;
  const useCompactSummary = isCompactCard ?? isCompactViewport;
  const canExpand = hasMore || useCompactSummary;
  const expandedRows = useCompactSummary ? commands : others;
  const compactLabel = compactBackgroundActivityLabel(commands, language);
  const primaryDisplay = backgroundActivityDisplay(primary);
  const groupLabel = backgroundActivityGroupLabel(commands);

  return (
    <PromptStackCard
      rootRef={cardRef}
      ariaLabel={t(groupLabel)}
      className="overflow-hidden"
      style={{ minHeight: PROMPT_STACK_CARD_ROW_HEIGHT }}
    >
      <div className="flex items-center">
        {canExpand ? (
          <button
            type="button"
            id={TOGGLE_ID}
            aria-expanded={isExpanded}
            aria-controls={BODY_ID}
            aria-label={
              useCompactSummary
                ? compactLabel
                : backgroundActivityAriaLabel(primary, t, groupLabel)
            }
            ref={triggerRef}
            onClick={onTriggerClick}
            className={activityRowClass(
              "active",
              cn(
                PROMPT_STACK_CARD_HEADER_BUTTON_CLASS,
                PROMPT_STACK_DISCLOSURE_TRIGGER_CLASS,
              ),
            )}
          >
            <Icon
              name={primaryDisplay.icon}
              className={activityIconClass("active", "size-3.5 shrink-0")}
              aria-hidden="true"
            />
            {useCompactSummary ? (
              <>
                <span className="min-w-0 flex-1 truncate text-left font-medium">
                  {compactLabel}
                </span>
                <PromptStackHoverChevron isExpanded={isExpanded} />
              </>
            ) : (
              <>
                <BackgroundActivitySummary row={primary} showDuration={false} />
                <PromptStackCountSlot count={commands.length} />
              </>
            )}
          </button>
        ) : (
          <div
            className={activityRowClass(
              "active",
              "flex min-h-8 w-full min-w-0 cursor-default items-center gap-1.5 rounded-none px-3 py-1.5 text-xs text-foreground",
            )}
            aria-label={backgroundActivityAriaLabel(primary, t)}
          >
            <Icon
              name={primaryDisplay.icon}
              className={activityIconClass("active", "size-3.5 shrink-0")}
              aria-hidden="true"
            />
            <BackgroundActivitySummary row={primary} showDuration />
          </div>
        )}
      </div>
      {canExpand ? (
        <AnimatedDisclosureBody
          id={BODY_ID}
          labelledBy={TOGGLE_ID}
          isExpanded={isExpanded}
          collapsedBorder="none"
          collapseLabel={t(`Collapse ${groupLabel.toLowerCase()}`)}
          collapseRef={collapseRef}
          onCollapse={onCollapseClick}
        >
          <div className="flex flex-col gap-0.5 py-1">
            {expandedRows.map((row) => {
              const display = backgroundActivityDisplay(row);
              const model = backgroundActivityModel(row);
              return (
                <div
                  key={row.id}
                  className={cn(
                    "flex min-w-0 gap-1.5 px-3 py-0.5 text-xs",
                    useCompactSummary ? "items-start" : "items-center",
                  )}
                >
                  <span className="flex h-[1lh] shrink-0 items-center">
                    <Icon
                      name={display.icon}
                      className="size-3.5 text-muted-foreground/60"
                      aria-hidden="true"
                    />
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 text-muted-foreground",
                      useCompactSummary ? "line-clamp-2 break-all" : "truncate",
                    )}
                    title={row.description}
                  >
                    {row.description}
                  </span>
                  {model ? (
                    <span
                      className="shrink-0 whitespace-nowrap font-mono text-2xs text-subtle-foreground"
                      title={`${t("Model")}: ${model}`}
                    >
                      {model}
                    </span>
                  ) : null}
                  <span className="shrink-0 whitespace-nowrap tabular-nums text-subtle-foreground">
                    {isExpanded ? (
                      <LiveDurationText startedAt={row.startedAt} />
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
        </AnimatedDisclosureBody>
      ) : null}
    </PromptStackCard>
  );
}
