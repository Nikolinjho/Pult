import type { MachineLifecycle } from "@pult/domain";
import { cn } from "@pult/shared-ui/lib/utils";
import { useTranslate } from "@/lib/i18n";

export type MachineLifecycleNoticeState = Pick<MachineLifecycle, "phase"> & {
  message: string | null;
};

export function MachineLifecycleNoticeContent({
  notice,
}: {
  notice: MachineLifecycleNoticeState | null;
}) {
  const t = useTranslate();
  if (notice === null || notice.message === null) return null;
  return (
    <p
      role="status"
      aria-label={t("Machine maintenance")}
      className={cn(
        "min-w-0 text-xs",
        notice.phase === "suspending" || notice.phase === "resuming"
          ? "text-subtle-foreground"
          : "text-destructive-text",
      )}
    >
      {notice.message}
    </p>
  );
}
