import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { useTranslate } from "@/lib/i18n";

interface PendingInteractionRunControlsProps {
  interactionCount: number;
  isStopping: boolean;
  onStop: () => void;
}

export function PendingInteractionRunControls({
  interactionCount,
  isStopping,
  onStop,
}: PendingInteractionRunControlsProps) {
  const t = useTranslate();
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 pl-3">
      <span className="min-w-0 truncate text-xs text-muted-foreground">
        {interactionCount > 1
          ? t("Requests waiting: {count}").replace(
              "{count}",
              String(interactionCount),
            )
          : null}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0"
        disabled={isStopping}
        onClick={onStop}
      >
        <Icon name="Square" className="size-3" aria-hidden />
        {t(isStopping ? "Stopping…" : "Stop run")}
      </Button>
    </div>
  );
}
