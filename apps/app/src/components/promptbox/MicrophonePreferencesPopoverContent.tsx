import { useTranslate } from "@/lib/i18n";
import type { ComponentProps } from "react";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { PopoverContent } from "@pult/shared-ui/popover";
import { MicrophonePreferencesSplit } from "./MicrophonePreferencesSplit";

export function MicrophonePreferencesPopoverContent({
  open,
  onClose,
  warning,
  onCaptureReady,
  ...props
}: ComponentProps<typeof PopoverContent> & {
  open: boolean;
  onClose: () => void;
  warning: string | null;
  onCaptureReady?: () => void;
}) {
  const t = useTranslate();
  return (
    <PopoverContent
      aria-label={t("Voice preferences")}
      mobileTitle={t("Voice preferences")}
      sideOffset={8}
      className="w-80 rounded-xl p-4 shadow-lg"
      {...props}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t("Microphone")}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Close voice preferences")}
            onClick={onClose}
          >
            <Icon name="X" className="size-4" />
          </Button>
        </div>
        {warning ? (
          <p role="status" className="text-sm text-destructive-text">
            {warning}
          </p>
        ) : null}
        <MicrophonePreferencesSplit
          open={open}
          onCaptureReady={onCaptureReady}
        />
      </div>
    </PopoverContent>
  );
}
