import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  definePluginApp,
  experimental_copyToClipboard,
  experimental_useUiPreference,
  usePultNavigate,
  useRealtime,
  useRpc,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ResourceRowDetailChevron } from "@/components/ui/resource-list";
import { Switch } from "@/components/ui/switch";
import type {
  AccountSummary,
  AccountPoolConfig,
  AccountPoolConfigSetInput,
  FamilyQuota,
  LimitWindow,
  LimitWindowSlot,
  LoginTarget,
  ModelFamily,
  PoolAvailability,
  PoolProvider,
  PoolStatus,
} from "./src/contracts.js";
import type { accountPoolRpcContract } from "./src/rpc.js";
import type { OAuthLoginStart } from "./src/oauth-login.js";
import type { CodexDeviceLoginStart } from "./src/codex-device-login.js";
import {
  DEFAULT_ACCOUNT_POOL_CONFIG,
  limitWindowSlotSchema,
  modelFamilySchema,
  statusSchema,
} from "./src/contracts.js";
import { blockingResetAt } from "./src/quota.js";
import {
  ACCOUNT_POOL_ACCOUNTS_CHANGED,
  ACCOUNT_POOL_CONFIG_CHANGED,
} from "./src/realtime.js";
import { isNonImeKey } from "@/lib/ime-keyboard";

type DialogState =
  | { kind: "account" | "priority" | "remove"; accountId: string }
  | { kind: "claude-login" | "codex-login"; target: LoginTarget }
  | { kind: "api-key" }
  | null;

const NEW_LOGIN: LoginTarget = { kind: "add", label: null, priority: 100 };

type ConfigField = Exclude<keyof AccountPoolConfig, "parentMode">;

const CONFIG_FIELDS: readonly ConfigField[] = [
  "anthropicUpstreamBaseUrl",
  "codexUpstreamBaseUrl",
  "switchThreshold",
];

const ACCOUNT_ACTIONS = [
  "toggle",
  "priority",
  "refresh",
  "relogin",
  "remove",
] as const;

const PROVIDERS: Array<{
  id: PoolProvider;
  title: string;
  description: string;
}> = [
  {
    id: "claude",
    title: "Claude",
    description:
      "Claude Code threads on every machine route through these accounts.",
  },
  {
    id: "codex",
    title: "Codex",
    description: "Codex threads route through these ChatGPT accounts.",
  },
];
const FAMILY_NAMES: Record<ModelFamily, string> = {
  fable: "Fable",
  sonnet: "Sonnet",
  opus: "Opus",
  haiku: "Haiku",
  other: "Other",
};

function useRussian() {
  return experimental_useUiPreference("appearance.language") === "ru";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function httpUrlError(value: string, ru: boolean): string | null {
  try {
    const protocol = new URL(value).protocol;
    return protocol === "http:" || protocol === "https:"
      ? null
      : ru
        ? "Укажи адрес с http:// или https://."
        : "Must be an HTTP or HTTPS URL.";
  } catch {
    return ru
      ? "Укажи полный адрес с http:// или https://."
      : "Must be a valid URL.";
  }
}

function configDrafts(config: AccountPoolConfig): Record<ConfigField, string> {
  return {
    anthropicUpstreamBaseUrl: config.anthropicUpstreamBaseUrl,
    codexUpstreamBaseUrl: config.codexUpstreamBaseUrl,
    switchThreshold: String(config.switchThreshold),
  };
}
function parentHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

function parentBannerBody(
  parent: NonNullable<PoolStatus["parent"]>,
  ru: boolean,
): string {
  const host = parentHost(parent.baseUrl);
  if (parent.mode !== "proxy") {
    if (ru)
      return (
        "Этот сервер запущен из треда на " +
        host +
        ". Включи настройку, чтобы отправлять запросы Claude и Codex в пул на этом сервере."
      );
    return `This server was started from a thread on ${host}. Turn this on to send Claude and Codex requests to its pool instead of using the accounts below.`;
  }
  const served = PROVIDERS.filter(
    (provider) => parent.availability[provider.id],
  ).map((provider) => provider.title);
  if (served.length === 0) {
    if (ru)
      return (
        "На " +
        host +
        " нет доступных аккаунтов. Провайдеры используют свои данные для входа."
      );
    return `${host} has no accounts available right now, so nothing is being sent there. Requests fall back to each provider's own credentials.`;
  }
  const missing = PROVIDERS.filter(
    (provider) => !parent.availability[provider.id],
  ).map((provider) => provider.title);
  if (ru)
    return (
      "Запросы " +
      served.join(" и ") +
      " поступают в пул на " +
      host +
      ". " +
      (missing.length
        ? "Для " +
          missing.join(" и ") +
          " там нет аккаунтов. Провайдер использует свои данные для входа."
        : "Локальные аккаунты не используются.")
    );
  const routed = `${served.join(" and ")} requests are sent to the pool on ${host}.`;
  return missing.length === 0
    ? `${routed} Accounts on this server are not used while this is on.`
    : `${routed} ${missing.join(" and ")} has no accounts there, so those requests fall back to their own credentials.`;
}
function percent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}
function relative(timestamp: number, ru: boolean): string {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (ru) {
    const time = new Intl.RelativeTimeFormat("ru");
    if (minutes < 1) return "только что";
    if (minutes < 60) return time.format(-minutes, "minute");
    const hours = Math.round(minutes / 60);
    return hours < 24
      ? time.format(-hours, "hour")
      : time.format(-Math.round(hours / 24), "day");
  }
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}
function windowLabels(window: LimitWindow, ru: boolean) {
  const minutes = window.windowMinutes;
  if (minutes === null) {
    const first = window.slot === "primary";
    return {
      short: (ru ? "ЛИМИТ" : "LIMIT") + (first ? "" : " 2"),
      long: ru
        ? first
          ? "Лимит"
          : "Дополнительный лимит"
        : first
          ? "Usage limit"
          : "Secondary limit",
    };
  }
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return {
      short: days + (ru ? " д" : "D"),
      long:
        days === 7
          ? ru
            ? "За неделю"
            : "Weekly"
          : days + (ru ? " дн." : " day"),
    };
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return {
      short: hours + (ru ? " ч" : "H"),
      long: hours + (ru ? " ч" : " hour"),
    };
  }
  return {
    short: minutes + (ru ? " м" : "M"),
    long: minutes + (ru ? " мин" : " minute"),
  };
}
function resetLabel(timestamp: number | null, ru = false): string {
  if (timestamp === null) return "";
  const minutes = Math.max(1, Math.round((timestamp - Date.now()) / 60_000));
  if (ru) {
    if (minutes < 60) return "сброс через " + minutes + " мин";
    if (minutes < 1440)
      return (
        "сброс через " +
        Math.floor(minutes / 60) +
        " ч " +
        (minutes % 60) +
        " мин"
      );
    return (
      "сброс " +
      new Intl.DateTimeFormat("ru", { month: "short", day: "numeric" }).format(
        timestamp,
      )
    );
  }
  if (minutes < 1_440)
    return `resets in ${minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`}`;
  return `resets ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(timestamp)}`;
}
const STATUS_CACHE_KEY = "account-pool:status";

function readCachedStatus(): PoolStatus | null {
  try {
    const raw = window.localStorage.getItem(STATUS_CACHE_KEY);
    if (raw === null) return null;
    const parsed = statusSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeCachedStatus(status: PoolStatus): void {
  try {
    window.localStorage.setItem(STATUS_CACHE_KEY, JSON.stringify(status));
  } catch {
    return;
  }
}

function statusPresentation(
  account: AccountSummary,
  ru: boolean,
): {
  label: string;
  dot: string;
} {
  if (account.status === "held")
    return {
      label: ru
        ? "На паузе" +
          (account.heldUntil === null
            ? ""
            : " · повтор в " +
              new Intl.DateTimeFormat("ru", {
                hour: "2-digit",
                minute: "2-digit",
              }).format(account.heldUntil))
        : `Held${account.heldUntil === null ? "" : ` · retry at ${new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(account.heldUntil)}`}`,
      dot: "bg-warning",
    };
  if (account.status === "exhausted") {
    const resetAt = blockingResetAt(account, null, Date.now());
    return {
      label: ru
        ? "Лимит исчерпан" +
          (resetAt === null ? "" : " · " + resetLabel(resetAt, ru))
        : `Exhausted${resetAt === null ? "" : ` · ${resetLabel(resetAt)}`}`,
      dot: "bg-destructive",
    };
  }
  if (account.status === "error")
    return { label: ru ? "Ошибка" : "Error", dot: "bg-destructive" };
  if (account.status === "disabled")
    return { label: ru ? "Выключен" : "Disabled", dot: "bg-muted-foreground" };
  return { label: ru ? "Готов" : "Ready", dot: "bg-success" };
}
function tier(account: AccountSummary): string {
  return (
    account.subscriptionType ??
    (account.kind === "api-key" ? "API key" : "OAuth")
  );
}
function secondaryEmail(account: AccountSummary): string | null {
  return account.email === null || account.email === account.label
    ? null
    : account.email;
}
function SettingsBadge({ children }: { children: ReactNode }) {
  return (
    <span className="max-w-full wrap-anywhere rounded-sm bg-muted px-1.5 py-0.5 text-2xs leading-none text-subtle-foreground">
      {children}
    </span>
  );
}

function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="@container/pool-section space-y-3">
      <div className="flex flex-col gap-3 @min-[36rem]/pool-section:flex-row @min-[36rem]/pool-section:items-start @min-[36rem]/pool-section:justify-between @min-[36rem]/pool-section:gap-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          <p className="mt-0.5 text-xs leading-snug text-subtle-foreground">
            {description}
          </p>
        </div>
        <div className="shrink-0 self-start">{action}</div>
      </div>
      <div className="border-t border-border">{children}</div>
    </section>
  );
}

type QuotaSlot = {
  key: string;
  label: string;
  utilization: number | null;
  status: string | null;
};

const CLAUDE_WINDOW_LABELS = {
  primary: { short: "5H", long: "5 hour" },
  secondary: { short: "7D", long: "7 day" },
} as const satisfies Record<LimitWindowSlot, { short: string; long: string }>;

type DisplayWindow = {
  key: string;
  short: string;
  long: string;
  quota: FamilyQuota | null;
};

function displayWindows(account: AccountSummary, ru: boolean): DisplayWindow[] {
  if (account.provider === "codex")
    return account.limitWindows.map((window) => ({
      key: window.slot,
      ...windowLabels(window, ru),
      quota: window,
    }));
  const observed =
    account.limitWindows.length === 0
      ? limitWindowSlotSchema.options.map((slot) => ({ slot, quota: null }))
      : account.limitWindows.map((window) => ({
          slot: window.slot,
          quota: window,
        }));
  return observed.map(({ slot, quota }) => ({
    key: slot,
    ...(ru
      ? slot === "primary"
        ? { short: "5 ч", long: "5 ч" }
        : { short: "7 д", long: "7 дн." }
      : CLAUDE_WINDOW_LABELS[slot]),
    quota,
  }));
}

function quotaSlots(account: AccountSummary, ru: boolean): QuotaSlot[] {
  const windows = displayWindows(account, ru).map((window) => ({
    key: window.key,
    label: window.short,
    utilization: window.quota?.utilization ?? null,
    status: window.quota?.status ?? null,
  }));
  if (account.provider === "codex")
    return windows.length === 0
      ? [
          {
            key: "primary",
            label: ru ? "ЛИМИТ" : "LIMIT",
            utilization: null,
            status: null,
          },
        ]
      : windows;
  return [
    ...windows,
    {
      key: "fable",
      label: "FABLE",
      utilization: account.familyWeekly.fable?.utilization ?? null,
      status: account.familyWeekly.fable?.status ?? null,
    },
  ];
}

function quotaToneClass(slot: QuotaSlot, threshold: number): string {
  if (
    slot.status?.toLowerCase() === "rejected" ||
    (slot.utilization !== null && slot.utilization >= 1)
  )
    return "text-destructive-text";
  if (slot.utilization !== null && slot.utilization >= threshold - 0.1)
    return "text-warning-text";
  return slot.utilization === null
    ? "text-subtle-foreground"
    : "text-foreground";
}

function QuotaValue({
  slot,
  threshold,
  refreshing,
}: {
  slot: QuotaSlot;
  threshold: number;
  refreshing: boolean;
}) {
  return (
    <div
      className={cn(
        "w-16 text-left tabular-nums transition-opacity @min-[32rem]/account-row:text-right",
        refreshing && "opacity-50",
      )}
    >
      <div className="text-2xs uppercase tracking-wide text-subtle-foreground">
        {slot.label}
      </div>
      <div
        className={cn("text-xs font-semibold", quotaToneClass(slot, threshold))}
      >
        {percent(slot.utilization)}
      </div>
    </div>
  );
}

const restrictAccountDragToVerticalAxis: Modifier = ({ transform }) => ({
  ...transform,
  x: 0,
});
const accountDragModifiers: Modifier[] = [restrictAccountDragToVerticalAxis];

function AccountRow({
  account,
  threshold,
  pending,
  refreshing,
  onAction,
  onOpen,
  reorderDisabled,
}: {
  account: AccountSummary;
  threshold: number;
  pending: boolean;
  refreshing: boolean;
  onAction: (action: (typeof ACCOUNT_ACTIONS)[number]) => void;
  onOpen: () => void;
  reorderDisabled: boolean;
}) {
  const ru = useRussian();
  const status = statusPresentation(account, ru);
  const slots = quotaSlots(account, ru);
  const email = secondaryEmail(account);
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: account.id, disabled: pending || reorderDisabled });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "@container/account-row flex items-center gap-3 text-sm motion-reduce:transition-none!",
        isDragging && "relative z-10 rounded-md bg-card opacity-90 shadow-lift",
      )}
    >
      <Button
        ref={setActivatorNodeRef}
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 shrink-0 touch-none text-muted-foreground enabled:cursor-grab enabled:active:cursor-grabbing"
        disabled={pending || reorderDisabled}
        aria-label={
          ru
            ? "Изменить порядок · " + account.label
            : `Reorder ${account.label}`
        }
        {...attributes}
        {...listeners}
      >
        <Icon name="DragDropVertical" aria-hidden="true" />
      </Button>
      <div
        className={cn(
          "group relative -mx-2 flex min-w-0 flex-1 select-none items-center gap-2 rounded-md px-2 py-2.5 transition-colors hover:bg-state-hover focus-within:bg-state-hover",
        )}
      >
        <button
          type="button"
          className="grid min-w-0 flex-1 grid-cols-1 items-center gap-y-1.5 rounded-md text-left outline-none after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:ring-2 focus-visible:ring-ring @min-[32rem]/account-row:grid-cols-[minmax(0,1fr)_auto] @min-[32rem]/account-row:gap-y-0"
          aria-label={ru ? "Открыть " + account.label : `Open ${account.label}`}
          onClick={onOpen}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "min-w-0 wrap-anywhere text-sm font-medium",
                  account.enabled
                    ? "text-foreground"
                    : "text-subtle-foreground",
                )}
              >
                {account.label}
              </span>
              {email === null ? null : (
                <span className="min-w-0 wrap-anywhere text-xs text-subtle-foreground">
                  {email}
                </span>
              )}
              <SettingsBadge>{tier(account)}</SettingsBadge>
              {account.extraUsage?.status === "allowed" ? (
                <SettingsBadge>
                  {ru ? "Доступен расход сверх квоты" : "Extra usage available"}
                </SettingsBadge>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-subtle-foreground">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span
                  className={cn("size-1.5 shrink-0 rounded-full", status.dot)}
                />
                {status.label}
              </span>
              {account.lastUsedAt === null ? null : (
                <span>
                  {ru ? "Использован " : "used "}
                  {relative(account.lastUsedAt, ru)}
                </span>
              )}
              {refreshing ? (
                <span>{ru ? "обновляем квоты…" : "refreshing usage…"}</span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 @min-[32rem]/account-row:flex-nowrap @min-[32rem]/account-row:gap-1">
            {slots.map((slot) => (
              <QuotaValue
                key={slot.key}
                slot={slot}
                threshold={threshold}
                refreshing={refreshing}
              />
            ))}
          </div>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative h-7 w-7 shrink-0 data-[state=open]:bg-state-active"
              aria-label={
                ru ? "Действия · " + account.label : `${account.label} actions`
              }
            >
              <Icon name="MoreHorizontal" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem
              disabled={pending}
              onSelect={() => onAction("toggle")}
            >
              <Icon name={account.enabled ? "Circle" : "CircleCheck"} />
              {account.enabled
                ? ru
                  ? "Выключить"
                  : "Disable"
                : ru
                  ? "Включить"
                  : "Enable"}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={pending}
              onSelect={() => onAction("priority")}
            >
              <Icon name="ListView" />
              {ru ? "Изменить приоритет…" : "Set priority…"}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={pending}
              onSelect={() => onAction("refresh")}
            >
              <Icon name="RotateCcw" />
              {ru ? "Обновить квоты" : "Refresh usage"}
            </DropdownMenuItem>
            {account.kind === "oauth" ? (
              <DropdownMenuItem
                disabled={pending}
                onSelect={() => onAction("relogin")}
              >
                <Icon name="UserRound" />
                {ru ? "Войти снова…" : "Sign in again…"}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={pending}
              onSelect={() => onAction("remove")}
            >
              <Icon name="Trash2" />
              {ru ? "Удалить" : "Remove"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          aria-label={
            ru
              ? "Сведения об аккаунте " + account.label
              : `Open ${account.label} details`
          }
          className="relative flex size-6 shrink-0 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onOpen}
        >
          <ResourceRowDetailChevron />
        </button>
      </div>
    </div>
  );
}

function AddAccountMenu({
  provider,
  onChoose,
}: {
  provider: PoolProvider;
  onChoose: (choice: "login" | "api-key") => void;
}) {
  const ru = useRussian();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline">
          <Icon name="Plus" className="size-3.5" />
          {ru ? "Добавить аккаунт" : "Add account"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem
          className="items-start py-2"
          onSelect={() => onChoose("login")}
        >
          <Icon name="UserRound" className="mt-0.5" />
          <span>
            <span className="block">
              {ru ? "Войти в " : "Sign in to "}
              {provider === "claude" ? "Claude" : "Codex"}
            </span>
            <span className="block text-xs text-muted-foreground">
              {provider === "claude"
                ? ru
                  ? "Получи код на claude.ai и вставь его здесь"
                  : "Opens claude.ai, paste the code back"
                : ru
                  ? "Вход в ChatGPT по коду устройства"
                  : "Opens ChatGPT with a device code"}
            </span>
          </span>
        </DropdownMenuItem>
        {provider === "claude" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="items-start py-2"
              onSelect={() => onChoose("api-key")}
            >
              <Icon name="Lock" className="mt-0.5" />
              <span>
                <span className="block">
                  {ru ? "Добавить API-ключ…" : "Add API key…"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {ru
                    ? "Резервный доступ с оплатой за использование"
                    : "Metered fallback, never routes first"}
                </span>
              </span>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StepIndicator({ step }: { step: 1 | 2 | 3 }) {
  const ru = useRussian();
  return (
    <div
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={3}
      aria-valuenow={step}
      className="flex gap-1.5"
      aria-label={ru ? "Шаг входа" : "Sign-in step"}
    >
      {[1, 2, 3].map((value) => (
        <span
          key={value}
          className={cn(
            "h-1 flex-1 rounded-full",
            value <= step ? "bg-primary" : "bg-muted",
          )}
        />
      ))}
    </div>
  );
}
function QuotaDetail({
  label,
  quota,
  threshold,
}: {
  label: string;
  quota: FamilyQuota | null;
  threshold: number;
}) {
  const ru = useRussian();
  const utilization = quota?.utilization ?? null;
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 text-sm">
      <div className="text-muted-foreground">{label}</div>
      <div className="min-w-0">
        <div className="mb-1 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full",
              utilization !== null && utilization >= 1
                ? "bg-destructive"
                : utilization !== null && utilization >= threshold - 0.1
                  ? "bg-warning"
                  : "bg-primary",
            )}
            style={{
              width: `${Math.min(100, Math.max(0, (utilization ?? 0) * 100))}%`,
            }}
          />
        </div>
        <div className="text-xs tabular-nums text-muted-foreground">
          {percent(utilization)}
          {quota?.resetAt === null || quota === null
            ? ""
            : ` · ${resetLabel(quota.resetAt, ru)}`}{" "}
          {ru
            ? "· другие аккаунты имеют приоритет при расходе от "
            : "· other accounts preferred from "}
          {Math.round(threshold * 100)}%
        </div>
      </div>
    </div>
  );
}

type CopyState = "idle" | "copied" | "manual";

function useCopyToClipboard(text: string, selectFallback: () => void) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );
  const copy = useCallback(() => {
    void experimental_copyToClipboard({ text })
      .catch(() => false)
      .then((copied) => {
        if (!copied) {
          selectFallback();
          setCopyState("manual");
          return;
        }
        setCopyState("copied");
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopyState("idle"), 1500);
      });
  }, [text, selectFallback]);

  return { copyState, copy };
}

function UserCodeBlock({ userCode }: { userCode: string }) {
  const ru = useRussian();
  const codeRef = useRef<HTMLSpanElement>(null);
  const selectCode = useCallback(() => {
    const element = codeRef.current;
    if (element === null) return;
    const selection = window.getSelection();
    if (selection === null) return;
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
  }, []);
  const { copyState, copy } = useCopyToClipboard(userCode, selectCode);

  return (
    <div className="rounded-lg bg-surface-recessed p-4">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span
          ref={codeRef}
          className="min-w-0 select-all wrap-anywhere text-center font-mono text-base font-semibold tracking-widest"
          aria-label={ru ? "Код входа в Codex" : "Codex user code"}
        >
          {userCode}
        </span>
        <Button
          type="button"
          variant="ghost"
          aria-label={
            ru ? "Скопировать код входа в Codex" : "Copy Codex sign-in code"
          }
          className="size-9 shrink-0 text-muted-foreground hover:text-foreground max-sm:pointer-coarse:size-11"
          onClick={copy}
        >
          <Icon name={copyState === "copied" ? "Check" : "Copy"} />
        </Button>
      </div>
      <span
        aria-live="polite"
        className={
          copyState === "manual"
            ? "mt-1 block text-xs text-muted-foreground"
            : "sr-only"
        }
      >
        {copyState === "copied"
          ? ru
            ? "Код входа скопирован"
            : "Sign-in code copied"
          : copyState === "manual"
            ? ru
              ? "Браузер заблокировал копирование. Скопируй выделенный код вручную."
              : "Your browser blocked copying. The code is selected; copy it manually."
            : ""}
      </span>
    </div>
  );
}

function AuthorizationUrlRow({
  name,
  url,
  openUrl,
}: {
  name: string;
  url: string;
  openUrl: (url: string) => boolean;
}) {
  const ru = useRussian();
  const inputRef = useRef<HTMLInputElement>(null);
  const selectUrl = useCallback(() => {
    inputRef.current?.select();
  }, []);
  const { copyState, copy } = useCopyToClipboard(url, selectUrl);

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Input
          className="min-w-0 flex-auto basis-40"
          ref={inputRef}
          readOnly
          value={url}
          aria-label={
            ru ? "Ссылка для входа в " + name : `${name} authorization URL`
          }
        />
        <Button
          variant="outline"
          className="shrink-0"
          aria-label={
            ru
              ? "Скопировать ссылку для входа в " + name
              : `Copy ${name} authorization URL`
          }
          onClick={copy}
        >
          {ru
            ? copyState === "copied"
              ? "Скопировано"
              : "Скопировать"
            : copyState === "copied"
              ? "Copied"
              : "Copy"}
        </Button>
        <Button className="shrink-0" onClick={() => openUrl(url)}>
          {ru ? "Открыть" : "Open"}
        </Button>
      </div>
      <span
        aria-live="polite"
        className={
          copyState === "manual"
            ? "mt-1 block text-xs text-muted-foreground"
            : "sr-only"
        }
      >
        {copyState === "copied"
          ? ru
            ? "Ссылка для входа скопирована"
            : "Authorization URL copied"
          : copyState === "manual"
            ? ru
              ? "Браузер заблокировал копирование. Скопируй выделенную ссылку вручную."
              : "Your browser blocked copying. The URL is selected; copy it manually."
            : ""}
      </span>
    </div>
  );
}

function DialogFrame({
  title,
  children,
  footer,
  error,
  className,
}: {
  title: string;
  children: ReactNode;
  footer: ReactNode;
  error?: string | null;
  className?: string;
}) {
  const ru = useRussian();
  return (
    <DialogContent
      hideCloseButton
      className={cn(
        "max-h-[85vh] grid-rows-[auto_minmax(0,1fr)_auto]",
        className,
      )}
    >
      <DialogHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <DialogTitle className="min-w-0 wrap-anywhere">{title}</DialogTitle>
        <DialogClose className="-mr-1 shrink-0 cursor-pointer rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2">
          <Icon name="X" className="size-4" />
          <span className="sr-only">{ru ? "Закрыть" : "Close"}</span>
        </DialogClose>
      </DialogHeader>
      <div className="-mx-1 min-h-0 min-w-0 space-y-5 overflow-y-auto overscroll-contain p-1 wrap-anywhere">
        {children}
        {error && (
          <p role="alert" className="text-sm text-destructive-text">
            {error}
          </p>
        )}
      </div>
      {footer === null ? null : (
        <DialogFooter className="flex-row flex-wrap items-center gap-2 sm:space-x-0">
          {footer}
        </DialogFooter>
      )}
    </DialogContent>
  );
}

function LoadError({
  message,
  retry,
}: {
  message: string;
  retry: () => Promise<void>;
}) {
  const ru = useRussian();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 wrap-anywhere rounded-md bg-surface-destructive px-3 py-2 text-sm text-destructive-text"
    >
      {message}
      <Button size="sm" variant="outline" onClick={() => void retry()}>
        {ru ? "Повторить" : "Retry"}
      </Button>
    </div>
  );
}

function ConfigFieldRow({
  label,
  description,
  error,
  numeric,
  value,
  disabled,
  saving,
  onChange,
  onSave,
}: {
  label: string;
  description: string;
  error: string | null;
  numeric: boolean;
  value: string;
  disabled: boolean;
  saving: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
}) {
  const id = useId();
  const hintId = id + "-hint";
  const errorId = id + "-error";
  return (
    <div className="flex flex-col gap-2 py-2.5 @min-[36rem]/advanced:flex-row @min-[36rem]/advanced:items-start @min-[36rem]/advanced:justify-between @min-[36rem]/advanced:gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm text-foreground">
          {label}
        </label>
        <div id={hintId} className="mt-0.5 text-xs text-muted-foreground">
          {description}
        </div>
      </div>
      <div className="min-w-0 @min-[36rem]/advanced:w-80 @min-[36rem]/advanced:max-w-1/2 @min-[36rem]/advanced:shrink-0">
        <Input
          id={id}
          {...(numeric
            ? { type: "number", min: "0", max: "1", step: "any" }
            : { type: "url" })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? hintId + " " + errorId : hintId}
          disabled={disabled}
          readOnly={saving}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onSave}
          onKeyDown={(event) => {
            if (isNonImeKey(event, "Enter")) {
              event.preventDefault();
              onSave();
            }
          }}
        />
        {error && (
          <p
            id={errorId}
            className="mt-1 wrap-anywhere text-xs text-destructive-text"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function AccountPoolSettings() {
  const ru = useRussian();
  const rpc = useRpc<typeof accountPoolRpcContract>();
  const [statusError, setStatusError] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const priorityInput = useRef<HTMLInputElement>(null);
  const priorityErrorId = useId();
  const [priorityInvalid, setPriorityInvalid] = useState(false);
  const navigate = usePultNavigate();
  const [status, setStatus] = useState<PoolStatus | null>(readCachedStatus);
  const [statusIsCached, setStatusIsCached] = useState(status !== null);
  const [config, setConfig] = useState<AccountPoolConfig | null>(null);
  const [drafts, setDrafts] = useState<Record<ConfigField, string>>({
    anthropicUpstreamBaseUrl: "",
    codexUpstreamBaseUrl: "",
    switchThreshold: "",
  });
  const [configErrors, setConfigErrors] = useState<
    Record<ConfigField, string | null>
  >({
    anthropicUpstreamBaseUrl: null,
    codexUpstreamBaseUrl: null,
    switchThreshold: null,
  });
  const [dialog, setDialog] = useState<DialogState>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ReadonlyMap<string, boolean | null>>(
    () => new Map(),
  );
  const configSaving = CONFIG_FIELDS.some((field) =>
    pending.has(`config-${field}`),
  );
  const [optimisticOrder, setOptimisticOrder] = useState<{
    provider: PoolProvider;
    ids: string[];
  } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const [loginStep, setLoginStep] = useState<OAuthLoginStart | null>(null);
  const [codexStep, setCodexStep] = useState<CodexDeviceLoginStart | null>(
    null,
  );
  const [loginDone, setLoginDone] = useState<string | null>(null);
  const [pastedCode, setPastedCode] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [priority, setPriority] = useState("100");
  const [countdown, setCountdown] = useState(0);
  const mounted = useRef(true);
  const threshold =
    config?.switchThreshold ?? DEFAULT_ACCOUNT_POOL_CONFIG.switchThreshold;
  const previousConfig = useRef<AccountPoolConfig | null>(null);
  const applyConfig = useCallback(
    (next: AccountPoolConfig, savedField?: ConfigField) => {
      const previous = previousConfig.current;
      previousConfig.current = next;
      setConfig(next);
      setDrafts((current) => {
        const updated = configDrafts(next);
        if (previous) {
          const original = configDrafts(previous);
          for (const key of CONFIG_FIELDS) {
            if (key !== savedField && current[key] !== original[key])
              updated[key] = current[key];
          }
        }
        return updated;
      });
    },
    [],
  );
  const refresh = useCallback(
    () =>
      rpc.call("status.get", null).then(
        (next) => {
          if (!mounted.current) return;
          writeCachedStatus(next);
          setStatus(next);
          setStatusIsCached(false);
          setStatusError(null);
        },
        (loadError: unknown) => {
          if (mounted.current) setStatusError(errorText(loadError));
        },
      ),
    [rpc],
  );
  const refreshConfig = useCallback(
    () =>
      rpc.call("config.get", null).then(
        (next) => {
          if (!mounted.current) return;
          applyConfig(next);
          setConfigError(null);
        },
        (loadError: unknown) => {
          if (mounted.current) setConfigError(errorText(loadError));
        },
      ),
    [applyConfig, rpc],
  );
  useEffect(() => {
    mounted.current = true;
    void refresh();
    void refreshConfig();
    return () => {
      mounted.current = false;
    };
  }, [refresh, refreshConfig]);
  useRealtime(ACCOUNT_POOL_ACCOUNTS_CHANGED, () => {
    void refresh();
  });
  useRealtime(ACCOUNT_POOL_CONFIG_CHANGED, () => {
    void refreshConfig();
  });
  useEffect(() => {
    if (codexStep === null || loginDone !== null || error) return;
    const update = () =>
      setCountdown(
        Math.max(0, Math.ceil((codexStep.expiresAt - Date.now()) / 1_000)),
      );
    update();
    const interval = window.setInterval(update, 1_000);
    return () => window.clearInterval(interval);
  }, [codexStep, loginDone, error]);
  useEffect(() => {
    if (codexStep === null || loginDone !== null) return;
    const polling: {
      cancelled: boolean;
      timer?: ReturnType<typeof setTimeout>;
    } = { cancelled: false };
    const poll = async () => {
      try {
        const result = await rpc.call("codexLogin.poll", {
          sessionId: codexStep.sessionId,
        });
        if (polling.cancelled) return;
        if (result.status === "complete") {
          setLoginDone(result.account.label);
          setCodexStep(null);
          await refresh();
        } else if (result.status === "error") {
          setCodexStep(null);
          setError(result.message);
        } else
          polling.timer = setTimeout(() => void poll(), codexStep.intervalMs);
      } catch (pollError) {
        if (!polling.cancelled) {
          setError(errorText(pollError));
        }
      }
    };
    polling.timer = setTimeout(() => void poll(), codexStep.intervalMs);
    return () => {
      polling.cancelled = true;
      clearTimeout(polling.timer);
    };
  }, [codexStep, loginDone, refresh, rpc]);
  const accounts = status?.accounts ?? [];
  const loginTarget =
    dialog?.kind === "claude-login" || dialog?.kind === "codex-login"
      ? dialog.target
      : null;
  const reloginId =
    loginTarget?.kind === "relogin" ? loginTarget.accountId : null;
  const reloginAccount =
    accounts.find((account) => account.id === reloginId) ?? null;
  const selectedAccount =
    dialog?.kind === "account" ||
    dialog?.kind === "priority" ||
    dialog?.kind === "remove"
      ? (accounts.find((account) => account.id === dialog.accountId) ?? null)
      : null;
  function markPending(key: string, target: boolean | null): void {
    setPending((current) => new Map(current).set(key, target));
  }
  function clearPending(key: string): void {
    setPending((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }
  async function run(
    key: string,
    action: () => Promise<void>,
    target: boolean | null = null,
  ): Promise<void> {
    if (pending.has(key)) return;
    markPending(key, target);
    setError(null);
    try {
      await action();
      await refresh();
    } catch (actionError) {
      setError(errorText(actionError));
    } finally {
      clearPending(key);
    }
  }
  function switchValue(key: string, stored: boolean): boolean {
    return pending.get(key) ?? stored;
  }
  function accountPending(accountId: string): boolean {
    return ACCOUNT_ACTIONS.some((action) =>
      pending.has(`${action}-${accountId}`),
    );
  }
  function updateConfigDraft(field: ConfigField, value: string): void {
    setDrafts((current) => ({ ...current, [field]: value }));
    setConfigErrors((current) => ({ ...current, [field]: null }));
  }
  async function saveConfigField(field: ConfigField): Promise<void> {
    if (config === null || configSaving) return;
    let update: AccountPoolConfigSetInput;
    if (field === "switchThreshold") {
      const raw = drafts.switchThreshold.trim();
      const value = Number(raw);
      if (
        raw.length === 0 ||
        !Number.isFinite(value) ||
        value <= 0 ||
        value > 1
      ) {
        setConfigErrors((current) => ({
          ...current,
          switchThreshold: ru
            ? "Укажи число больше 0 и не больше 1."
            : "Must be greater than 0 and at most 1.",
        }));
        return;
      }
      if (value === config.switchThreshold) return;
      update = { switchThreshold: value };
    } else {
      const value = drafts[field].trim();
      const validationError = httpUrlError(value, ru);
      if (validationError !== null) {
        setConfigErrors((current) => ({
          ...current,
          [field]: validationError,
        }));
        return;
      }
      if (value === config[field]) return;
      update =
        field === "anthropicUpstreamBaseUrl"
          ? { anthropicUpstreamBaseUrl: value }
          : { codexUpstreamBaseUrl: value };
    }
    markPending(`config-${field}`, null);
    setConfigErrors((current) => ({ ...current, [field]: null }));
    try {
      applyConfig(await rpc.call("config.set", update), field);
    } catch (saveError) {
      setConfigErrors((current) => ({
        ...current,
        [field]:
          errorText(saveError) +
          (ru ? " Для повтора нажми Enter." : " Press Enter to retry."),
      }));
    } finally {
      clearPending(`config-${field}`);
    }
  }
  async function startClaude(target: LoginTarget): Promise<void> {
    setLoginStep(null);
    setDialog({ kind: "claude-login", target });
    setLoginDone(null);
    await run("claude-login", async () => {
      const started = await rpc.call("login.start", target);
      setLoginStep(started);
      setPastedCode("");
    });
  }
  async function startCodex(target: LoginTarget): Promise<void> {
    if (codexStep)
      void rpc
        .call("codexLogin.cancel", { sessionId: codexStep.sessionId })
        .catch(() => {});
    setCodexStep(null);
    setDialog({ kind: "codex-login", target });
    setLoginDone(null);
    await run("codex-login", async () => {
      setCodexStep(await rpc.call("codexLogin.start", target));
    });
  }
  async function startLogin(
    provider: PoolProvider,
    target: LoginTarget,
  ): Promise<void> {
    if (provider === "claude") await startClaude(target);
    else await startCodex(target);
  }
  async function chooseAdd(
    provider: PoolProvider,
    choice: "login" | "api-key",
  ): Promise<void> {
    if (choice === "login") {
      await startLogin(provider, NEW_LOGIN);
      return;
    }
    setError(null);
    setDialog({ kind: "api-key" });
  }
  async function accountAction(
    account: AccountSummary,
    action: (typeof ACCOUNT_ACTIONS)[number],
  ): Promise<void> {
    setError(null);
    if (action === "priority") {
      setPriorityInvalid(false);
      setPriority(String(account.priority));
      setDialog({ kind: "priority", accountId: account.id });
      return;
    }
    if (action === "remove") {
      setDialog({ kind: "remove", accountId: account.id });
      return;
    }
    if (action === "relogin") {
      await startLogin(account.provider, {
        kind: "relogin",
        accountId: account.id,
      });
      return;
    }
    await run(`${action}-${account.id}`, async () => {
      if (action === "toggle")
        await rpc.call(account.enabled ? "account.disable" : "account.enable", {
          id: account.id,
        });
      if (action === "refresh")
        await rpc.call("account.refreshUsage", { accountId: account.id });
    });
  }
  async function reorderAccounts(
    provider: PoolProvider,
    event: DragEndEvent,
  ): Promise<void> {
    if (pending.has(`order-${provider}`) || event.over === null) return;
    const ids = accounts
      .filter((account) => account.provider === provider)
      .map((account) => account.id);
    const from = ids.findIndex((id) => id === event.active.id);
    const to = ids.findIndex((id) => id === event.over?.id);
    if (from < 0 || to < 0 || from === to) return;
    const accountIds = arrayMove(ids, from, to);
    setOptimisticOrder({ provider, ids: accountIds });
    try {
      await run(`order-${provider}`, async () => {
        await rpc.call("account.reorder", { provider, accountIds });
      });
    } finally {
      setOptimisticOrder(null);
    }
  }
  function closeDialog(): void {
    if (dialog?.kind === "codex-login" && codexStep !== null)
      void rpc
        .call("codexLogin.cancel", { sessionId: codexStep.sessionId })
        .catch(() => {});
    setDialog(null);
    setApiKey("");
    setPastedCode("");
    setLoginStep(null);
    setCodexStep(null);
    setLoginDone(null);
    setError(null);
  }
  function savePriority() {
    if (!selectedAccount) return;
    const value = Number(priority);
    if (priority.trim() === "" || !Number.isSafeInteger(value)) {
      setPriorityInvalid(true);
      priorityInput.current?.focus();
      return;
    }
    void run("priority-" + selectedAccount.id, async () => {
      await rpc.call("account.setPriority", {
        accountId: selectedAccount.id,
        priority: value,
      });
      setDialog(null);
    });
  }
  const hubHosts =
    status?.hosts.map((host) => host.hostName ?? host.hostId).join(", ") ||
    (ru ? "нет машин" : "no machines");
  const configFields: Record<ConfigField, [string, string]> = {
    anthropicUpstreamBaseUrl: ru
      ? ["Базовый URL Anthropic", "Адрес для тестовых запросов к Anthropic."]
      : ["Anthropic upstream base URL", "QA override for Anthropic traffic."],
    codexUpstreamBaseUrl: ru
      ? ["Базовый URL Codex", "Адрес для тестовых запросов к ChatGPT Codex."]
      : ["Codex upstream base URL", "QA override for ChatGPT Codex traffic."],
    switchThreshold: ru
      ? [
          "Порог переключения аккаунтов",
          "Пул предпочитает аккаунты с расходом ниже порога. Выше порога аккаунт работает, пока провайдер принимает запросы.",
        ]
      : [
          "Quota switch threshold",
          "Prefer accounts below this quota fraction. Accounts above it still serve while the provider accepts them.",
        ],
  };
  const parent = status?.parent ?? null;
  const proxying = parent !== null && parent.mode === "proxy";
  return (
    <div className="w-full space-y-6">
      {parent === null ? null : (
        <div className="rounded-lg border border-border px-4 py-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">
                {proxying
                  ? ru
                    ? "Подключён родительский пул аккаунтов"
                    : "Using the parent Account Pooler"
                  : ru
                    ? "Доступен родительский пул аккаунтов"
                    : "Parent Account Pooler available"}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {parentBannerBody(parent, ru)}
              </p>
            </div>
            <Switch
              checked={switchValue("parent-mode", proxying)}
              aria-label={
                ru
                  ? "Использовать родительский пул аккаунтов"
                  : "Use the parent Account Pooler"
              }
              onCheckedChange={(enabled) =>
                void run(
                  "parent-mode",
                  async () => {
                    await rpc.call("config.set", {
                      parentMode: enabled ? "proxy" : "isolate",
                    });
                  },
                  enabled,
                )
              }
            />
          </div>
        </div>
      )}
      {statusError && (
        <LoadError
          message={
            (ru
              ? "Не удалось загрузить состояние пула. "
              : "Couldn’t load the pool status. ") + statusError
          }
          retry={refresh}
        />
      )}
      {configError && (
        <LoadError
          message={
            (ru
              ? "Не удалось загрузить настройки пула. "
              : "Couldn’t load the pool settings. ") + configError
          }
          retry={refreshConfig}
        />
      )}
      {error && !dialog && (
        <p
          role="alert"
          className="wrap-anywhere rounded-md bg-surface-destructive px-3 py-2 text-sm text-destructive-text"
        >
          {error}
        </p>
      )}
      <div
        className={proxying ? "space-y-6 opacity-50" : "space-y-6"}
        inert={proxying ? true : undefined}
      >
        {status && (
          <p className="wrap-anywhere text-xs tabular-nums text-subtle-foreground">
            {ru ? (
              (status.accepting
                ? "Пул принимает запросы"
                : "Пул не принимает запросы") +
              " · В работе " +
              status.inFlight +
              " · Машины · " +
              hubHosts
            ) : (
              <>
                Hub {status.accepting ? "accepting" : "not accepting"} ·{" "}
                {status.inFlight} in flight · used by {hubHosts}
              </>
            )}
            {statusError
              ? ru
                ? " · Последние данные"
                : " · Last known status"
              : statusIsCached
                ? ru
                  ? " · обновление…"
                  : " · refreshing…"
                : null}
          </p>
        )}
        {status !== null && !statusIsCached && accounts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-5 py-6 text-center">
            <h2 className="text-sm font-semibold text-foreground">
              {ru ? "В пуле нет аккаунтов" : "No accounts in the pool"}
            </h2>
            <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-muted-foreground">
              {ru
                ? "Добавь аккаунт Claude или Codex, чтобы использовать его для тредов на всех машинах. До этого на каждой машине действует её собственный вход."
                : "Add a Claude or Codex account and threads on every machine will route through it. Your machine's own login keeps working until then."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => void startClaude(NEW_LOGIN)}>
                {ru ? "Войти в Claude" : "Sign in to Claude"}
              </Button>
              <Button size="sm" onClick={() => void startCodex(NEW_LOGIN)}>
                {ru ? "Войти в Codex" : "Sign in to Codex"}
              </Button>
            </div>
          </div>
        ) : null}
        {PROVIDERS.map((provider) => {
          const serverAccounts = accounts.filter(
            (account) => account.provider === provider.id,
          );
          const order =
            optimisticOrder?.provider === provider.id
              ? optimisticOrder.ids
              : null;
          const providerAccounts =
            order !== null &&
            order.length === serverAccounts.length &&
            serverAccounts.every((account) => order.includes(account.id))
              ? order.flatMap((id) =>
                  serverAccounts.filter((account) => account.id === id),
                )
              : serverAccounts;
          return (
            <SettingsSection
              key={provider.id}
              title={provider.title}
              description={
                ru
                  ? "Треды " +
                    provider.title +
                    " на всех машинах используют эти аккаунты."
                  : provider.description
              }
              action={
                <div className="flex items-center gap-2">
                  <Switch
                    checked={switchValue(
                      `routing-${provider.id}`,
                      status?.routing[provider.id] ?? true,
                    )}
                    disabled={status === null}
                    aria-label={
                      ru
                        ? "Направлять треды " + provider.title + " через пул"
                        : `Route ${provider.title} threads`
                    }
                    onCheckedChange={(enabled) =>
                      void run(
                        `routing-${provider.id}`,
                        async () => {
                          await rpc.call("routing.set", {
                            provider: provider.id,
                            enabled,
                          });
                        },
                        enabled,
                      )
                    }
                  />
                  <AddAccountMenu
                    provider={provider.id}
                    onChoose={(choice) => void chooseAdd(provider.id, choice)}
                  />
                </div>
              }
            >
              {status === null ? (
                !statusError && (
                  <p className="py-2.5 text-sm text-muted-foreground">
                    {ru ? "Загрузка…" : "Loading…"}
                  </p>
                )
              ) : providerAccounts.length === 0 ? (
                <p className="py-2.5 text-sm text-subtle-foreground">
                  {ru ? "Пока нет аккаунтов." : "No accounts yet."}
                </p>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  modifiers={accountDragModifiers}
                  onDragEnd={(event) =>
                    void reorderAccounts(provider.id, event)
                  }
                >
                  <SortableContext
                    items={providerAccounts.map((account) => account.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="divide-y divide-border">
                      {providerAccounts.map((account) => (
                        <AccountRow
                          key={account.id}
                          account={account}
                          threshold={threshold}
                          pending={accountPending(account.id)}
                          refreshing={
                            (statusIsCached && !statusError) ||
                            pending.has(`refresh-${account.id}`)
                          }
                          reorderDisabled={
                            providerAccounts.length < 2 ||
                            pending.has(`order-${provider.id}`)
                          }
                          onAction={(action) =>
                            void accountAction(account, action)
                          }
                          onOpen={() => {
                            setError(null);
                            setDialog({
                              kind: "account",
                              accountId: account.id,
                            });
                          }}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
            </SettingsSection>
          );
        })}
        <Collapsible className="@container/advanced">
          <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-sm py-2.5 text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Icon
              name="ChevronRight"
              className="size-4 motion-safe:transition-transform [[data-state=open]>&]:rotate-90"
            />
            {ru ? "Дополнительно" : "Advanced"}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="divide-y divide-border border-t border-border">
              {CONFIG_FIELDS.map((field) => {
                const [label, description] = configFields[field];
                return (
                  <ConfigFieldRow
                    key={field}
                    label={label}
                    description={description}
                    error={configErrors[field]}
                    numeric={field === "switchThreshold"}
                    value={drafts[field]}
                    disabled={config === null}
                    saving={configSaving}
                    onChange={(value) => updateConfigDraft(field, value)}
                    onSave={() => void saveConfigField(field)}
                  />
                );
              })}
              <div className="flex flex-wrap items-start justify-between gap-x-4 wrap-anywhere">
                <div className="min-w-0 py-2.5">
                  <div className="text-sm text-foreground">
                    {ru ? "Токены машин" : "Machine tokens"}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {hubHosts}
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2 py-2.5">
                  {status?.hosts.map((host) => (
                    <Button
                      key={host.hostId}
                      disabled={pending.has("rotate-" + host.hostId)}
                      className="h-auto min-h-8 max-w-full whitespace-normal wrap-anywhere"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void run(`rotate-${host.hostId}`, async () => {
                          await rpc.call("token.rotate", {
                            machine: host.hostId,
                          });
                        })
                      }
                    >
                      {ru ? "Сменить токен · " : "Rotate "}
                      {host.hostName ?? host.hostId}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
      >
        {dialog?.kind === "account" && selectedAccount !== null ? (
          <AccountDialog
            account={selectedAccount}
            error={error}
            threshold={threshold}
            act={(action) => void accountAction(selectedAccount, action)}
          />
        ) : null}
        {dialog?.kind === "priority" && selectedAccount !== null ? (
          <DialogFrame
            title={ru ? "Изменить приоритет" : "Set priority"}
            error={error}
            footer={
              <>
                <span className="flex-1" />
                <Button variant="outline" onClick={closeDialog}>
                  {ru ? "Отмена" : "Cancel"}
                </Button>
                <Button
                  disabled={pending.has("priority-" + selectedAccount.id)}
                  onClick={savePriority}
                >
                  {ru ? "Сохранить" : "Save"}
                </Button>
              </>
            }
          >
            <p className="text-sm text-muted-foreground">
              {ru
                ? "Чем меньше число, тем выше приоритет. При равном приоритете важен порядок добавления. Текущие диалоги останутся на своих аккаунтах."
                : "Lower numbers come first in the failover order. Ties follow the order accounts were added. Existing conversations stay pinned."}
            </p>
            <div>
              <Input
                ref={priorityInput}
                type="number"
                aria-label={ru ? "Приоритет аккаунта" : "Account priority"}
                aria-invalid={priorityInvalid || undefined}
                aria-describedby={priorityInvalid ? priorityErrorId : undefined}
                value={priority}
                onChange={(event) => {
                  setPriority(event.target.value);
                  setPriorityInvalid(false);
                  setError(null);
                }}
                onKeyDown={(event) => {
                  if (isNonImeKey(event, "Enter")) {
                    event.preventDefault();
                    savePriority();
                  }
                }}
              />
              {priorityInvalid && (
                <p
                  id={priorityErrorId}
                  role="alert"
                  className="mt-1 text-xs text-destructive-text"
                >
                  {ru ? "Укажи целое число." : "Enter a whole number."}
                </p>
              )}
            </div>
          </DialogFrame>
        ) : null}
        {dialog?.kind === "api-key" ? (
          <DialogFrame
            title={
              ru ? "Добавить API-ключ Anthropic" : "Add an Anthropic API key"
            }
            error={error}
            footer={
              <>
                <span className="flex-1" />
                <Button variant="outline" onClick={closeDialog}>
                  {ru ? "Отмена" : "Cancel"}
                </Button>
                <Button
                  disabled={
                    apiKey.trim().length === 0 || pending.has("api-key")
                  }
                  onClick={() =>
                    void run("api-key", async () => {
                      await rpc.call("account.add", {
                        provider: "claude",
                        apiKey: apiKey.trim(),
                        label: null,
                        priority: 100,
                      });
                      setApiKey("");
                      setDialog(null);
                    })
                  }
                >
                  {ru ? "Добавить API-ключ" : "Add API key"}
                </Button>
              </>
            }
          >
            <p className="text-sm text-muted-foreground">
              {ru
                ? "Резервный ключ с оплатой за использование хранится в защищённом каталоге пула."
                : "Metered fallback stored in the Account Pooler's protected secret directory."}
            </p>
            <Input
              type="password"
              autoComplete="off"
              aria-label={ru ? "API-ключ Anthropic" : "Anthropic API key"}
              placeholder="sk-ant-…"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </DialogFrame>
        ) : null}
        {dialog?.kind === "remove" && selectedAccount !== null ? (
          <DialogFrame
            error={error}
            title={
              ru
                ? "Удалить " + selectedAccount.label + "?"
                : `Remove ${selectedAccount.label}?`
            }
            footer={
              <>
                <span className="flex-1" />
                <Button variant="outline" onClick={closeDialog}>
                  {ru ? "Отмена" : "Cancel"}
                </Button>
                <Button
                  variant="destructive"
                  disabled={pending.has(`remove-${selectedAccount.id}`)}
                  onClick={() =>
                    void run(`remove-${selectedAccount.id}`, async () => {
                      await rpc.call("account.remove", {
                        id: selectedAccount.id,
                      });
                      setDialog(null);
                    })
                  }
                >
                  {ru ? "Удалить" : "Remove"}
                </Button>
              </>
            }
          >
            <p className="text-sm text-muted-foreground">
              {ru
                ? "Файл с данными для входа будет удалён. Если в пуле нет других доступных аккаунтов, треды используют локальный вход на машине."
                : "This deletes the account's secret file. Threads fall back to their machine login when no other pooled account is available."}
            </p>
          </DialogFrame>
        ) : null}
        {dialog?.kind === "claude-login" ? (
          <LoginDialog
            provider="claude"
            relogin={reloginAccount}
            loginStep={loginStep}
            codexStep={null}
            loginDone={loginDone}
            pending={
              pending.has("claude-login") || pending.has("complete-claude")
            }
            pastedCode={pastedCode}
            countdown={0}
            error={error}
            close={closeDialog}
            openUrl={navigate.openUrl}
            setPastedCode={setPastedCode}
            complete={() =>
              void run("complete-claude", async () => {
                if (loginStep === null) return;
                const added = await rpc.call("login.complete", {
                  sessionId: loginStep.sessionId,
                  pasted: pastedCode,
                });
                setLoginDone(added.label);
                setLoginStep(null);
              })
            }
            restart={() => void startClaude(dialog.target)}
            addAnother={() => void startClaude(NEW_LOGIN)}
          />
        ) : null}
        {dialog?.kind === "codex-login" ? (
          <LoginDialog
            provider="codex"
            relogin={reloginAccount}
            loginStep={null}
            codexStep={codexStep}
            loginDone={loginDone}
            pending={pending.has("codex-login")}
            pastedCode=""
            countdown={countdown}
            error={error}
            close={closeDialog}
            openUrl={navigate.openUrl}
            setPastedCode={() => {}}
            complete={() => {}}
            restart={() => void startCodex(dialog.target)}
            addAnother={() => void startCodex(NEW_LOGIN)}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function AccountDialog({
  error,
  account,
  threshold,
  act,
}: {
  account: AccountSummary;
  threshold: number;
  error: string | null;
  act: (action: "toggle" | "refresh" | "relogin" | "remove") => void;
}) {
  const ru = useRussian();
  const windows = displayWindows(account, ru);
  const providerId =
    account.provider === "claude"
      ? account.accountUuid
      : account.codexAccountId;
  return (
    <DialogFrame
      title={account.label}
      error={error}
      className="sm:max-w-xl"
      footer={
        <>
          <Button size="sm" variant="outline" onClick={() => act("toggle")}>
            {account.enabled
              ? ru
                ? "Выключить"
                : "Disable"
              : ru
                ? "Включить"
                : "Enable"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => act("refresh")}>
            {ru ? "Обновить квоты" : "Refresh usage"}
          </Button>
          {account.kind === "oauth" ? (
            <Button size="sm" variant="outline" onClick={() => act("relogin")}>
              {ru ? "Войти снова" : "Sign in again"}
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive-text"
            onClick={() => act("remove")}
          >
            {ru ? "Удалить" : "Remove"}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <SettingsBadge>{tier(account)}</SettingsBadge>
        <SettingsBadge>{statusPresentation(account, ru).label}</SettingsBadge>
      </div>
      <div className="space-y-4">
        {windows.length === 0 ? (
          <div className="text-sm text-muted-foreground">
            {ru
              ? "Пока нет данных о лимитах."
              : "No usage limits observed yet."}
          </div>
        ) : (
          windows.map((window) => (
            <QuotaDetail
              key={window.key}
              label={window.long}
              quota={window.quota}
              threshold={threshold}
            />
          ))
        )}
        {modelFamilySchema.options.flatMap((family) =>
          account.familyWeekly[family] === null
            ? []
            : [
                <QuotaDetail
                  key={family}
                  label={
                    ru
                      ? (family === "other" ? "Другие" : FAMILY_NAMES[family]) +
                        " · 7 дн."
                      : FAMILY_NAMES[family] + " 7 day"
                  }
                  quota={account.familyWeekly[family]}
                  threshold={threshold}
                />,
              ],
        )}
      </div>
      <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-border pt-4 text-sm">
        {account.email === null ? null : (
          <>
            <dt className="text-muted-foreground">{ru ? "Почта" : "Email"}</dt>
            <dd className="break-all">{account.email}</dd>
          </>
        )}
        <dt className="text-muted-foreground">{ru ? "Тип" : "Kind"}</dt>
        <dd>
          {account.kind === "oauth"
            ? `OAuth · ${account.provider === "claude" ? "claude.ai" : "ChatGPT"}`
            : "API key"}
        </dd>
        <dt className="text-muted-foreground">
          {ru ? "Приоритет" : "Priority"}
        </dt>
        <dd>{account.priority}</dd>
        <dt className="text-muted-foreground">
          {ru ? "Последний запрос" : "Last used"}
        </dt>
        <dd>
          {account.lastUsedAt === null
            ? ru
              ? "Никогда"
              : "Never"
            : `${relative(account.lastUsedAt, ru)}${account.lastUsedHostName === null ? "" : ` · ${account.lastUsedHostName}`}`}
        </dd>
        <dt className="text-muted-foreground">
          {ru ? "Квоты обновлены" : "Usage refreshed"}
        </dt>
        <dd>
          {account.observedAt === null
            ? ru
              ? "Никогда"
              : "Never"
            : relative(account.observedAt, ru)}
        </dd>
        {providerId === null || providerId === undefined ? null : (
          <>
            <dt className="text-muted-foreground">
              {ru ? "ID аккаунта" : "Account id"}
            </dt>
            <dd className="font-mono text-xs">{`${providerId.slice(0, 4)}…${providerId.slice(-4)}`}</dd>
          </>
        )}
      </dl>
    </DialogFrame>
  );
}

function LoginError({
  message,
  restart,
}: {
  message: string;
  restart: () => void;
}) {
  const ru = useRussian();
  return (
    <p role="alert" className="text-sm text-destructive-text">
      {message.replace(/\s*Start again\.$/u, "")}{" "}
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 align-baseline text-sm text-foreground underline underline-offset-4"
        onClick={restart}
      >
        {ru ? "Начать заново" : "Start again"}
      </Button>
    </p>
  );
}

function LoginDialog({
  provider,
  relogin,
  loginStep,
  codexStep,
  loginDone,
  pending,
  pastedCode,
  countdown,
  error,
  close,
  openUrl,
  setPastedCode,
  complete,
  restart,
  addAnother,
}: {
  provider: PoolProvider;
  relogin: AccountSummary | null;
  loginStep: OAuthLoginStart | null;
  codexStep: CodexDeviceLoginStart | null;
  loginDone: string | null;
  pending: boolean;
  pastedCode: string;
  countdown: number;
  error: string | null;
  close: () => void;
  openUrl: (url: string) => boolean;
  setPastedCode: (value: string) => void;
  complete: () => void;
  restart: () => void;
  addAnother: () => void;
}) {
  const ru = useRussian();
  const name = provider === "claude" ? "Claude" : "Codex";
  const url =
    provider === "claude"
      ? loginStep?.authorizeUrl
      : codexStep?.verificationUri;
  return (
    <DialogFrame
      title={
        ru
          ? relogin === null
            ? "Войти в " + name
            : "Войти снова · " + relogin.label
          : relogin === null
            ? `Sign in to ${name}`
            : `Sign in again to ${relogin.label}`
      }
      className="sm:max-w-xl"
      footer={
        loginDone !== null ? (
          <>
            <span className="flex-1" />
            {relogin === null ? (
              <Button variant="outline" onClick={addAnother}>
                {ru ? "Добавить ещё" : "Add another"}
              </Button>
            ) : null}
            <Button onClick={close}>{ru ? "Готово" : "Done"}</Button>
          </>
        ) : provider === "claude" ? (
          <>
            <span className="flex-1" />
            <Button
              disabled={
                loginStep === null ||
                pastedCode.trim().length === 0 ||
                pending ||
                error !== null
              }
              onClick={complete}
            >
              {ru ? "Завершить" : "Complete"}
            </Button>
          </>
        ) : null
      }
    >
      <StepIndicator
        step={loginDone !== null ? 3 : url === undefined ? 1 : 2}
      />
      {loginDone !== null ? (
        relogin === null ? (
          <div>
            <h3 className="text-base font-semibold">
              {ru ? "Подключён аккаунт " : "Connected "}
              {loginDone}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {ru
                ? "Треды " +
                  name +
                  " на всех машинах теперь используют этот аккаунт. Квоты обновляются в фоне."
                : name +
                  " threads on every machine now route through this account. Usage refreshes in the background."}
            </p>
          </div>
        ) : (
          <div>
            <h3 className="text-base font-semibold">
              {ru ? "Вход выполнен повторно · " : "Signed in again to "}
              {loginDone}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {ru
                ? "Приоритет, состояние аккаунта и закреплённые диалоги сохранены."
                : "Its priority, enabled state, and pinned conversations are unchanged."}
            </p>
          </div>
        )
      ) : url === undefined || (provider === "codex" && error !== null) ? (
        error !== null ? (
          <LoginError message={error} restart={restart} />
        ) : (
          <p className="text-sm text-muted-foreground" role="status">
            {ru ? "Начинаем вход…" : "Starting sign-in…"}
          </p>
        )
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {relogin === null
              ? null
              : ru
                ? "Войди как " + (relogin.email ?? relogin.label) + ". "
                : `Sign in as ${relogin.email ?? relogin.label}. `}
            {provider === "claude"
              ? ru
                ? "Войди на claude.ai и вставь код с последней страницы."
                : "Sign in at claude.ai, then paste the code from the final page."
              : ru
                ? "Открой страницу подтверждения, войди в ChatGPT и введи этот код."
                : "Open the verification page, sign in to ChatGPT, and enter this code."}
          </p>
          {codexStep === null ? null : (
            <UserCodeBlock
              key={codexStep.sessionId}
              userCode={codexStep.userCode}
            />
          )}
          <AuthorizationUrlRow
            key={url}
            name={name}
            url={url}
            openUrl={openUrl}
          />
          {provider === "claude" ? (
            <>
              <Input
                aria-label={
                  ru ? "Код авторизации Claude" : "Claude authorization code"
                }
                placeholder={
                  ru
                    ? "Вставь код в формате code#state"
                    : "Paste code#state here"
                }
                value={pastedCode}
                onChange={(event) => setPastedCode(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    isNonImeKey(event, "Enter") &&
                    pastedCode.trim() &&
                    !pending &&
                    !error
                  ) {
                    event.preventDefault();
                    complete();
                  }
                }}
              />
              {error === null ? null : (
                <LoginError message={error} restart={restart} />
              )}
            </>
          ) : (
            <p className="text-center text-sm tabular-nums text-muted-foreground">
              {ru
                ? "Ждём подтверждения. Код действует ещё "
                : "Waiting for you to authorize… expires in "}
              {Math.floor(countdown / 60)}:
              {String(countdown % 60).padStart(2, "0")}
            </p>
          )}
        </>
      )}
    </DialogFrame>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "accounts",
    component: AccountPoolSettings,
  });
});
