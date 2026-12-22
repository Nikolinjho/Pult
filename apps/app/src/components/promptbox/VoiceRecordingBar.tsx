import { useTranslate } from "@/lib/i18n";
import { Button } from "@pult/shared-ui/button";
import { Icon, type IconName } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import type { VoiceDelivery } from "@/lib/voice-recording-store";
import { VoiceRecordingStatus } from "./VoiceRecordingStatus";

interface VoiceRecordingBarProps {
  isCompact: boolean;
  state: "recording" | "transcribing";
  delivery: VoiceDelivery;
  stream: MediaStream | null;
  microphoneWarning: string | null;
  submitIcon: IconName;
  onConfirm: () => void;
  onSend: () => void;
  onCancel: () => void;
}

const CONTROL_BUTTON_CLASS =
  "size-8 rounded-full p-0 max-md:pointer-coarse:size-10";
const ACTION_BUTTON_CLASS =
  "size-8 rounded-md p-0 max-md:pointer-coarse:size-10";

export function VoiceRecordingBar({
  isCompact,
  state,
  delivery,
  stream,
  microphoneWarning,
  submitIcon,
  onConfirm,
  onSend,
  onCancel,
}: VoiceRecordingBarProps) {
  const t = useTranslate();
  const isTranscribing = state === "transcribing";
  const isConfirming = isTranscribing && delivery === "insert";
  const isSending = isTranscribing && delivery === "send";

  return (
    <div
      className={cn(
        "flex flex-row items-center gap-2 px-2",
        isCompact ? "h-full py-1" : "py-1.5",
      )}
    >
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={
          isTranscribing ? t("Cancel transcription") : t("Cancel recording")
        }
        onClick={onCancel}
        className={CONTROL_BUTTON_CLASS}
      >
        <Icon name="X" className="size-4" />
      </Button>
      <VoiceRecordingStatus
        stream={stream}
        transcribing={isTranscribing}
        delivery={delivery}
        microphoneWarning={microphoneWarning}
      />
      <TooltipProvider delayDuration={300}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="secondary"
              aria-label={
                isConfirming
                  ? t("Transcribing voice input")
                  : t("Stop and add to draft")
              }
              disabled={isTranscribing}
              onClick={onConfirm}
              className={cn(
                ACTION_BUTTON_CLASS,
                isConfirming && "disabled:opacity-100",
              )}
            >
              {isConfirming ? (
                <Icon
                  name="Spinner"
                  className="size-4 motion-safe:animate-spin"
                />
              ) : (
                <Icon
                  name="Square"
                  className="size-3.5 fill-current [&_*]:stroke-0"
                />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{t("Add to draft")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="default"
              aria-label={
                isSending
                  ? t("Transcribing and sending")
                  : t("Send voice input")
              }
              disabled={isTranscribing}
              onClick={onSend}
              className={cn(
                ACTION_BUTTON_CLASS,
                isSending && "disabled:opacity-100",
              )}
            >
              {isSending ? (
                <Icon
                  name="Spinner"
                  className="size-4 motion-safe:animate-spin"
                />
              ) : (
                <Icon name={submitIcon} className="size-4" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{t("Send")}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}
