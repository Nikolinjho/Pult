import {
  RESTART_RESUME_RETRY_REASON,
  type InterfaceLanguage,
  type QueuedMessagePayload,
  type QueuedMessageWaitingOn,
  type ThreadStatus,
} from "@pult/domain";
import type { IconName } from "@pult/shared-ui/icon";
import { english, fillTemplate, translateRussian } from "@/lib/i18n";
import { formatScheduledTime } from "@/lib/relative-time";

const SUPERSEDED_WAIT_LINE = "Not sent · a newer message was sent after it";
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function formatQueuedMessageCountdown(
  remainingMs: number,
  language: InterfaceLanguage,
): string | null {
  if (remainingMs <= 0) return null;
  const [count, unit, russianUnit] =
    remainingMs < MINUTE_MS
      ? [Math.ceil(remainingMs / 1000), "s", "с"]
      : remainingMs < HOUR_MS
        ? [Math.floor(remainingMs / MINUTE_MS), "m", "мин"]
        : remainingMs < DAY_MS
          ? [Math.floor(remainingMs / HOUR_MS), "h", "ч"]
          : [Math.floor(remainingMs / DAY_MS), "d", "дн."];
  return language === "ru"
    ? `через ${count}\u00a0${russianUnit}`
    : `in ${count}${unit}`;
}

export function isQueuedMessageSendNowAllowed({
  waitingOn,
  failureReason,
}: {
  waitingOn: QueuedMessageWaitingOn | null;
  failureReason: string | null;
}): boolean {
  if (failureReason !== null) return true;
  if (waitingOn === null) return true;
  switch (waitingOn.kind) {
    case "provisioning":
    case "host-offline":
    case "interaction":
    case "turn-starting":
    case "app-update":
      return false;
    case "stopping":
      return false;
    case "time":
    case "plugin":
    case "thread-busy":
    case "superseded":
      return true;
  }
}

export function queuedMessageHasWaitLine(args: {
  failureReason: string | null;
  payload: QueuedMessagePayload;
  waitingOn: QueuedMessageWaitingOn | null;
}): boolean {
  if (args.failureReason !== null) return true;
  if (args.payload.kind === "retry") return true;
  if (args.waitingOn === null) return false;
  return args.waitingOn.kind !== "thread-busy";
}

export function queuedMessageWaitIcon(args: {
  failureReason: string | null;
  payload: QueuedMessagePayload;
  waitingOn: QueuedMessageWaitingOn | null;
}): IconName | null {
  if (args.failureReason !== null) return "AlertCircle";
  if (args.waitingOn?.kind === "superseded") return "AlertCircle";
  if (args.payload.kind === "retry") return "RotateCcw";
  if (args.waitingOn === null) return null;
  switch (args.waitingOn.kind) {
    case "thread-busy":
      return null;
    case "stopping":
    case "turn-starting":
      return "TimeSchedule";
    case "time":
      return "TimeSchedule";
    case "provisioning":
      return "Folder";
    case "host-offline":
      return "CloudOff";
    case "interaction":
      return "CircleQuestion";
    case "app-update":
      return "Download";
    case "plugin":
      return null;
  }
}

export interface DescribeQueuedMessageWaitArgs {
  failureReason: string | null;
  language: InterfaceLanguage;
  now: number;
  payload: QueuedMessagePayload;
  pluginDisplayName: string | null;
  sendAt: number | null;
  threadStatus: ThreadStatus;
  waitingOn: QueuedMessageWaitingOn | null;
}

export function queuedMessageFallbackTitle(args: {
  createdAt: number;
  language: InterfaceLanguage;
  now: number;
  payload: QueuedMessagePayload;
}): string {
  const t = args.language === "ru" ? translateRussian : english;
  if (args.payload.kind !== "retry") return t("Queued message");
  if (args.payload.reason === RESTART_RESUME_RETRY_REASON) {
    return t(`Resume after ${RESTART_RESUME_RETRY_REASON}`);
  }
  return fillTemplate(t("Retry failed turn from {time}"), {
    time: formatScheduledTime({
      language: args.language,
      now: args.now,
      timestamp: args.createdAt,
    }),
  });
}

export function describeQueuedMessageWait(
  args: DescribeQueuedMessageWaitArgs,
): string | null {
  if (args.failureReason !== null) return args.failureReason;
  const t = args.language === "ru" ? translateRussian : english;
  if (args.waitingOn?.kind === "superseded") return t(SUPERSEDED_WAIT_LINE);
  const scheduledTime = (timestamp: number) =>
    formatScheduledTime({
      language: args.language,
      now: args.now,
      timestamp,
    });

  if (args.payload.kind === "retry") {
    const resume = args.payload.reason === RESTART_RESUME_RETRY_REASON;
    const parts: string[] = resume ? [] : [args.payload.reason];
    if (args.waitingOn?.kind === "plugin") {
      parts.push(
        fillTemplate(t("held by {plugin} · {reason}"), {
          plugin: args.pluginDisplayName ?? args.waitingOn.pluginId,
          reason: args.waitingOn.reason,
        }),
      );
    }
    if (args.sendAt !== null) {
      parts.push(
        fillTemplate(t(resume ? "resuming at {time}" : "retrying at {time}"), {
          time: scheduledTime(args.sendAt),
        }),
      );
    }
    parts.push(
      fillTemplate(t("attempt {count}"), { count: args.payload.attempt }),
    );
    return parts.join(" · ");
  }

  if (!queuedMessageHasWaitLine(args)) return null;
  if (args.waitingOn === null) return null;
  switch (args.waitingOn.kind) {
    case "thread-busy":
      return null;
    case "turn-starting":
      return t(
        args.threadStatus === "error"
          ? "Turn didn't start · sends on the next turn"
          : "Waiting for turn to start",
      );
    case "stopping":
      return t("Sending when the thread stops");
    case "time":
      return args.sendAt === null
        ? t("Scheduled")
        : fillTemplate(t("Scheduled for {time}"), {
            time: scheduledTime(args.sendAt),
          });
    case "provisioning":
      return t("Waiting for workspace");
    case "host-offline":
      return fillTemplate(t("Waiting for {host} to be ready"), {
        host: args.waitingOn.hostName,
      });
    case "interaction":
      return t("Waiting for your reply");
    case "app-update":
      return t("Sending after Pult restarts to update");
    case "plugin":
      return fillTemplate(t("Held by {plugin} · {reason}"), {
        plugin: args.pluginDisplayName ?? args.waitingOn.pluginId,
        reason: args.waitingOn.reason,
      });
  }
}

export function queuedMessageCountdownInstant(args: {
  payload: QueuedMessagePayload;
  sendAt: number | null;
  waitingOn: QueuedMessageWaitingOn | null;
}): number | null {
  if (args.payload.kind === "retry") return null;
  if (args.waitingOn === null || args.waitingOn.kind !== "time") return null;
  return args.sendAt;
}
