import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react";
import { Button } from "@pult/shared-ui/button";
import {
  COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
  COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS,
} from "@pult/shared-ui/coarse-pointer-sizing";
import { useCopiedFeedback } from "@pult/shared-ui/copy-button";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { observeSharedResize } from "@pult/shared-ui/lib/shared-resize-observer";
import { LIST_HOVER_TRANSITION } from "@pult/shared-ui/motion";
import { SIDEBAR_SUCCESS_STATUS_DOT_CLASS } from "@pult/shared-ui/sidebar-row-classes";
import { ToggleGroup, ToggleGroupItem } from "@pult/shared-ui/toggle-group";
import { Icon, type IconName } from "@pult/shared-ui/icon";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@pult/shared-ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import { HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS } from "@pult/shared-ui/hover-reveal";
import { cn } from "@pult/shared-ui/lib/utils";
import { useAppCommandHandler } from "@/components/commands/AppCommandProvider";
import { appToast, iconForTone } from "@/components/ui/app-toast";
import { copyToClipboard } from "@/lib/clipboard";
import { useLanguage, useTranslate } from "@/lib/i18n";
import { formatRelativeTime } from "@/lib/relative-time";
import {
  clearNotifications,
  clearReadNotifications,
  closeNotificationCenter,
  dismissNotification,
  setNotificationFilter,
  toggleNotificationCenter,
  toggleNotificationRead,
  useNotificationCenterState,
  useNotifications,
  type AppNotification,
  type NotificationCenterState,
} from "@/lib/notifications/notification-store";
import { NotificationList } from "./NotificationList";

interface NotificationRowProps {
  focused: boolean;
  reducedMotion: boolean;
  notification: AppNotification;
  now: number;
}

const ROW_ACTION_CLASS = cn(
  COARSE_POINTER_COMPACT_ICON_BUTTON_CLASS,
  "inline-flex items-center justify-center text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/notification:opacity-100",
  HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS,
);

function NotificationCopyButton({
  bodyRef,
}: {
  bodyRef: { current: HTMLDivElement | null };
}) {
  const t = useTranslate();
  const { copied, markCopied } = useCopiedFeedback();

  return (
    <button
      type="button"
      aria-label={t("Copy notification")}
      className={ROW_ACTION_CLASS}
      onClick={() => {
        const text = bodyRef.current?.textContent ?? "";
        if (text.length === 0) {
          return;
        }
        void copyToClipboard({ text }).then((success) => {
          if (success) {
            markCopied();
          }
        });
      }}
    >
      <Icon name={copied ? "Check" : "Copy"} className="size-3.5" />
    </button>
  );
}

function NotificationRow({
  focused,
  reducedMotion,
  notification,
  now,
}: NotificationRowProps) {
  const t = useTranslate();
  const language = useLanguage();
  const titleId = useId();
  const rowRef = useRef<HTMLLIElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const { read, tone } = notification;
  const previous = useRef({ read, tone });

  useLayoutEffect(() => {
    const changed =
      previous.current.read !== read || previous.current.tone !== tone;
    previous.current = { read, tone };
    if (!changed || reducedMotion) return;
    const animation = rowRef.current?.animate?.(
      [
        {
          backgroundColor: read
            ? "color-mix(in oklab, var(--success) 22%, transparent)"
            : "var(--state-active)",
        },
        {},
      ],
      { duration: 360, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [read, tone, reducedMotion]);

  function toggleRead() {
    toggleNotificationRead(notification.id);
  }

  useEffect(() => {
    if (!focused) {
      return;
    }
    rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [focused]);

  return (
    <li
      ref={rowRef}
      data-testid="notification-row"
      data-focused={focused}
      data-read={read}
      className={cn(
        "group/notification flex cursor-pointer items-start gap-2 px-3 py-2 hover:bg-state-hover",
        LIST_HOVER_TRANSITION,
        focused && "bg-accent/60",
      )}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          (event.target instanceof Element &&
            event.target.closest(
              'a, button, input, select, textarea, [role="button"], [role="link"], [contenteditable]',
            )) ||
          window.getSelection()?.isCollapsed === false
        ) {
          return;
        }
        toggleRead();
      }}
    >
      <span
        aria-hidden="true"
        className="relative mt-2 flex size-1.5 shrink-0 items-center justify-center"
      >
        <span
          className={cn(
            SIDEBAR_SUCCESS_STATUS_DOT_CLASS,
            "absolute motion-safe:transition-[scale,opacity] motion-safe:duration-200",
            read && "scale-0 opacity-0",
          )}
        />
        <Icon
          name="Check"
          className={cn(
            "absolute size-3.5 text-success-foreground motion-safe:transition-[scale,rotate,opacity] motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.2,0.9,0.3,1.4)]",
            !read && "-rotate-45 scale-0 opacity-0",
          )}
        />
      </span>
      <div
        className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-foreground"
        aria-hidden="true"
      >
        <Icon
          name={iconForTone(tone)}
          className={cn(
            "size-4",
            tone === "loading" && "motion-safe:animate-spin",
          )}
        />
      </div>
      <div ref={bodyRef} className="min-w-0 flex-1">
        <div id={titleId} className="break-words text-sm font-medium leading-5">
          {notification.title}
        </div>
        {notification.description === null ? null : (
          <div className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">
            {notification.description}
          </div>
        )}
        <div className="mt-1 text-xs leading-5 text-muted-foreground">
          {formatRelativeTime({
            timestamp: notification.createdAt,
            now,
            language,
          })}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="grid h-5 place-content-center px-1 py-0 text-muted-foreground after:invisible after:col-start-1 after:row-start-1 after:content-[attr(data-alternate)] motion-reduce:transition-none max-md:pointer-coarse:h-9"
          data-alternate={t(read ? "Mark as read" : "Read")}
          aria-label={t(read ? "Mark unread" : "Mark read")}
          aria-describedby={titleId}
          data-toggle-read=""
          onClick={toggleRead}
        >
          <span className="col-start-1 row-start-1">
            {t(read ? "Read" : "Mark as read")}
          </span>
        </Button>
        <div className="flex items-center gap-0.5">
          <NotificationCopyButton bodyRef={bodyRef} />
          <button
            type="button"
            aria-label={t("Dismiss notification")}
            className={ROW_ACTION_CLASS}
            aria-describedby={titleId}
            onClick={() => dismissNotification(notification.id)}
          >
            <Icon name="X" className="size-3.5" />
          </button>
        </div>
      </div>
    </li>
  );
}

interface HeaderActionProps {
  disabled: boolean;
  icon: IconName;
  label: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

function HeaderAction({ disabled, icon, label, onClick }: HeaderActionProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          className="rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          onClick={onClick}
        >
          <Icon name={icon} className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

const FILTER_CLASS = cn(
  COARSE_POINTER_TOOLBAR_ACTION_BUTTON_CLASS,
  "relative whitespace-nowrap tabular-nums text-muted-foreground data-[state=on]:bg-transparent data-[state=on]:text-foreground motion-reduce:transition-none",
);

interface NotificationFiltersProps {
  filter: NotificationCenterState["filter"];
  activeFilter: RefObject<HTMLButtonElement | null>;
  total: number;
  unread: number;
}

function NotificationFilters({
  filter,
  activeFilter,
  total,
  unread,
}: NotificationFiltersProps) {
  const t = useTranslate();
  const indicator = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const current = activeFilter.current;
    const pill = indicator.current;
    if (!current || !pill || !pill.parentElement) return;
    const read = () => ({
      left: current.offsetLeft,
      width: current.offsetWidth,
    });
    const write = ({ left, width }: ReturnType<typeof read>) => {
      pill.style.transform = `translateX(${left}px)`;
      pill.style.width = `${width}px`;
    };
    write(read());
    return observeSharedResize(
      Array.from(pill.parentElement.querySelectorAll('[role="radio"]')),
      { read, write },
    );
  }, [activeFilter, filter]);

  return (
    <ToggleGroup
      type="single"
      aria-label={t("Filter notifications")}
      value={filter}
      onValueChange={(value) => {
        if (value === "all" || value === "unread") {
          setNotificationFilter(value);
        }
      }}
      className="relative gap-0.5 rounded-md bg-muted/50 p-0.5"
    >
      <span
        ref={indicator}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0.5 left-0 rounded-md bg-state-active motion-safe:transition-[transform,width] motion-safe:duration-200 motion-safe:ease-out"
      />
      <ToggleGroupItem
        ref={filter === "all" ? activeFilter : null}
        value="all"
        className={FILTER_CLASS}
      >
        {t("All")} · {total}
      </ToggleGroupItem>
      <ToggleGroupItem
        ref={filter === "unread" ? activeFilter : null}
        value="unread"
        className={FILTER_CLASS}
      >
        <span aria-live="polite" aria-atomic="true">
          {t("Unread")} · {unread}
        </span>
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

export function NotificationCenter() {
  const t = useTranslate();
  const { open, focusedId, filter } = useNotificationCenterState();
  const notifications = useNotifications();
  const activeFilter = useRef<HTMLButtonElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const unread = notifications.filter((item) => !item.read);
  const visible = filter === "unread" ? unread : notifications;
  const [renderClock, setRenderClock] = useState(() => ({
    open,
    focusedId,
    notifications,
    now: Date.now(),
  }));
  if (
    renderClock.open !== open ||
    renderClock.focusedId !== focusedId ||
    renderClock.notifications !== notifications
  ) {
    setRenderClock(() => ({ open, focusedId, notifications, now: Date.now() }));
  }
  const now = renderClock.now;

  function clear(event: MouseEvent<HTMLButtonElement>, action: () => void) {
    if (event.currentTarget === document.activeElement) {
      activeFilter.current?.focus({ preventScroll: true });
    }
    action();
  }

  useAppCommandHandler("notifications.open", () => {
    toggleNotificationCenter();
    return true;
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    appToast.dismiss();
  }, [open]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          closeNotificationCenter();
        }
      }}
    >
      <PopoverAnchor asChild>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed bottom-4 right-4 size-0"
        />
      </PopoverAnchor>
      <PopoverContent
        dismissOnOutsideInteraction={false}
        side="top"
        align="end"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
        }}
        mobileTitle={t("Notifications")}
        aria-label={t("Notifications")}
        data-testid="notification-center"
        className="flex max-h-[calc(100dvh-2rem)] w-96 max-w-[calc(100vw-2rem)] flex-col p-0 motion-reduce:animate-none!"
        mobileClassName="p-0 motion-reduce:transition-none!"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2">
          <div className="text-sm font-medium leading-5">
            {t("Notifications")}
          </div>
          <TooltipProvider delayDuration={300} disableHoverableContent>
            <div className="flex items-center gap-0.5">
              <HeaderAction
                icon="Trash2"
                label={t("Clear all")}
                disabled={notifications.length === 0}
                onClick={(event) => clear(event, clearNotifications)}
              />
              <HeaderAction
                icon="X"
                label={t("Hide notifications")}
                disabled={false}
                onClick={closeNotificationCenter}
              />
            </div>
          </TooltipProvider>
        </div>
        <div className="flex shrink-0 border-b border-border px-3 pb-2">
          <NotificationFilters
            filter={filter}
            activeFilter={activeFilter}
            total={notifications.length}
            unread={unread.length}
          />
        </div>
        <NotificationList
          open={open}
          filter={filter}
          activeFilter={activeFilter}
          items={visible}
          reducedMotion={reducedMotion}
        >
          {visible.length === 0 ? (
            <li
              role="presentation"
              className="px-3 py-8 text-center text-xs leading-5 text-muted-foreground"
            >
              <span role="status">
                {t(
                  filter === "unread"
                    ? "No unread notifications."
                    : "No notifications yet.",
                )}
              </span>
            </li>
          ) : (
            visible.map((notification) => (
              <NotificationRow
                key={notification.id}
                focused={notification.id === focusedId}
                reducedMotion={reducedMotion}
                notification={notification}
                now={now}
              />
            ))
          )}
        </NotificationList>
        <div className="flex shrink-0 justify-end border-t border-border px-3 py-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={notifications.length === unread.length}
            onClick={(event) => clear(event, clearReadNotifications)}
          >
            {t("Clear read")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
