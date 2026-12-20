import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { NO_AUDIO_WARNING } from "@/hooks/useMicrophoneSignal";
import { useTranslate } from "@/lib/i18n";
import type { VoiceDelivery } from "@/lib/voice-recording-store";
import { WaveformVisualizer } from "./WaveformVisualizer";

export function VoiceRecordingStatus({
  stream,
  transcribing,
  delivery,
  microphoneWarning,
}: {
  stream: MediaStream | null;
  transcribing: boolean;
  delivery: VoiceDelivery;
  microphoneWarning: string | null;
}) {
  const t = useTranslate();
  const warning = transcribing ? null : microphoneWarning;
  const detail = warning ? t(warning) : undefined;
  const label = transcribing
    ? delivery === "send"
      ? t("Transcribing and sending")
      : t("Transcribing to draft")
    : warning === NO_AUDIO_WARNING
      ? t("No sound")
      : warning
        ? t("Microphone warning")
        : t("Recording");

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <span
        role="status"
        aria-atomic="true"
        aria-description={detail}
        title={detail}
        className={cn(
          "flex min-w-0 items-center gap-1 text-xs font-medium leading-tight",
          warning ? "text-warning-text" : "text-foreground",
        )}
      >
        {warning ? (
          <Icon name="AlertTriangle" className="size-3.5 shrink-0" />
        ) : null}
        {label}
      </span>
      <div
        className={cn(
          "h-7 min-w-0 flex-1",
          transcribing && "animate-shine-icon",
        )}
      >
        <WaveformVisualizer
          stream={stream}
          active={!transcribing}
          className={warning ? "text-warning-text" : undefined}
        />
      </div>
    </div>
  );
}
