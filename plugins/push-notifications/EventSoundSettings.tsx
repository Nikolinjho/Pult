import { useEffect, useRef, useState } from "react";
import { macEventSoundSchema } from "@pult/desktop-contract";
import {
  experimental_Icon as Icon,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  experimental_useUiPreference,
  useSettings,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
  COARSE_POINTER_ICON_SIZE_SHRINK_CLASS,
  COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS,
} from "@/components/ui/coarse-pointer-sizing";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pushNotificationsRpcContract, type EventSound } from "./contract.js";
import { SAMPLE_RATE, toneSamples } from "./event-tones.js";
import { pushNotificationKindSchema } from "./preferences.js";

const rows = {
  "pending-interaction": {
    icon: "MessageSquare",
    color: "text-primary",
    en: "Needs input",
    ru: "Нужен ответ",
  },
  "turn-finished": {
    icon: "CircleCheck",
    color: "text-success-foreground",
    en: "Work completed",
    ru: "Работа завершена",
  },
  "thread-error": {
    icon: "AlertTriangle",
    color: "text-destructive",
    en: "Error",
    ru: "Ошибка",
  },
};

const labels = {
  Silent: { en: "Silent", ru: "Без звука" },
  TwoNotes: { en: "Two notes", ru: "Две ноты" },
  Chime: { en: "Chime", ru: "Звон" },
  Descending: { en: "Descending", ru: "Спуск" },
};

function useSoundPreview() {
  const context = useRef<AudioContext | null>(null);
  const [failed, setFailed] = useState(false);
  function stop() {
    const active = context.current;
    context.current = null;
    if (active) void active.close().catch(() => undefined);
  }
  useEffect(() => stop, []);

  async function play(sound: EventSound) {
    stop();
    setFailed(false);
    if (sound === "Silent") return;
    let audio: AudioContext | null = null;
    try {
      audio = new AudioContext();
      context.current = audio;
      await audio.resume();
      if (context.current !== audio) return;
      const samples = toneSamples(sound);
      const buffer = audio.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.copyToChannel(samples, 0);
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      source.onended = () => {
        if (context.current === audio) stop();
      };
      source.start();
    } catch {
      if (context.current !== audio) return;
      stop();
      setFailed(true);
    }
  }
  return { play, failed };
}

export function EventSoundSettings() {
  const language =
    experimental_useUiPreference("appearance.language") === "ru" ? "ru" : "en";
  const ru = language === "ru";
  const { values } = useSettings();
  const preview = useSoundPreview();
  const query = experimental_useRpcQuery({
    contract: pushNotificationsRpcContract,
    method: "notificationSounds.get",
    input: {},
  });
  const save = experimental_useRpcMutation({
    contract: pushNotificationsRpcContract,
    method: "notificationSounds.set",
    optimistic: ({ kind, sound }, cache) => {
      cache.update("notificationSounds.get", {}, (current) => ({
        ...current,
        [kind]: sound,
      }));
    },
  });
  const sounds = query.data;
  if (!sounds && !query.error) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {ru ? "Загрузка звуков…" : "Loading sounds…"}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {values?.macSound && values.macSound !== "Auto" ? (
        <p className="text-xs text-muted-foreground">
          {ru
            ? "Чтобы включить звуки событий, выбери Auto в настройке «Звук уведомлений на Mac»."
            : "To use event sounds, set Mac notification sound to Auto."}
        </p>
      ) : null}
      {sounds ? (
        <div className="divide-y divide-border">
          {pushNotificationKindSchema.options.map((kind) => {
            const row = rows[kind];
            const title = row[language];
            const sound = sounds[kind];
            return (
              <div
                key={kind}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0"
              >
                <span className="flex items-center gap-2 font-medium text-foreground">
                  <Icon
                    name={row.icon}
                    className={`${COARSE_POINTER_ICON_SIZE_SHRINK_CLASS} ${row.color}`}
                    aria-hidden
                  />
                  {title}
                </span>
                <div className="flex items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className={`${COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS} w-32 justify-between`}
                        aria-label={`${title} – ${labels[sound][language]}`}
                        disabled={save.pendingInputs.some(
                          (input) => input.kind === kind,
                        )}
                      >
                        {labels[sound][language]}
                        <Icon
                          name="ChevronDown"
                          className="size-3.5 text-muted-foreground"
                          aria-hidden
                        />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-32">
                      {macEventSoundSchema.options.map((option) => (
                        <DropdownMenuItem
                          key={option}
                          role="menuitemradio"
                          aria-checked={option === sound}
                          onSelect={() => {
                            if (option !== sound)
                              void save
                                .mutate({ kind, sound: option })
                                .catch(() => undefined);
                          }}
                        >
                          {labels[option][language]}
                          {option === sound ? (
                            <Icon
                              name="Check"
                              className="ml-auto"
                              aria-hidden
                            />
                          ) : null}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className={COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS}
                    aria-label={
                      ru ? `Послушать – ${title}` : `Preview – ${title}`
                    }
                    disabled={sound === "Silent"}
                    onClick={() => void preview.play(sound)}
                  >
                    <svg
                      className={COARSE_POINTER_ICON_SIZE_SHRINK_CLASS}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14" />
                    </svg>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {query.error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 text-xs text-destructive-text"
        >
          {ru ? "Не удалось загрузить звуки." : "Could not load sounds."}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void query.refetch()}
          >
            {ru ? "Повторить" : "Retry"}
          </Button>
        </div>
      ) : null}
      {save.error ? (
        <p role="alert" className="text-xs text-destructive-text">
          {ru
            ? "Не удалось сохранить звук. Выбери его ещё раз."
            : "Could not save the sound. Select it again."}
        </p>
      ) : null}
      {preview.failed ? (
        <p role="alert" className="text-xs text-destructive-text">
          {ru
            ? "Не удалось воспроизвести звук. Проверь настройки звука на устройстве и повтори попытку."
            : "Could not play the sound. Check your device’s audio settings and try again."}
        </p>
      ) : null}
    </div>
  );
}
