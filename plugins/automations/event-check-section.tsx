import type { ReactNode } from "react";
import type {
  AutomationEventCheck,
  AutomationEventTrigger,
} from "./src/rpc-types";
import {
  ResourceActionButton,
  ResourceDefinitionSection,
} from "@/components/ui/resource-list";
import { cn } from "@/lib/utils";

type Language = "en" | "ru";

export const eventCheckLabels = {
  en: {
    title: "Event check",
    edit: "Edit with chat",
    checkNow: "Check now",
    checkStarted: "Check started",
    pending: "Not checked yet. The first check only remembers current events.",
    checked: (time: string) => `Checked ${time}`,
    failed: (time: string) => `The check on ${time} failed`,
    idle: "no events waiting",
    waiting: (count: number) => `events waiting: ${count}`,
    limit: (count: number) => `runs per day: up to ${count}`,
    limitReached: (count: number) => `daily limit reached: ${count} runs`,
  },
  ru: {
    title: "Проверка событий",
    edit: "Изменить через чат",
    checkNow: "Проверить сейчас",
    checkStarted: "Проверка началась",
    pending: "Проверок ещё не было. Первая только запомнит текущие события.",
    checked: (time: string) => `Проверено ${time}`,
    failed: (time: string) => `Проверка ${time} не удалась`,
    idle: "событий в очереди нет",
    waiting: (count: number) => `ждут события: ${count}`,
    limit: (count: number) => `запусков в сутки: до ${count}`,
    limitReached: (count: number) => `дневной лимит исчерпан: ${count}`,
  },
};

function checkTimeFormatter(language: Language) {
  return new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

const checkTimeFormatters = {
  en: checkTimeFormatter("en"),
  ru: checkTimeFormatter("ru"),
};

function eventCheckStatus(
  check: AutomationEventCheck,
  maxRunsPerDay: number,
  language: Language,
): { text: string; tone: "default" | "warning" | "error" } {
  const t = eventCheckLabels[language];
  if (check.checkedAt === null) return { text: t.pending, tone: "default" };
  const time = checkTimeFormatters[language].format(check.checkedAt);
  const queue = check.waitingCount > 0 ? t.waiting(check.waitingCount) : t.idle;
  const limit = check.limitReached
    ? t.limitReached(maxRunsPerDay)
    : t.limit(maxRunsPerDay);
  if (check.error !== null) {
    return { text: t.failed(time), tone: "error" };
  }
  return {
    text: [t.checked(time), queue, limit].join(" · "),
    tone: check.limitReached ? "warning" : "default",
  };
}

export function EventCheckSection({
  trigger,
  eventCheck,
  language,
  onEdit,
  children,
}: {
  trigger: Pick<AutomationEventTrigger, "maxRunsPerDay">;
  eventCheck: AutomationEventCheck | null;
  language: Language;
  onEdit: () => void;
  children: ReactNode;
}) {
  const t = eventCheckLabels[language];
  const status =
    eventCheck === null
      ? null
      : eventCheckStatus(eventCheck, trigger.maxRunsPerDay, language);
  return (
    <ResourceDefinitionSection
      label={t.title}
      actions={
        <ResourceActionButton
          label={t.edit}
          tooltipLabel={t.edit}
          icon="Edit"
          onClick={onEdit}
        />
      }
    >
      <div className="min-w-0 space-y-2">
        {children}
        {status === null ? null : (
          <p
            role="status"
            data-automation-event-check={status.tone}
            className={cn(
              "text-xs tabular-nums [overflow-wrap:anywhere]",
              status.tone === "error"
                ? "text-destructive-text"
                : status.tone === "warning"
                  ? "text-warning-text"
                  : "text-muted-foreground",
            )}
          >
            {status.text}
          </p>
        )}
      </div>
    </ResourceDefinitionSection>
  );
}
