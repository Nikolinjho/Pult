import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { useBrowserDimmingModal } from "@pult/shared-ui/hooks/use-browser-dimming-modal";
import type { Action, ExternalToast } from "sonner";
import { Button } from "@pult/shared-ui/button";
import { Icon, type IconName } from "@pult/shared-ui/icon";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  openNotificationCenter,
  recordNotification,
} from "@/lib/notifications/notification-store";
import { useLanguage, useTranslate } from "@/lib/i18n";
import { dismissSonnerToast, withSonnerToast } from "./app-toast-runtime";

export type AppToastTone =
  | "message"
  | "success"
  | "warning"
  | "error"
  | "loading";

type AppToastForwardedOptionKey =
  | "className"
  | "classNames"
  | "dismissible"
  | "duration"
  | "id"
  | "invert"
  | "onAutoClose"
  | "onDismiss"
  | "position"
  | "richColors"
  | "style"
  | "unstyled";

export interface AppToastOptions extends Pick<
  ExternalToast,
  AppToastForwardedOptionKey
> {
  action?: Action;
  cancel?: Action;
  countdown?: boolean;
  countdownUntil?: number;
  description?: ReactNode;
}

interface AppToastContentProps {
  action?: Action;
  cancel?: Action;
  countdownMs?: number | undefined;
  countdownUntil?: number | undefined;
  description?: ReactNode;
  dismissible?: boolean;
  id?: number | string;
  notificationId?: string | null;
  onDismiss?: () => void;
  title: ReactNode;
  tone: AppToastTone;
}

interface AppToastOverflowTextProps {
  className?: string;
  content: ReactNode;
  notificationId: string | null;
  onShowMore: () => void;
  testId: string;
}

interface ShowAppToastParams {
  options?: AppToastOptions;
  title: ReactNode;
  tone: AppToastTone;
}

interface AppToastActionButtonProps {
  action: Action;
  id?: number | string;
  priority: "primary" | "secondary";
}

type AppToastMethod = (
  title: ReactNode,
  options?: AppToastOptions,
) => string | number;

const DEFAULT_TOAST_DURATION = 4000;

export function iconForTone(tone: AppToastTone): IconName {
  switch (tone) {
    case "success":
      return "CircleCheck";
    case "warning":
      return "AlertTriangle";
    case "error":
      return "AlertCircle";
    case "loading":
      return "Loading";
    case "message":
      return "Info";
  }
}

function AppToastIcon({ tone }: { tone: AppToastTone }) {
  const slot = useRef<HTMLDivElement>(null);
  const previous = useRef(tone);
  const reducedMotion = usePrefersReducedMotion();
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = tone;
    if (reducedMotion || from !== "loading" || tone === "loading") return;

    const animation = slot.current?.animate?.(
      [
        { opacity: 0.2, transform: "scale(0.7)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 180, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [reducedMotion, tone]);

  return (
    <div
      ref={slot}
      className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-foreground"
    >
      <Icon
        name={iconForTone(tone)}
        className={cn(
          "size-4",
          tone === "loading" && "motion-safe:animate-spin",
        )}
        style={{ margin: 0 }}
        aria-hidden
      />
    </div>
  );
}

function dismissToast(id: number | string | undefined): void {
  if (id === undefined) {
    return;
  }
  dismissSonnerToast(id);
}

function RemainingSeconds({ deadline }: { deadline: number }) {
  const remaining = () =>
    Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const ms = deadline - Date.now();
      setSeconds(Math.max(0, Math.ceil(ms / 1000)));
      if (ms > 0) timer = setTimeout(update, ms % 1000 || 1000);
    };
    update();
    return () => clearTimeout(timer);
  }, [deadline]);
  return (
    <span aria-hidden="true" className="tabular-nums">
      {seconds}s
    </span>
  );
}

function AppToastActionButton({
  action,
  id,
  priority,
}: AppToastActionButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    action.onClick(event);
    if (priority === "primary" && event.defaultPrevented) {
      return;
    }
    dismissToast(id);
  };

  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      className="h-auto shrink-0 px-0 py-0 text-xs text-muted-foreground underline underline-offset-4"
      onClick={handleClick}
    >
      {action.label}
    </Button>
  );
}

function AppToastOverflowText({
  className,
  content,
  notificationId,
  onShowMore,
  testId,
}: AppToastOverflowTextProps) {
  const t = useTranslate();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [truncated, setTruncated] = useState(false);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body === null) {
      return;
    }
    const measure = () =>
      body.scrollHeight - body.clientHeight > 1 ||
      body.scrollWidth - body.clientWidth > 1;
    setTruncated(measure());
    return observeSharedResize(body, { read: measure, write: setTruncated });
  }, [content]);

  return (
    <div className="min-w-0 w-full">
      <div
        ref={bodyRef}
        data-testid={testId}
        className={cn(
          "line-clamp-4 whitespace-pre-wrap break-words [overflow-wrap:anywhere]",
          className,
        )}
      >
        {content}
      </div>
      {truncated && notificationId !== null ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto shrink-0 px-0 py-0 text-xs text-muted-foreground underline underline-offset-4"
          onClick={onShowMore}
        >
          {t("Show more")}
        </Button>
      ) : null}
    </div>
  );
}

function AppToastCountdown({
  cardRef,
  duration,
  deadline,
  id,
  onDismiss,
}: {
  cardRef: RefObject<HTMLDivElement | null>;
  duration: number;
  deadline: number | undefined;
  id: number | string | undefined;
  onDismiss: (() => void) | undefined;
}) {
  const lineRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const line = lineRef.current;
    const card = cardRef.current;
    if (line == null || card == null) return;
    const controller = new AbortController();
    const { signal } = controller;
    const expire = () => {
      if (signal.aborted) return;
      if (onDismiss) onDismiss();
      else dismissToast(id);
    };
    const animation = line.animate?.(
      [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }],
      { duration, fill: "forwards" },
    );
    if (deadline !== undefined) {
      if (animation)
        animation.currentTime = Math.max(0, duration - (deadline - Date.now()));
      const timer = setTimeout(expire, Math.max(0, deadline - Date.now()));
      return () => {
        controller.abort();
        clearTimeout(timer);
        animation?.cancel();
      };
    }
    if (animation) void animation.finished.then(expire, () => {});
    const clock: {
      remaining: number;
      startedAt: number;
      timeout: ReturnType<typeof setTimeout> | null;
    } = { remaining: duration, startedAt: 0, timeout: null };
    const stopClock = () => {
      if (clock.timeout === null) return;
      clearTimeout(clock.timeout);
      clock.timeout = null;
      clock.remaining = Math.max(
        0,
        clock.remaining - (Date.now() - clock.startedAt),
      );
    };
    const update = () => {
      if (signal.aborted) return;
      const paused =
        document.hidden ||
        card.matches(":hover") ||
        card.contains(document.activeElement);
      if (animation) {
        if (paused) animation.pause();
        else if (animation.playState === "paused") animation.play();
      } else if (paused) {
        stopClock();
      } else if (clock.timeout === null) {
        clock.startedAt = Date.now();
        clock.timeout = setTimeout(expire, clock.remaining);
      }
    };
    card.addEventListener("pointerenter", update, { signal });
    card.addEventListener("pointerleave", update, { signal });
    card.addEventListener("focusin", update, { signal });
    card.addEventListener("focusout", () => queueMicrotask(update), { signal });
    document.addEventListener("visibilitychange", update, { signal });
    update();
    return () => {
      controller.abort();
      stopClock();
      animation?.cancel();
    };
  }, [cardRef, deadline, duration, id, onDismiss]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -inset-px overflow-hidden rounded-md motion-reduce:invisible"
    >
      <div className="absolute inset-x-0 bottom-0 h-1 bg-primary/15">
        <div
          ref={lineRef}
          data-toast-countdown=""
          className="h-full origin-left bg-primary"
        />
      </div>
    </div>
  );
}

export function AppToastContent({
  action,
  cancel,
  countdownMs,
  countdownUntil,
  description,
  dismissible = true,
  id,
  notificationId = null,
  onDismiss,
  title,
  tone,
}: AppToastContentProps) {
  const language = useLanguage();
  const cardRef = useRef<HTMLDivElement>(null);
  useBrowserDimmingModal(countdownUntil !== undefined);
  const hasActions = action !== undefined || cancel !== undefined;
  const showNotification = () => {
    dismissToast(id);
    openNotificationCenter(notificationId);
  };
  const actions = hasActions ? (
    <>
      {action ? (
        <AppToastActionButton
          action={
            countdownUntil === undefined
              ? action
              : {
                  ...action,
                  label: (
                    <>
                      {action.label}{" "}
                      <RemainingSeconds deadline={countdownUntil} />
                    </>
                  ),
                }
          }
          id={id}
          priority="primary"
        />
      ) : null}
      {cancel ? (
        <AppToastActionButton action={cancel} id={id} priority="secondary" />
      ) : null}
    </>
  ) : null;

  return (
    <div
      ref={cardRef}
      className="relative w-[var(--width,356px)] max-w-[calc(100vw-32px)] shrink-0 rounded-md border border-border bg-popover px-4 py-3 text-popover-foreground shadow-sm max-[600px]:w-[calc(100vw-32px)]"
    >
      <div className="flex min-w-0 items-start gap-3">
        <AppToastIcon key={id} tone={tone} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <AppToastOverflowText
              className="text-sm font-medium leading-5"
              content={title}
              notificationId={notificationId}
              onShowMore={showNotification}
              testId="app-toast-title"
            />
          </div>
          {description || hasActions ? (
            <div className="mt-0.5 flex min-w-0 flex-col items-start gap-2 text-xs leading-5 text-muted-foreground">
              {description ? (
                <AppToastOverflowText
                  content={description}
                  notificationId={notificationId}
                  onShowMore={showNotification}
                  testId="app-toast-description"
                />
              ) : null}
              {hasActions ? (
                <div className="flex flex-wrap gap-2">{actions}</div>
              ) : null}
            </div>
          ) : null}
        </div>
        {dismissible ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-mr-1 -mt-1 size-6 shrink-0 text-muted-foreground"
            aria-label={
              language === "ru" ? "Закрыть уведомление" : "Dismiss notification"
            }
            onClick={() => (onDismiss ? onDismiss() : dismissToast(id))}
          >
            <Icon
              name="X"
              className="size-3.5"
              style={{ margin: 0 }}
              aria-hidden
            />
          </Button>
        ) : null}
      </div>
      {countdownMs === undefined ? null : (
        <AppToastCountdown
          cardRef={cardRef}
          duration={countdownMs}
          deadline={countdownUntil}
          id={id}
          onDismiss={onDismiss}
        />
      )}
    </div>
  );
}

let nextToastId = 0;

function showAppToast({
  options,
  title,
  tone,
}: ShowAppToastParams): string | number {
  const {
    action,
    cancel,
    className,
    countdown,
    countdownUntil,
    description,
    dismissible = true,
    duration,
    ...sonnerOptions
  } = options ?? {};
  const nextDuration =
    duration ?? (tone === "loading" ? Infinity : DEFAULT_TOAST_DURATION);
  const countdownMs =
    (countdown || countdownUntil !== undefined) && Number.isFinite(nextDuration)
      ? nextDuration
      : undefined;
  const notificationId =
    tone === "loading"
      ? null
      : recordNotification({
          toastId: sonnerOptions.id ?? null,
          tone,
          title,
          description: description ?? null,
          createdAt: Date.now(),
        });

  const toastId = sonnerOptions.id ?? `app-toast-${(nextToastId += 1)}`;
  const countdownKey =
    countdownMs === undefined ? undefined : (nextToastId += 1);
  withSonnerToast(
    (sonnerToast) =>
      sonnerToast.custom(
        (id) => (
          <AppToastContent
            key={countdownKey}
            action={action}
            cancel={cancel}
            countdownMs={countdownMs}
            countdownUntil={countdownUntil}
            description={description}
            dismissible={dismissible}
            id={id}
            notificationId={notificationId}
            title={title}
            tone={tone}
          />
        ),
        {
          ...sonnerOptions,
          id: toastId,
          className: cn("pult-app-toast", className),
          dismissible,
          duration: countdownMs === undefined ? nextDuration : Infinity,
        },
      ),
    toastId,
  );
  return toastId;
}

const showMessageToast: AppToastMethod = (title, options) =>
  showAppToast({ options, title, tone: "message" });

const showSuccessToast: AppToastMethod = (title, options) =>
  showAppToast({ options, title, tone: "success" });

const showWarningToast: AppToastMethod = (title, options) =>
  showAppToast({ options, title, tone: "warning" });

const showErrorToast: AppToastMethod = (title, options) =>
  showAppToast({ options, title, tone: "error" });

const showLoadingToast: AppToastMethod = (title, options) =>
  showAppToast({ options, title, tone: "loading" });

function dismissAppToast(id?: number | string): void {
  dismissSonnerToast(id);
}

export const appToast = {
  dismiss: dismissAppToast,
  error: showErrorToast,
  loading: showLoadingToast,
  message: showMessageToast,
  success: showSuccessToast,
  warning: showWarningToast,
};
