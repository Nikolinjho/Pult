import type {
  PultDesktopUpdateProgress,
  PultDesktopUpdateStep,
} from "@pult/desktop-contract";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  fillTemplate,
  pluralLabel,
  useLanguage,
  useTranslate,
  type Translate,
} from "@/lib/i18n";

const RING_RADIUS = 6.5;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const VISIBLE_THREADS = 3;
const STEPS = [
  { step: "downloading", label: "Downloading" },
  { step: "verifying", label: "Verification" },
  { step: "waiting", label: "Waiting for threads" },
  { step: "restarting", label: "Restarting" },
] as const satisfies readonly { step: PultDesktopUpdateStep; label: string }[];

function downloadPercent(progress: PultDesktopUpdateProgress): number {
  return progress.phase === "downloading"
    ? Math.min(
        100,
        Math.floor((progress.receivedBytes / progress.totalBytes) * 100),
      )
    : 0;
}

export function updateProgressStatus(
  progress: PultDesktopUpdateProgress,
  t: Translate,
): string {
  switch (progress.phase) {
    case "preparing":
      return t("Preparing update…");
    case "downloading":
      return fillTemplate(t("Downloading Pult {version}…"), {
        version: progress.version,
      });
    case "verifying":
      return t("Verifying the downloaded version…");
    case "waiting":
      return t("Waiting for threads to finish before restarting Pult.");
    case "restarting":
      return t("Restarting Pult. The window will reopen by itself.");
    case "failed":
      return progress.step === "preparing" || progress.step === "downloading"
        ? t(
            "Could not download the update. Check your connection and try again.",
          )
        : t("Update failed. Open the release to install it manually.");
  }
}

export function UpdateProgressIndicator({
  progress,
}: {
  progress: PultDesktopUpdateProgress;
}) {
  if (progress.phase === "failed")
    return <Icon name="AlertTriangle" className="text-destructive" />;
  if (progress.phase === "waiting")
    return (
      <>
        <Icon name="Clock" />
        <span aria-hidden="true" className="text-2xs tabular-nums">
          {progress.threads.length}
        </span>
      </>
    );
  if (progress.phase !== "downloading")
    return <Icon name="Loading" className="motion-safe:animate-spin" />;
  const percent = downloadPercent(progress);
  return (
    <>
      <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true">
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="2.5"
          className="stroke-border"
        />
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={RING_LENGTH * (1 - percent / 100)}
          transform="rotate(-90 8 8)"
          className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300 motion-safe:ease-out"
        />
      </svg>
      <span aria-hidden="true" className="text-2xs tabular-nums">
        {percent}%
      </span>
    </>
  );
}

export function UpdateProgressSteps({
  progress,
}: {
  progress: Exclude<PultDesktopUpdateProgress, { phase: "failed" }>;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const active = Math.max(
    0,
    STEPS.findIndex(({ step }) => step === progress.phase),
  );
  const megabytes = (bytes: number) =>
    Math.round(bytes / 1e6).toLocaleString(language);

  return (
    <ol className="flex flex-col gap-1.5" data-testid="update-progress-steps">
      {STEPS.map(({ step, label }, index) => (
        <li
          key={step}
          aria-current={index === active ? "step" : undefined}
          className={cn(
            "flex flex-col gap-1.5",
            index === active ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <div className="flex items-center gap-2">
            <Icon
              name={
                index < active
                  ? "Check"
                  : index > active
                    ? "Circle"
                    : step === "waiting"
                      ? "Clock"
                      : "Loading"
              }
              className={cn(
                "size-3.5 shrink-0",
                index < active && "text-success-foreground",
                index > active && "opacity-50",
                index === active &&
                  step !== "waiting" &&
                  "motion-safe:animate-spin",
              )}
            />
            <span className={cn(index === active && "font-medium")}>
              {t(label)}
            </span>
            {step === "downloading" && progress.phase === "downloading" && (
              <span className="ml-auto text-muted-foreground tabular-nums">
                {fillTemplate(t("{received} of {total} MB"), {
                  received: megabytes(progress.receivedBytes),
                  total: megabytes(progress.totalBytes),
                })}
              </span>
            )}
          </div>
          {step === "downloading" && progress.phase === "downloading" && (
            <div
              role="progressbar"
              aria-label={t("Downloading")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={downloadPercent(progress)}
              className="ml-5.5 h-1 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-foreground motion-safe:transition-[width]"
                style={{ width: `${downloadPercent(progress)}%` }}
              />
            </div>
          )}
          {step === "waiting" && progress.phase === "waiting" && (
            <ul className="ml-5.5 flex flex-col gap-1 text-muted-foreground">
              {progress.threads.slice(0, VISIBLE_THREADS).map((thread) => (
                <li key={thread.id} className="truncate" title={thread.title}>
                  {thread.title}
                </li>
              ))}
              {progress.threads.length > VISIBLE_THREADS && (
                <li>
                  {pluralLabel(
                    language,
                    progress.threads.length - VISIBLE_THREADS,
                    {
                      en: [
                        "and {count} more thread",
                        "and {count} more threads",
                      ],
                      ru: [
                        "и ещё {count} тред",
                        "и ещё {count} треда",
                        "и ещё {count} тредов",
                      ],
                    },
                  )}
                </li>
              )}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
