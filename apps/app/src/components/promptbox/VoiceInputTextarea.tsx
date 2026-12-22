import { useEffect, useRef } from "react";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { TooltipProvider } from "@pult/shared-ui/tooltip";
import { cn } from "@pult/shared-ui/lib/utils";
import type { VoiceInputTextareaProps } from "@pult/shared-ui/voice-input-textarea";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { transcribeVoiceInput } from "@/lib/api";
import { useTranslate } from "@/lib/i18n";
import { VoiceRecordingStatus } from "./VoiceRecordingStatus";
import { VoiceInputButton } from "./VoiceInputButton";
import { FailedVoiceRecordings } from "./FailedVoiceRecordings";

function appendTranscript(value: string, transcript: string): string {
  return value && !/\s$/.test(value)
    ? `${value} ${transcript}`
    : `${value}${transcript}`;
}

export function VoiceInputTextarea({
  value,
  onValueChange,
  onVoiceInputActiveChange,
  disabled,
  className,
  ...props
}: VoiceInputTextareaProps) {
  const t = useTranslate();
  const mountedRef = useRef(true);
  const latestRef = useRef({ value, onValueChange, onVoiceInputActiveChange });
  useEffect(() => {
    latestRef.current = { value, onValueChange, onVoiceInputActiveChange };
  });
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      latestRef.current.onVoiceInputActiveChange?.(false);
    };
  }, []);

  const voice = useVoiceInput({
    recordingKey: null,
    onTranscribe: async ({ file, signal }) => {
      if (!mountedRef.current)
        throw new DOMException("Cancelled", "AbortError");
      const result = await transcribeVoiceInput(file, undefined, signal);
      if (!mountedRef.current)
        throw new DOMException("Cancelled", "AbortError");
      return result.text;
    },
    onTranscript: (transcript) => {
      if (!mountedRef.current) return;
      const latest = latestRef.current;
      latest.onValueChange(appendTranscript(latest.value, transcript));
    },
  });

  useEffect(() => {
    latestRef.current.onVoiceInputActiveChange?.(voice.isListening);
  }, [voice.isListening]);

  return (
    <div className="relative">
      {voice.failedRecordings.length > 0 ? (
        <FailedVoiceRecordings
          recordings={voice.failedRecordings}
          className="mb-2"
          retryDisabled={disabled === true}
          onRetry={voice.retry}
          onDownload={voice.download}
          onDiscard={voice.discard}
        />
      ) : null}
      <textarea
        {...props}
        value={value}
        disabled={disabled}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(
          className,
          voice.isSupported && "pb-12 max-md:pointer-coarse:pb-14",
        )}
      />
      {voice.isSupported ? (
        <div className="pointer-events-none absolute inset-x-1 bottom-1 flex items-center justify-end gap-2 *:pointer-events-auto">
          {voice.isListening ? (
            <>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={
                  voice.isProcessing
                    ? t("Cancel transcription")
                    : t("Cancel recording")
                }
                className="size-8 rounded-full p-0 max-md:pointer-coarse:size-10"
                onClick={voice.cancel}
                disabled={disabled}
              >
                <Icon name="X" className="size-4" />
              </Button>
              <VoiceRecordingStatus
                stream={voice.stream}
                transcribing={voice.isProcessing}
                delivery="insert"
                microphoneWarning={voice.microphoneWarning}
              />
              <Button
                type="button"
                size="icon"
                variant="secondary"
                aria-label={
                  voice.isProcessing
                    ? t("Transcribing voice input")
                    : t("Stop and add text")
                }
                className="size-8 rounded-md p-0 max-md:pointer-coarse:size-10"
                disabled={disabled || voice.isProcessing}
                onClick={() => voice.stop("insert")}
              >
                <Icon
                  name={voice.isProcessing ? "Spinner" : "Square"}
                  className={
                    voice.isProcessing
                      ? "size-4 motion-safe:animate-spin"
                      : "size-3.5 fill-current [&_*]:stroke-0"
                  }
                />
              </Button>
            </>
          ) : (
            <TooltipProvider>
              <VoiceInputButton
                warning={voice.microphoneWarning}
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t("Start voice input")}
                className="size-8 rounded-md p-0 max-md:pointer-coarse:size-10"
                disabled={disabled}
                onClick={() => {
                  if (document.activeElement instanceof HTMLElement)
                    document.activeElement.blur();
                  void voice.start();
                }}
              >
                <Icon name="Mic" className="size-4" />
              </VoiceInputButton>
            </TooltipProvider>
          )}
        </div>
      ) : null}
    </div>
  );
}
