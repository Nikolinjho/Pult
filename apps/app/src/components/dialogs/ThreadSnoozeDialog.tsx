import { useEffect, useId, useState, type FormEvent } from "react";
import { useAtom } from "jotai";
import { Button } from "@pult/shared-ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@pult/shared-ui/dialog";
import { Input } from "@pult/shared-ui/input";
import { Label } from "@pult/shared-ui/label";
import {
  MAX_SCHEDULE_AHEAD_MS,
  formatDateInputValue,
  formatScheduleTime,
  formatScheduleTimeZone,
  defaultCustomSchedule,
  parseCustomScheduleTime,
  type CustomScheduleFields,
} from "@pult/shared-ui/lib/schedule-time";
import {
  snoozePickerRequestAtom,
  type SnoozePickerRequest,
} from "@/lib/thread-snooze/snooze-picker-request";

export function ThreadSnoozeDialog() {
  const [request, setRequest] = useAtom(snoozePickerRequestAtom);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open && !busy) setRequest(null);
      }}
    >
      <DialogContent>
        {request ? (
          <ThreadSnoozeForm
            request={request}
            busy={busy}
            onBusyChange={setBusy}
            onDone={() => setRequest(null)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ThreadSnoozeForm({
  request,
  busy,
  onBusyChange,
  onDone,
}: {
  request: SnoozePickerRequest;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onDone: () => void;
}) {
  const dateId = useId();
  const timeId = useId();
  const [now, setNow] = useState(() => Date.now());
  const [fields, setFields] = useState<CustomScheduleFields>(() =>
    defaultCustomSchedule(now),
  );
  const [error, setError] = useState<string | null>(null);
  const preview = parseCustomScheduleTime(fields, now);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const resolved = parseCustomScheduleTime(fields, Date.now());
    if (!resolved.ok) {
      setError(resolved.message);
      return;
    }
    onBusyChange(true);
    setError(null);
    const snoozed = await request.snooze(resolved.at).then(
      () => true,
      () => false,
    );
    onBusyChange(false);
    if (snoozed) onDone();
    else setError("Failed to snooze. Try again.");
  };

  const visibleError = error ?? (preview.ok ? null : preview.message);
  const changeFields = (next: CustomScheduleFields) => {
    setFields(next);
    setError(null);
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {request.threadCount === 1
            ? "Snooze thread"
            : `Snooze ${request.threadCount} threads`}
        </DialogTitle>
        <DialogDescription>
          Hide it from the sidebar until this time. It comes back as unread.
        </DialogDescription>
      </DialogHeader>
      <form
        className="flex flex-col gap-4 text-sm"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor={dateId}>Date</Label>
            <Input
              disabled={busy}
              id={dateId}
              max={formatDateInputValue(now + MAX_SCHEDULE_AHEAD_MS)}
              min={formatDateInputValue(now)}
              onChange={(event) =>
                changeFields({ ...fields, date: event.target.value })
              }
              type="date"
              value={fields.date}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={timeId}>Time</Label>
            <Input
              disabled={busy}
              id={timeId}
              onChange={(event) =>
                changeFields({ ...fields, time: event.target.value })
              }
              type="time"
              value={fields.time}
            />
          </div>
        </div>
        {preview.ok ? (
          <div aria-live="polite" className="rounded-md bg-muted/50 px-3 py-2">
            <p className="font-medium">
              Returns {formatScheduleTime(preview.at, now)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {formatScheduleTimeZone(preview.at)}
            </p>
          </div>
        ) : null}
        {visibleError === null ? null : (
          <p className="text-destructive-text" role="alert">
            {visibleError}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            disabled={busy}
            onClick={onDone}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button disabled={busy || !preview.ok} type="submit">
            {busy ? "Snoozing…" : "Snooze"}
          </Button>
        </div>
      </form>
    </>
  );
}
