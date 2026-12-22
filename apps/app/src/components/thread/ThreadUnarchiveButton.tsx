import type { MouseEvent } from "react";
import { useTranslate } from "@/lib/i18n";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";

export function ThreadUnarchiveButton({
  isPending,
  onUnarchive,
  variant = "icon",
}: {
  isPending?: boolean;
  onUnarchive: (event: MouseEvent<HTMLButtonElement>) => void;
  variant?: "icon" | "secondary";
}) {
  const t = useTranslate();
  const isSecondary = variant === "secondary";
  return (
    <Button
      type="button"
      variant={isSecondary ? "secondary" : "ghost"}
      size={isSecondary ? undefined : "icon"}
      aria-label={t("Unarchive thread")}
      onClick={onUnarchive}
      disabled={Boolean(isPending)}
      className={
        isSecondary ? "h-7 shrink-0 px-2.5 text-xs font-normal" : "size-6"
      }
    >
      {isSecondary ? (
        isPending ? (
          t("Restoring…")
        ) : (
          t("Unarchive")
        )
      ) : isPending ? (
        <Icon name="Spinner" className="size-3 motion-safe:animate-spin" />
      ) : (
        <Icon name="ArchiveRestore" className="size-3" />
      )}
    </Button>
  );
}
