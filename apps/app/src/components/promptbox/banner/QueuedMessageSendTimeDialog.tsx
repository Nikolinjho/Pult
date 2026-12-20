import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import type { ThreadQueuedMessage } from "@pult/domain";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { ScheduleTimeFields } from "@pult/shared-ui/schedule-time-fields";
import {
  CUSTOM_SCHEDULE_OPTION_ID,
  DEFAULT_SCHEDULE_PRESET_ID,
  customScheduleAt,
  defaultCustomSchedule,
  resolveScheduleOption,
  type CustomScheduleFields,
  type ScheduleOptionId,
} from "@pult/shared-ui/lib/schedule-time";
import { useLanguage, useTranslate } from "@/lib/i18n";
import {
  QueuedMessageGroupScale,
  type TimeScaleHandle,
} from "./QueuedMessageGroupScale";
import { groupSchedule, queuedMessageGroup } from "./queued-message-schedule";
import { appToast } from "@/components/ui/app-toast";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import type { QueuedMessageSendTimeRequest } from "@/components/promptbox/banner/LazyQueuedMessagesList";

interface QueuedMessageSendTimeDialogProps {
  queuedMessage: ThreadQueuedMessage | null;
  queuedMessages: readonly ThreadQueuedMessage[];
  onOpenChange: (open: boolean) => void;
  onChangeSendTime: (request: QueuedMessageSendTimeRequest) => Promise<void>;
}

export function QueuedMessageSendTimeDialog({
  queuedMessage,
  queuedMessages,
  onOpenChange,
  onChangeSendTime,
}: QueuedMessageSendTimeDialogProps) {
  const [busy, setBusy] = useState(false);
  const scaleRef = useRef<TimeScaleHandle>(null);
  return (
    <Dialog
      open={queuedMessage !== null}
      onOpenChange={(open) => {
        if (open || !busy) onOpenChange(open);
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        onEscapeKeyDown={(event) => {
          if (scaleRef.current?.cancel()) event.preventDefault();
        }}
      >
        {queuedMessage ? (
          <QueuedMessageSendTimeForm
            key={queuedMessage.id}
            busy={busy}
            queuedMessage={queuedMessage}
            group={queuedMessageGroup(queuedMessages, queuedMessage.id)}
            scaleRef={scaleRef}
            onBusyChange={setBusy}
            onDone={() => onOpenChange(false)}
            onChangeSendTime={onChangeSendTime}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function initialSelection(
  sendAt: number | null,
  now: number,
): {
  optionId: ScheduleOptionId;
  custom: CustomScheduleFields;
  anchor?: number;
} {
  return sendAt !== null && sendAt > now
    ? { optionId: CUSTOM_SCHEDULE_OPTION_ID, custom: customScheduleAt(sendAt) }
    : {
        optionId: DEFAULT_SCHEDULE_PRESET_ID,
        custom: defaultCustomSchedule(now),
      };
}

function QueuedMessageSendTimeForm({
  busy,
  queuedMessage,
  group,
  scaleRef,
  onBusyChange,
  onDone,
  onChangeSendTime,
}: {
  busy: boolean;
  queuedMessage: ThreadQueuedMessage;
  group: readonly ThreadQueuedMessage[];
  scaleRef: Ref<TimeScaleHandle>;
  onBusyChange: (busy: boolean) => void;
  onDone: () => void;
  onChangeSendTime: (request: QueuedMessageSendTimeRequest) => Promise<void>;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const saveButton = useRef<HTMLButtonElement>(null);
  const [{ sendAt: originalSendAt, updatedAt: expectedUpdatedAt }] =
    useState(queuedMessage);
  const [now, setNow] = useState(() => Date.now());
  const [selection, setSelection] = useState(() =>
    initialSelection(queuedMessage.sendAt, now),
  );
  const [error, setError] = useState<string | null>(null);
  const preview = resolveScheduleOption(
    selection.optionId,
    selection.custom,
    now,
  );

  const grouped = group.length > 1;
  const unchanged =
    grouped &&
    originalSendAt !== null &&
    selection.optionId === CUSTOM_SCHEDULE_OPTION_ID &&
    preview.ok &&
    preview.at === Math.floor(originalSendAt / 60_000) * 60_000;
  const schedule =
    grouped && preview.ok
      ? groupSchedule(
          group,
          queuedMessage.id,
          unchanged ? originalSendAt : preview.at,
          selection.anchor ?? preview.at,
          now,
        )
      : null;

  const confirmationAt =
    schedule?.togetherAt ?? (preview.ok ? preview.at : null);
  const confirmation =
    confirmationAt !== null && (grouped || language === "ru")
      ? {
          at: confirmationAt,
          label: t(
            grouped ? "Together no earlier than {time}" : "Sends {time}",
          ).replace(
            "{time}",
            new Date(confirmationAt).toLocaleString(language, {
              dateStyle: "medium",
              timeStyle: confirmationAt % 60_000 === 0 ? "short" : "medium",
              hourCycle: "h23",
            }),
          ),
        }
      : undefined;

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  async function save(sendAt: number | null) {
    if (busy) return;
    const successMessage =
      sendAt === null ? t("Send time removed") : t("Send time saved");
    onBusyChange(true);
    setError(null);
    try {
      await onChangeSendTime({
        expectedUpdatedAt,
        queuedMessageId: queuedMessage.id,
        sendAt,
      });
      onDone();
      appToast.success(successMessage);
    } catch (saveError: unknown) {
      setError(
        t(
          getMutationErrorMessage({
            error: saveError,
            fallbackMessage: "Failed to change when the queued message sends",
            lifecycleOperation: "update_queued_message",
          }),
        ),
      );
    }
    onBusyChange(false);
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (unchanged) return;
    const resolved = resolveScheduleOption(
      selection.optionId,
      selection.custom,
      Date.now(),
    );
    if (!resolved.ok) {
      setError(t(resolved.message));
      return;
    }
    void save(resolved.at);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("Change send time")}</DialogTitle>
        <DialogDescription>
          {grouped
            ? t(
                "Drag the time or use the arrow keys to move it in 5-minute steps. A busy thread can delay sending.",
              )
            : t("Choose when this message should send.")}
        </DialogDescription>
      </DialogHeader>
      <form className="flex flex-col gap-4 text-sm" onSubmit={handleSubmit}>
        <ScheduleTimeFields
          translate={t}
          confirmation={confirmation}
          custom={selection.custom}
          disabled={busy}
          error={error}
          now={now}
          onCustomChange={(custom) => {
            setSelection({ optionId: selection.optionId, custom });
            setError(null);
          }}
          onOptionChange={(optionId) => {
            setSelection({ optionId, custom: selection.custom });
            setError(null);
          }}
          optionId={selection.optionId}
        />
        {schedule && preview.ok && (
          <QueuedMessageGroupScale
            ref={scaleRef}
            schedule={schedule}
            disabled={busy}
            onAdjust={(at) => {
              setSelection({
                optionId: CUSTOM_SCHEDULE_OPTION_ID,
                custom: customScheduleAt(at),
                anchor: selection.anchor ?? preview.at,
              });
              setError(null);
            }}
            onRestore={() => setSelection(selection)}
            onAccept={() => saveButton.current?.focus()}
          />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            className="sm:mr-auto"
            disabled={busy}
            onClick={() => void save(null)}
            type="button"
            variant="ghost"
          >
            {t("Remove send time")}
          </Button>
          <Button
            disabled={busy}
            onClick={onDone}
            type="button"
            variant="outline"
          >
            {t("Cancel")}
          </Button>
          <Button
            ref={saveButton}
            disabled={busy || !preview.ok || unchanged}
            type="submit"
          >
            {t(busy ? "Saving…" : "Save")}
          </Button>
        </div>
      </form>
    </>
  );
}
