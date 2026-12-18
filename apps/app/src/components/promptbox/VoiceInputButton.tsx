import { useTranslate } from "@/lib/i18n";
import { useRef, useState, type ComponentProps } from "react";
import { cn } from "@pult/shared-ui/lib/utils";
import { Button } from "@pult/shared-ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@pult/shared-ui/tooltip";
import { Icon } from "@pult/shared-ui/icon";
import { Popover, PopoverAnchor } from "@pult/shared-ui/popover";
import { MicrophonePreferencesSplit } from "./MicrophonePreferencesSplit";
import { MicrophonePreferencesPopoverContent } from "./MicrophonePreferencesPopoverContent";

export function VoiceInputButton({
  warning,
  ...props
}: ComponentProps<typeof Button> & {
  warning: string | null;
}) {
  const t = useTranslate();
  const [open, setOpen] = useState(false);
  const [recoveredWarning, setRecoveredWarning] = useState<string | null>(null);
  const visibleWarning = recoveredWarning === warning ? null : warning;
  const handleCaptureReady = () => setRecoveredWarning(warning);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span
          className="relative inline-flex shrink-0"
          {...MicrophonePreferencesSplit.intentProps}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                {...props}
                ref={triggerRef}
                className={cn("relative", props.className)}
                aria-label={
                  visibleWarning
                    ? t("Microphone warning: open voice preferences")
                    : props["aria-label"]
                }
                onClick={(event) => {
                  if (visibleWarning) {
                    setOpen(true);
                  } else {
                    setRecoveredWarning(null);
                    props.onClick?.(event);
                  }
                }}
                aria-description={t(
                  "Right-click or press Shift+F10 for voice preferences",
                )}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setOpen(true);
                }}
                onKeyDown={(event) => {
                  props.onKeyDown?.(event);
                  if (
                    event.key === "ContextMenu" ||
                    (event.shiftKey && event.key === "F10")
                  ) {
                    event.preventDefault();
                    setOpen(true);
                  }
                }}
              >
                {props.children}
                {visibleWarning ? (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 right-0 flex size-4 items-center justify-center rounded-full bg-background text-destructive"
                  >
                    <Icon name="AlertTriangle" className="size-3" />
                  </span>
                ) : null}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {visibleWarning ? (
                <>
                  <span className="block">{visibleWarning}</span>
                  <span className="block">
                    {t("Click to open voice preferences.")}
                  </span>
                </>
              ) : (
                t("Start voice input · Right-click for voice preferences")
              )}
            </TooltipContent>
          </Tooltip>
        </span>
      </PopoverAnchor>
      <MicrophonePreferencesPopoverContent
        open={open}
        onClose={() => setOpen(false)}
        warning={visibleWarning}
        onCaptureReady={handleCaptureReady}
        align="end"
        side="top"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
      />
    </Popover>
  );
}
