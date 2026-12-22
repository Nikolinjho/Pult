import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScheduleTimeFields } from "@/components/ui/schedule-time-fields";
import {
  definePluginApp,
  experimental_useUiPreference,
  useComposer,
  type ComposerSendMenuItem,
  type PluginComposerApi,
} from "@pult/plugin-sdk/app";
import {
  DEFAULT_SCHEDULE_PRESET_ID,
  defaultCustomSchedule,
  formatScheduleTime,
  isScheduleOptionId,
  resolveScheduleOption,
  type CustomScheduleFields,
  type ScheduleOptionId,
} from "@/lib/schedule-time";

const russian: Readonly<Record<string, string>> = {
  When: "Когда",
  "When to send": "Когда отправить",
  "In 5 minutes": "Через 5 минут",
  "In 10 minutes": "Через 10 минут",
  "In 30 minutes": "Через 30 минут",
  "In 1 hour": "Через час",
  "In 2 hours": "Через 2 часа",
  "This evening": "Сегодня вечером",
  "Tomorrow morning": "Завтра утром",
  "Custom date and time": "Указать дату и время",
  Date: "Дата",
  Time: "Время",
  "Local time": "Местное время",
  "Choose a date.": "Выбери дату.",
  "Choose a time.": "Выбери время.",
  "Choose a real date and time.": "Проверь дату и время.",
  "Choose a future time.": "Выбери время в будущем.",
  "Pick a time within the next year.": "Выбери время в пределах года.",
  "That option has passed. Choose another time.":
    "Это время уже прошло. Выбери другое.",
};

function russianConfirmation(at: number) {
  const time = new Date(at).toLocaleString("ru", {
    dateStyle: "medium",
    timeStyle: "short",
    hourCycle: "h23",
  });
  return { at, label: `Отправка ${time}` };
}

const listeners = new Set<() => void>();
let openScopeKey: string | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function openSendLater(composer: PluginComposerApi): boolean {
  if (composer.isEmpty) return false;
  openScopeKey = composer.key;
  notify();
  return true;
}

function closeSendLater(): void {
  openScopeKey = null;
  notify();
}

export function resetSendLaterState(): void {
  openScopeKey = null;
  notify();
}

function useSendLaterOpen(scopeKey: string): boolean {
  const snapshot = useCallback(() => openScopeKey === scopeKey, [scopeKey]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const SCHEDULE_SELECTION_STORAGE_KEY = "pult:scheduled-send:selection:v1";

function readScheduleSelection(now: number): {
  optionId: ScheduleOptionId;
  custom: CustomScheduleFields;
} {
  const fallback = {
    optionId: DEFAULT_SCHEDULE_PRESET_ID,
    custom: defaultCustomSchedule(now),
  };
  try {
    const stored = localStorage.getItem(SCHEDULE_SELECTION_STORAGE_KEY);
    if (stored === null) return fallback;
    const value: unknown = JSON.parse(stored);
    if (
      typeof value !== "object" ||
      value === null ||
      !("optionId" in value) ||
      typeof value.optionId !== "string" ||
      !isScheduleOptionId(value.optionId) ||
      !("date" in value) ||
      typeof value.date !== "string" ||
      !("time" in value) ||
      typeof value.time !== "string"
    )
      return fallback;
    const custom = { date: value.date, time: value.time };
    return resolveScheduleOption(value.optionId, custom, now).ok
      ? { optionId: value.optionId, custom }
      : fallback;
  } catch {
    return fallback;
  }
}

function rememberScheduleSelection(
  optionId: ScheduleOptionId,
  custom: CustomScheduleFields,
): void {
  try {
    localStorage.setItem(
      SCHEDULE_SELECTION_STORAGE_KEY,
      JSON.stringify({ optionId, ...custom }),
    );
  } catch {}
}

function SendLaterPicker() {
  const composer = useComposer();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const t = (text: string) =>
    ru && Object.hasOwn(russian, text) ? russian[text] : text;
  const isEmpty = composer.isEmpty;
  const isOpen = useSendLaterOpen(composer.key);
  const [selectedOption, setSelectedOption] = useState<ScheduleOptionId>(
    DEFAULT_SCHEDULE_PRESET_ID,
  );
  const [custom, setCustom] = useState<CustomScheduleFields>(() =>
    defaultCustomSchedule(Date.now()),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isOpen) return;
    const openedAt = Date.now();
    setNow(openedAt);
    const selection = readScheduleSelection(openedAt);
    setSelectedOption(selection.optionId);
    setCustom(selection.custom);
    setError(null);
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && isEmpty) closeSendLater();
  }, [isEmpty, isOpen]);

  async function submitSelection(): Promise<void> {
    if (busy) return;
    const confirmedAt = Date.now();
    const resolved = resolveScheduleOption(selectedOption, custom, confirmedAt);
    setNow(confirmedAt);
    setError(null);
    if (!resolved.ok) return;
    const { at } = resolved;
    setBusy(true);
    try {
      await composer.submit({
        experimental_mode: "queue-if-active",
        sendAt: at,
      });
      closeSendLater();
      toast.success(
        ru
          ? russianConfirmation(at).label
          : `Sending ${formatScheduleTime(at, Date.now())}`,
      );
    } catch (scheduleError: unknown) {
      const reason = errorMessage(scheduleError);
      setError(
        ru
          ? `Не удалось запланировать отправку. Попробуй ещё раз. ${reason}`
          : `Couldn’t schedule the message. Try again. ${reason}`,
      );
    } finally {
      setBusy(false);
    }
  }

  const preview = resolveScheduleOption(selectedOption, custom, now);

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next && !busy) closeSendLater();
      }}
      open={isOpen}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle>{ru ? "Отправить позже" : "Send later"}</DialogTitle>
          <DialogDescription>
            {composer.scope.kind === "new-thread"
              ? ru
                ? "Выбери время запуска треда. Он запустится с моделью и environment, которые ты выбрал для сообщения."
                : "Choose when this thread should start. It will use the model and environment selected in the composer."
              : ru
                ? "Выбери время отправки сообщения."
                : "Choose when this message should send."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-4 text-sm [&_[role=alert]]:wrap-anywhere [&_[role=alert]]:text-destructive-text"
          onSubmit={(event) => {
            event.preventDefault();
            void submitSelection();
          }}
        >
          <ScheduleTimeFields
            translate={t}
            confirmation={
              ru && preview.ok ? russianConfirmation(preview.at) : undefined
            }
            custom={custom}
            disabled={busy}
            error={error}
            now={now}
            onCustomChange={(next) => {
              setCustom(next);
              rememberScheduleSelection(selectedOption, next);
              setError(null);
            }}
            onOptionChange={(next) => {
              setSelectedOption(next);
              rememberScheduleSelection(next, custom);
              setError(null);
            }}
            optionId={selectedOption}
          />

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              disabled={busy}
              onClick={() => closeSendLater()}
              type="button"
              variant="outline"
            >
              {ru ? "Отмена" : "Cancel"}
            </Button>
            <Button disabled={busy || !preview.ok} type="submit">
              {busy
                ? ru
                  ? "Планируем…"
                  : "Scheduling…"
                : ru
                  ? "Запланировать"
                  : "Schedule send"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const sendLater: ComposerSendMenuItem = {
  id: "send-later",
  label: "Send later…",
  icon: "Calendar",
  description: "Schedule the current draft to send at a time you pick.",
  disabled: (composer) => composer.isSubmittingBlocked,
  run: ({ composer }) => {
    if (!openSendLater(composer)) {
      const ru =
        typeof document !== "undefined" &&
        document.documentElement.lang === "ru";
      toast.error(ru ? "Нечего отправлять" : "Nothing to schedule", {
        description: ru
          ? "Сначала введи сообщение, затем выбери «Отправить позже»."
          : "Type a message first, then choose Send later.",
      });
    }
  },
};

export default definePluginApp((app) => {
  app.composer.customize({
    id: "send-later",
    scopes: ["thread", "new-thread"],
    sendMenu: [sendLater],
    banners: [{ id: "send-later", chrome: "bare", component: SendLaterPicker }],
  });
});
