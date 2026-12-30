import { toString as cronstrueToString } from "cronstrue";
import "cronstrue/locales/ru.js";
import type { AutomationTrigger } from "../src/rpc-types";

type AutomationSchedule =
  | Exclude<AutomationTrigger, { triggerType: "event" }>
  | Pick<
      Extract<AutomationTrigger, { triggerType: "event" }>,
      "triggerType" | "cron" | "timezone"
    >;

export const PERSONAL_PROJECT_ID = "proj_personal";

type Language = "en" | "ru";

export const scheduleLabels = {
  en: {
    schedule: "Schedule",
    nextRun: "Next run",
    nextCheck: "Next check",
    next: "Next",
    once: "One time",
    custom: "Custom schedule",
    running: "Running",
    failed: "Failed",
    skipped: "Skipped",
    completed: "Completed",
    expired: "Expired — edit to reschedule",
    paused: "Paused",
    unscheduled: "Not scheduled",
    missed: "Missed its run time. Edit to reschedule.",
    alreadyRan: "Already ran. Edit to reschedule.",
    missingPrompt: "Add a prompt before changing this automation.",
    pause: "Pause automation",
    resume: "Resume automation",
    enable: "Enable",
    disable: "Disable",
  },
  ru: {
    schedule: "Расписание",
    nextRun: "Следующий запуск",
    nextCheck: "Следующая проверка",
    next: "Далее",
    once: "Однократно",
    custom: "Своё расписание",
    running: "Выполняется",
    failed: "Ошибка",
    skipped: "Пропущено",
    completed: "Завершено",
    expired: "Время прошло. Измени расписание.",
    paused: "Приостановлено",
    unscheduled: "Запуск не запланирован",
    missed: "Время запуска прошло. Измени расписание.",
    alreadyRan: "Автоматизация уже запускалась. Измени расписание.",
    missingPrompt: "Добавь prompt, чтобы изменить автоматизацию.",
    pause: "Приостановить автоматизацию",
    resume: "Возобновить автоматизацию",
    enable: "Включить",
    disable: "Выключить",
  },
};

function runFormatter(language: Language) {
  return new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

const runFormatters = { en: runFormatter("en"), ru: runFormatter("ru") };

interface FormatScheduleStatusLabelArgs {
  enabled: boolean;
  nextRunAt: number | null;
  trigger?: AutomationSchedule;
  runCount?: number;
  lastRunStatus?: "running" | "succeeded" | "failed" | "skipped" | null;
  now?: number;
}

interface ScheduleMetadata {
  isNextRun: boolean;
  text: string;
}

export type AutomationStatusFilter = "active" | "paused";

interface OneShotLifecycleArgs {
  enabled: boolean;
  trigger: AutomationSchedule;
  runCount: number;
  lastRunStatus: "running" | "succeeded" | "failed" | "skipped" | null;
  now?: number;
}

type OneShotLifecycle =
  | "scheduled"
  | "paused"
  | "expired"
  | "running"
  | "completed"
  | "failed"
  | "skipped";

const DAY_ABBREVIATION: Record<string, string> = {
  Sunday: "Sun",
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
};

function formatCronCadence(cron: string, language: Language): string {
  let text: string;
  try {
    text = cronstrueToString(cron, { verbose: false, locale: language });
  } catch {
    return scheduleLabels[language].custom;
  }
  if (language === "ru") return text;
  return text
    .replace(/^At /, "")
    .replace(
      /\b0?(\d{1,2}):(\d{2})\s*(AM|PM)\b/g,
      (_all, hour, minute, meridiem) =>
        minute === "00" ? `${hour}${meridiem}` : `${hour}:${minute}${meridiem}`,
    )
    .replace(
      /\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\b/g,
      (day) => DAY_ABBREVIATION[day] ?? day,
    )
    .replace(
      /\bbetween (\d{1,2}(?::\d{2})?[AP]M) and (\d{1,2}(?::\d{2})?[AP]M)\b/g,
      "$1-$2",
    )
    .replace(/ through /g, "-")
    .replace(/,? only on /g, " ")
    .replace(/,? and /g, ", ")
    .replace(/\bminutes?\b/g, "min")
    .replace(/\bseconds?\b/g, "sec")
    .replace(/([AP]M),(?!\s+\d{1,2}(?::\d{2})?[AP]M\b)\s+/g, "$1 ")
    .trim();
}

export function formatAutomationTrigger(
  trigger: AutomationSchedule,
  language: Language = "en",
): string {
  if (trigger.triggerType === "once") {
    return scheduleLabels[language].once;
  }
  return formatCronCadence(trigger.cron, language);
}

export function formatSchedule(
  automation: Pick<OneShotLifecycleArgs, "enabled" | "trigger">,
  language: Language,
) {
  const { trigger } = automation;
  const cadence = formatAutomationTrigger(trigger, language);
  if (trigger.triggerType !== "once") return `${cadence} ${trigger.timezone}`;
  if (automation.enabled || !Number.isFinite(new Date(trigger.runAt).getTime()))
    return cadence;
  return `${cadence} · ${runFormatters[language].format(trigger.runAt)}`;
}

export function getOneShotLifecycle({
  enabled,
  trigger,
  runCount,
  lastRunStatus,
  now = Date.now(),
}: OneShotLifecycleArgs): OneShotLifecycle | null {
  if (trigger.triggerType !== "once") return null;
  if (enabled) return "scheduled";
  if (runCount > 0) {
    if (lastRunStatus === "running") return "running";
    if (lastRunStatus === "failed") return "failed";
    if (lastRunStatus === "skipped") return "skipped";
    return "completed";
  }
  return trigger.runAt <= now ? "expired" : "paused";
}

export function oneShotLifecycleAllowsToggle(
  lifecycle: OneShotLifecycle | null,
): boolean {
  return (
    lifecycle === null || lifecycle === "scheduled" || lifecycle === "paused"
  );
}

function scheduleStatus({
  enabled,
  nextRunAt,
  trigger,
  runCount = 0,
  lastRunStatus = null,
  now = Date.now(),
}: FormatScheduleStatusLabelArgs) {
  if (trigger !== undefined) {
    const lifecycle = getOneShotLifecycle({
      enabled,
      trigger,
      runCount,
      lastRunStatus,
      now,
    });
    if (lifecycle !== null && lifecycle !== "scheduled") return lifecycle;
  }
  if (!enabled) return "paused";
  if (nextRunAt === null || !Number.isFinite(new Date(nextRunAt).getTime())) {
    return "unscheduled";
  }
  return nextRunAt;
}

export function formatScheduleStatusLabel(
  args: FormatScheduleStatusLabelArgs,
  language: Language = "en",
): string {
  const status = scheduleStatus(args);
  const labels = scheduleLabels[language];
  return typeof status === "number"
    ? `${labels.next} ${runFormatters[language].format(status)}`
    : labels[status];
}

export function formatScheduleMetadata(
  args: FormatScheduleStatusLabelArgs,
  surface: "overview" | "detail",
  language: Language = "en",
): ScheduleMetadata | null {
  const status = scheduleStatus(args);
  if (status === "paused" || status === "completed") return null;
  if (surface === "overview" && (status === "failed" || status === "expired"))
    return null;
  return typeof status === "number"
    ? { isNextRun: true, text: runFormatters[language].format(status) }
    : { isNextRun: false, text: scheduleLabels[language][status] };
}

export function matchesAutomationStatusFilters(
  automation: FormatScheduleStatusLabelArgs,
  filters: readonly AutomationStatusFilter[],
): boolean {
  if (filters.length === 0) return true;
  if (automation.enabled) return filters.includes("active");
  if (automation.trigger?.triggerType !== "once") {
    return filters.includes("paused");
  }
  const lifecycle = getOneShotLifecycle({
    enabled: automation.enabled,
    trigger: automation.trigger,
    runCount: automation.runCount ?? 0,
    lastRunStatus: automation.lastRunStatus ?? null,
    now: automation.now,
  });
  if (lifecycle === "running") return filters.includes("active");
  if (lifecycle === "paused" || lifecycle === "completed") {
    return filters.includes("paused");
  }
  return false;
}
