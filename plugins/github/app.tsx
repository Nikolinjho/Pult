import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  definePluginApp,
  experimental_useUiPreference as useUiPreference,
  Markdown,
  experimental_Diff as Diff,
  experimental_FileLink as FileLink,
  experimental_copyToClipboard,
  UrlLink,
  usePultNavigate,
  useRealtime,
  useRpc,
  type PluginNavPanelProps,
  type PluginRpcResult,
  type ExperimentalThreadActionTabProps,
} from "@pult/plugin-sdk/app";
import {
  buildSuggestions,
  matchesQuery,
  parseQuery,
  parseSubPath,
  routeToSubPath,
  type Item,
  type Route,
  type Suggestion,
  type SuggestionIcon,
} from "./app-logic.js";
import type { githubRpcContract } from "./server.js";
import { toast } from "sonner";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DelayedLoading } from "@/components/ui/delayed-loading";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  TreeItem,
  TreeView,
  treeLevelTextClass,
} from "@/components/ui/tree-view";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "./components/empty-state.js";
import { isImeComposing, isNonImeKey } from "@/lib/ime-keyboard";

type IssueDetail = PluginRpcResult<
  (typeof githubRpcContract)["getIssue"]
>["issue"];
type PullDetail = PluginRpcResult<
  (typeof githubRpcContract)["getPull"]
>["pull"];
type PullCheck = PullDetail["checks"][number];
type ReviewThread = PullDetail["reviewThreads"][number];
type PullFile = PullDetail["files"][number];
type Status = PluginRpcResult<(typeof githubRpcContract)["status"]>;
type RepoInfo = Status["repos"][number];
type LinksMap = PluginRpcResult<
  (typeof githubRpcContract)["listLinks"]
>["links"];
type ThreadLink = LinksMap[string][number];

const Russian = createContext(false);

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function relativeTime(iso: string, ru: boolean) {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, (Date.now() - then) / 1000);
  if (seconds < 3600)
    return `${Math.max(1, Math.floor(seconds / 60))}${ru ? " мин назад" : "m ago"}`;
  if (seconds < 86400)
    return `${Math.floor(seconds / 3600)}${ru ? " ч назад" : "h ago"}`;
  return `${Math.floor(seconds / 86400)}${ru ? " дн назад" : "d ago"}`;
}

function RequestError({
  message,
  onRetry,
  onBack,
}: {
  message: string;
  onRetry: () => void;
  onBack?: () => void;
}) {
  const ru = useContext(Russian);
  return (
    <div className="flex flex-col items-center gap-3 p-4">
      <p className="text-sm wrap-anywhere text-destructive-text" role="alert">
        {message}
      </p>
      <div className="flex flex-wrap gap-2">
        {onBack ? (
          <Button size="sm" variant="ghost" onClick={onBack}>
            {ru ? "Назад" : "Back"}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={onRetry}>
          {ru ? "Повторить" : "Retry"}
        </Button>
      </div>
    </div>
  );
}

const PANEL_PATH = "github";

function useSubPathRoute(subPath: string): [Route, (route: Route) => void] {
  const pultNavigate = usePultNavigate();
  const route = useMemo(() => parseSubPath(subPath), [subPath]);
  const navigate = useCallback(
    (next: Route) => {
      pultNavigate.toPluginPanel(PANEL_PATH, { subPath: routeToSubPath(next) });
    },
    [pultNavigate],
  );
  return [route, navigate];
}

function useItems(kind: "issue" | "pr"): {
  refetch: () => void;
  items: Item[] | null;
  error: string | null;
} {
  const rpc = useRpc<typeof githubRpcContract>();
  const [state, setState] = useState<{
    items: Item[] | null;
    error: string | null;
  }>({
    items: null,
    error: null,
  });
  const refetch = useCallback(() => {
    rpc.call("listItems", { kind }).then(
      (result) => setState({ items: result.items, error: null }),
      (error: unknown) => setState({ items: null, error: errorText(error) }),
    );
  }, [rpc, kind]);
  useEffect(() => {
    refetch();
  }, [refetch]);
  useRealtime("data-changed", refetch);
  return { ...state, refetch };
}

function useLinks(): LinksMap {
  const rpc = useRpc<typeof githubRpcContract>();
  const [links, setLinks] = useState<LinksMap>({});
  const refetch = useCallback(() => {
    rpc.call("listLinks").then(
      (result) => setLinks(result.links),
      () => {},
    );
  }, [rpc]);
  useEffect(() => {
    refetch();
  }, [refetch]);
  useRealtime("links-changed", refetch);
  return links;
}

function useSpawn(): {
  spawn: (
    method: "startWork" | "startReview",
    repo: string,
    number: number,
  ) => void;
  spawningKey: string | null;
} {
  const rpc = useRpc<typeof githubRpcContract>();
  const navigate = usePultNavigate();
  const [spawningKey, setSpawningKey] = useState<string | null>(null);
  const spawn = useCallback(
    (method: "startWork" | "startReview", repo: string, number: number) => {
      setSpawningKey(`${repo}#${number}`);
      rpc
        .call(method, { repo, number })
        .then((result) => {
          navigate.toThread(result.threadId);
        })
        .catch((error: unknown) => toast.error(errorText(error)))
        .finally(() => setSpawningKey(null));
    },
    [rpc, navigate],
  );
  return { spawn, spawningKey };
}

let viewerLogin: string | null = null;

function useViewer(): string | null {
  const rpc = useRpc<typeof githubRpcContract>();
  const [login, setLogin] = useState<string | null>(viewerLogin);
  useEffect(() => {
    if (viewerLogin !== null) return;
    rpc.call("viewer").then(
      (result) => {
        viewerLogin = result.login;
        setLogin(result.login);
      },
      () => {},
    );
  }, [rpc]);
  return login;
}

function Avatar({
  login,
  size = "size-5",
  className,
}: {
  login: string;
  size?: string;
  className?: string;
}) {
  return (
    <img
      src={`https://github.com/${encodeURIComponent(login)}.png?size=64`}
      alt={login}
      title={login}
      loading="lazy"
      className={`${size} shrink-0 rounded-full bg-muted ${className ?? ""}`}
    />
  );
}

function ChevronDownIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 opacity-75"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 0 0-15.2-6.5L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 15.2 6.5L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  );
}

function stateDotClass(kind: "issue" | "pr", state: string): string {
  if (state === "OPEN") return "bg-success";
  if (state === "DRAFT") return "bg-muted-foreground";
  if (state === "MERGED" || kind === "issue") return "bg-pr-merged";
  return "bg-destructive";
}

function stateLabel(kind: "issue" | "pr", state: string, ru: boolean) {
  if (ru) {
    if (state === "OPEN") return kind === "pr" ? "Открыт" : "Открыта";
    if (state === "CLOSED") return kind === "pr" ? "Закрыт" : "Закрыта";
    if (state === "MERGED") return "Влит";
    if (state === "DRAFT") return "Черновик";
  }
  return state.toLowerCase();
}

function StateDot({ kind, state }: { kind: "issue" | "pr"; state: string }) {
  return (
    <span
      className={`size-2 shrink-0 rounded-full ${stateDotClass(kind, state)}`}
    />
  );
}

function StateBadge({ kind, state }: { kind: "issue" | "pr"; state: string }) {
  const ru = useContext(Russian);
  return (
    <Badge variant="secondary" className="gap-1.5 font-normal">
      <StateDot kind={kind} state={state} />
      {stateLabel(kind, state, ru)}
    </Badge>
  );
}

function ThreadPills({ links }: { links: ThreadLink[] | undefined }) {
  const ru = useContext(Russian);
  const navigate = usePultNavigate();
  if (links === undefined || links.length === 0) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {links.map((link, index) => (
        <button
          type="button"
          key={link.threadId}
          title={
            ru
              ? `Открыть тред ${link.threadId}`
              : `Open Pult thread ${link.threadId}`
          }
          onClick={(event) => {
            event.stopPropagation();
            navigate.toThread(link.threadId);
          }}
          className={cn(
            badgeVariants({ variant: "secondary" }),
            "relative min-h-6 cursor-pointer whitespace-nowrap hover:bg-state-hover",
          )}
        >
          ⚡ {ru ? "агент" : "agent"}
          {links.length > 1 ? ` ${index + 1}` : ""}
        </button>
      ))}
    </span>
  );
}

function LabelChips({
  labels,
  className,
}: {
  labels: string[];
  className?: string;
}) {
  if (labels.length === 0) return null;
  return (
    <span className={`items-center gap-1 ${className ?? "flex shrink-0"}`}>
      {labels.slice(0, 3).map((label) => (
        <Badge
          key={label}
          variant="secondary"
          className="min-w-0 font-normal wrap-anywhere text-muted-foreground"
        >
          {label}
        </Badge>
      ))}
    </span>
  );
}

function useIssueMutations() {
  const ru = useContext(Russian);
  const rpc = useRpc<typeof githubRpcContract>();
  const setIssueState = useCallback(
    (repo: string, number: number, state: "open" | "closed") =>
      rpc
        .call("setIssueState", { repo, number, state })
        .then(() =>
          toast.success(
            ru
              ? state === "closed"
                ? `Задача #${number} закрыта`
                : `Задача #${number} снова открыта`
              : state === "closed"
                ? `#${number} closed`
                : `#${number} reopened`,
          ),
        ),
    [rpc, ru],
  );
  const setAssignees = useCallback(
    (repo: string, number: number, assignees: string[]) =>
      rpc.call("setAssignees", { repo, number, assignees }),
    [rpc],
  );
  const setLabels = useCallback(
    (repo: string, number: number, labels: string[]) =>
      rpc.call("setLabels", { repo, number, labels }),
    [rpc],
  );
  return { setIssueState, setAssignees, setLabels };
}

function FilterSuggestionIcon({ icon }: { icon: SuggestionIcon }) {
  if (icon.kind === "state") {
    return <StateDot kind={icon.itemKind} state={icon.state} />;
  }
  return <Avatar login={icon.login} size="size-4" />;
}

function FilterBar({
  value,
  onChange,
  items,
  repos,
  kind,
}: {
  value: string;
  onChange: (value: string) => void;
  items: Item[] | null;
  repos: RepoInfo[];
  kind: "issue" | "pr";
}) {
  const ru = useContext(Russian);
  const listId = useId();
  const viewer = useViewer();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [caret, setCaret] = useState(value.length);
  const [highlight, setHighlight] = useState(0);

  const vocab = useMemo(() => {
    const users = new Set<string>();
    const labels = new Set<string>();
    for (const item of items ?? []) {
      if (item.author.length > 0) users.add(item.author);
      for (const login of item.assignees) users.add(login);
      for (const label of item.labels) labels.add(label);
    }
    return {
      users: [...users].sort((a, b) => a.localeCompare(b)),
      labels: [...labels].sort((a, b) => a.localeCompare(b)),
      repos: repos.map((entry) => entry.repo),
    };
  }, [items, repos]);

  const upToCaret = value.slice(0, caret);
  const tokenStart = upToCaret.lastIndexOf(" ") + 1;
  const token = upToCaret.slice(tokenStart);
  const suggestions = useMemo(
    () => buildSuggestions(token, vocab, kind, viewer, ru).slice(0, 8),
    [token, vocab, kind, viewer, ru],
  );
  const active = Math.min(highlight, Math.max(0, suggestions.length - 1));

  const expanded = open && suggestions.length > 0;
  const activeId = expanded ? `${listId}-${active}` : undefined;
  const label =
    kind === "pr"
      ? ru
        ? "Фильтр PR"
        : "Filter pull requests"
      : ru
        ? "Фильтр задач"
        : "Filter issues";
  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  const syncCaret = () =>
    setCaret(inputRef.current?.selectionStart ?? value.length);

  const accept = (suggestion: Suggestion) => {
    const next =
      value.slice(0, tokenStart) + suggestion.insert + value.slice(caret);
    onChange(next);
    const position = tokenStart + suggestion.insert.length;
    setCaret(position);
    setHighlight(0);
    requestAnimationFrame(() => {
      if (document.activeElement === inputRef.current) {
        inputRef.current?.setSelectionRange(position, position);
      }
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (isNonImeKey(event, "Escape") && expanded) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (!expanded) {
      if (
        suggestions.length &&
        (event.key === "ArrowDown" || event.key === "ArrowUp")
      ) {
        event.preventDefault();
        setHighlight(event.key === "ArrowDown" ? 0 : suggestions.length - 1);
        setOpen(true);
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((active + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((active - 1 + suggestions.length) % suggestions.length);
    } else if (isNonImeKey(event, "Enter")) {
      event.preventDefault();
      accept(suggestions[active]);
    }
  };

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={activeId}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setHighlight(0);
          setCaret(event.target.selectionStart ?? event.target.value.length);
        }}
        onSelect={syncCaret}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder={
          ru
            ? "Фильтр по тексту или is:open assignee:@me label:bug"
            : "Filter by text or is:open assignee:@me label:bug"
        }
        className="h-9 pr-9"
        spellCheck={false}
        autoComplete="off"
      />
      {value.length > 0 ? (
        <button
          type="button"
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded text-muted-foreground hover:text-foreground"
          onClick={() => {
            onChange("");
            setCaret(0);
            setHighlight(0);
            inputRef.current?.focus();
          }}
          aria-label={ru ? "Очистить фильтр" : "Clear filter"}
        >
          <Icon name="X" className="size-4" aria-hidden />
        </button>
      ) : null}
      {expanded ? (
        <div
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-md border border-border bg-popover py-1 shadow-md"
        >
          {suggestions.map((suggestion, index) => (
            <div
              key={suggestion.insert}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={`flex w-full cursor-pointer flex-wrap items-center gap-2 px-3 py-1.5 text-left text-sm ${
                index === active
                  ? "bg-accent text-accent-foreground"
                  : "text-popover-foreground"
              }`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => accept(suggestion)}
              onMouseEnter={() => setHighlight(index)}
            >
              {suggestion.icon !== undefined ? (
                <span aria-hidden>
                  <FilterSuggestionIcon icon={suggestion.icon} />
                </span>
              ) : null}
              <span className="min-w-0 font-medium wrap-anywhere">
                {suggestion.label}
              </span>
              {suggestion.hint !== undefined ? (
                <span className="ml-auto min-w-0 text-xs text-muted-foreground">
                  {suggestion.hint}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const COL = {
  id: "shrink-0 @[48rem]:w-12",
  assignee: "shrink-0 @[48rem]:w-24",
  status: "shrink-0 @[48rem]:w-24",
  updated: "hidden w-20 shrink-0 text-right tabular-nums @[48rem]:block",
  actions:
    "ml-auto flex shrink-0 items-center justify-end gap-1 @[48rem]:ml-0 @[48rem]:w-28",
} as const;

function AssigneeCell({ assignees }: { assignees: string[] }) {
  if (assignees.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span
      className="flex items-center -space-x-1.5"
      title={assignees.join(", ")}
    >
      {assignees.slice(0, 3).map((login) => (
        <Avatar key={login} login={login} className="ring-1 ring-card" />
      ))}
      {assignees.length > 3 ? (
        <span className="pl-2.5 text-xs text-muted-foreground">
          +{assignees.length - 3}
        </span>
      ) : null}
    </span>
  );
}

function StatusCell({ item }: { item: Item }) {
  const ru = useContext(Russian);
  const { setIssueState } = useIssueMutations();
  const [pending, setPending] = useState(false);
  if (item.kind === "pr") {
    return <StateBadge kind="pr" state={item.state} />;
  }
  const change = (next: "open" | "closed") => {
    if ((item.state === "OPEN") === (next === "open")) return;
    setPending(true);
    setIssueState(item.repo, item.number, next)
      .catch((error: unknown) => toast.error(errorText(error)))
      .finally(() => setPending(false));
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={pending}>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1.5 px-2 text-xs font-normal"
          onClick={(event) => event.stopPropagation()}
          aria-label={
            ru
              ? `Изменить статус задачи #${item.number}, сейчас ${stateLabel(item.kind, item.state, ru)}`
              : `Change issue #${item.number} state, currently ${item.state.toLowerCase()}`
          }
          aria-busy={pending}
        >
          <StateDot kind="issue" state={item.state} />
          <span>{pending ? "…" : stateLabel(item.kind, item.state, ru)}</span>
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => change("open")}>
          <StateDot kind="issue" state="OPEN" />
          {ru ? "Открыта" : "Open"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => change("closed")}>
          <StateDot kind="issue" state="CLOSED" />
          {ru ? "Закрыта" : "Closed"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RowMenu({ item }: { item: Item }) {
  const ru = useContext(Russian);
  const navigate = usePultNavigate();
  const viewer = useViewer();
  const { setIssueState, setAssignees } = useIssueMutations();
  const assignedToMe = viewer !== null && item.assignees.includes(viewer);

  const toggleSelfAssign = () => {
    if (viewer === null) return;
    const next = assignedToMe
      ? item.assignees.filter((login) => login !== viewer)
      : [...item.assignees, viewer];
    setAssignees(item.repo, item.number, next)
      .then(() =>
        toast.success(
          ru
            ? assignedToMe
              ? `Задача #${item.number} снята с тебя`
              : `Задача #${item.number} назначена тебе`
            : assignedToMe
              ? `Unassigned from #${item.number}`
              : `Assigned to #${item.number}`,
        ),
      )
      .catch((error: unknown) => toast.error(errorText(error)));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          aria-label={
            ru
              ? `Действия с ${item.repo} #${item.number}`
              : `Actions for ${item.repo} #${item.number}`
          }
          variant="ghost"
          className="size-7 text-muted-foreground"
          onClick={(event) => event.stopPropagation()}
        >
          <Icon name="MoreHorizontal" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {item.kind === "issue" && viewer !== null ? (
          <DropdownMenuItem onSelect={toggleSelfAssign}>
            {ru
              ? assignedToMe
                ? "Снять с меня"
                : "Назначить мне"
              : assignedToMe
                ? "Unassign me"
                : "Assign to me"}
          </DropdownMenuItem>
        ) : null}
        {item.kind === "issue" ? (
          <DropdownMenuItem
            onSelect={() => {
              void setIssueState(
                item.repo,
                item.number,
                item.state === "OPEN" ? "closed" : "open",
              ).catch((error: unknown) => toast.error(errorText(error)));
            }}
          >
            {ru
              ? item.state === "OPEN"
                ? "Закрыть задачу"
                : "Открыть заново"
              : item.state === "OPEN"
                ? "Close issue"
                : "Reopen issue"}
          </DropdownMenuItem>
        ) : null}
        {item.kind === "issue" ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem
          onSelect={() => {
            navigate.openUrl(item.url);
          }}
        >
          {ru ? "Открыть на GitHub ↗" : "Open on GitHub ↗"}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            void experimental_copyToClipboard({ text: item.url }).then(
              (copied) => {
                if (copied)
                  toast.success(ru ? "Ссылка скопирована" : "Link copied");
                else
                  toast.error(
                    ru
                      ? "Не удалось скопировать ссылку. Открой страницу на GitHub и скопируй адрес."
                      : "Could not copy the link. Open the page on GitHub and copy the address.",
                  );
              },
            );
          }}
        >
          {ru ? "Скопировать ссылку" : "Copy link"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ItemRow({
  item,
  links,
  onOpen,
}: {
  item: Item;
  links: ThreadLink[] | undefined;
  onOpen: () => void;
}) {
  const ru = useContext(Russian);
  const { spawn, spawningKey } = useSpawn();
  const busy = spawningKey === `${item.repo}#${item.number}`;
  return (
    <div className="relative grid grid-cols-1 gap-y-2 px-3 py-3 hover:bg-accent/50 @[48rem]:flex @[48rem]:items-center @[48rem]:gap-3 @[48rem]:py-2">
      <span className="flex min-w-0 flex-col items-start gap-1.5 @[48rem]:order-2 @[48rem]:flex-1 @[48rem]:flex-row @[48rem]:items-center @[48rem]:gap-2">
        <button
          type="button"
          className="min-w-0 max-w-full cursor-pointer text-left after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring @[48rem]:flex-1"
          aria-label={`${item.title} · ${item.repo} #${item.number}`}
          onClick={onOpen}
        >
          <span className="line-clamp-3 text-sm font-medium wrap-anywhere text-foreground @[48rem]:line-clamp-1">
            {item.title}
          </span>
          <span className="block text-xs wrap-anywhere text-muted-foreground">
            {item.repo}
          </span>
        </button>
        <LabelChips
          labels={item.labels}
          className="hidden min-w-0 max-w-1/3 flex-wrap @[60rem]:flex"
        />
        <ThreadPills links={links} />
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-2 @[48rem]:contents">
        <span
          className={`${COL.id} font-mono text-xs text-muted-foreground @[48rem]:order-1`}
        >
          #{item.number}
        </span>
        <span
          className={`${COL.assignee} ${item.assignees.length === 0 ? "hidden @[48rem]:flex" : "flex"} text-xs text-muted-foreground @[48rem]:order-3`}
        >
          <AssigneeCell assignees={item.assignees} />
        </span>
        <span
          className={`${COL.status} ${item.kind === "issue" ? "relative" : ""} @[48rem]:order-4`}
        >
          <StatusCell item={item} />
        </span>
        <span
          className={`${COL.updated} text-xs text-muted-foreground @[48rem]:order-5`}
        >
          {relativeTime(item.updatedAt, ru)}
        </span>
        <span className={`relative ${COL.actions} @[48rem]:order-6`}>
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            disabled={spawningKey !== null}
            onClick={(event) => {
              event.stopPropagation();
              spawn(
                item.kind === "issue" ? "startWork" : "startReview",
                item.repo,
                item.number,
              );
            }}
          >
            {busy
              ? "…"
              : item.kind === "issue"
                ? ru
                  ? "Начать"
                  : "Start"
                : ru
                  ? "Ревью"
                  : "Review"}
          </Button>
          <RowMenu item={item} />
        </span>
      </span>
    </div>
  );
}

function TableSkeleton() {
  return (
    <DelayedLoading>
      <div className="divide-y divide-border">
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            className="grid grid-cols-1 gap-y-3 px-3 py-3 @[48rem]:flex @[48rem]:items-center @[48rem]:gap-3"
          >
            <Skeleton className="h-3 w-4/5 @[48rem]:order-2 @[48rem]:flex-1" />
            <span className="flex items-center gap-2 @[48rem]:contents">
              <span className={`${COL.id} @[48rem]:order-1`}>
                <Skeleton className="h-3 w-10" />
              </span>
              <span className={`${COL.assignee} flex @[48rem]:order-3`}>
                <Skeleton className="size-5 rounded-full @[48rem]:h-3 @[48rem]:w-16" />
              </span>
              <span className={`${COL.status} @[48rem]:order-4`}>
                <Skeleton className="h-3 w-16" />
              </span>
              <span className={`${COL.updated} @[48rem]:order-5`}>
                <Skeleton className="ml-auto h-3 w-12" />
              </span>
              <span className={`${COL.actions} @[48rem]:order-6`}>
                <Skeleton className="h-7 w-20" />
              </span>
            </span>
          </div>
        ))}
      </div>
    </DelayedLoading>
  );
}

function DetailSkeleton() {
  return (
    <DelayedLoading>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-32 w-full" />
      </div>
    </DelayedLoading>
  );
}

function ItemsTable({
  kind,
  items,
  error,
  hasFilter,
  onRetry,
  onOpenItem,
}: {
  kind: "issue" | "pr";
  items: Item[] | null;
  error: string | null;
  hasFilter: boolean;
  onRetry: () => void;
  onOpenItem: (repo: string, number: number) => void;
}) {
  const ru = useContext(Russian);
  const links = useLinks();

  let body: React.ReactNode;
  if (error !== null) {
    body = <RequestError message={error} onRetry={onRetry} />;
  } else if (items === null) {
    body = <TableSkeleton />;
  } else if (items.length === 0) {
    body = (
      <EmptyState
        message={
          ru
            ? hasFilter
              ? kind === "issue"
                ? "Нет задач по этому фильтру. Измени или очисти фильтр."
                : "Нет PR по этому фильтру. Измени или очисти фильтр."
              : kind === "issue"
                ? "В отслеживаемых репозиториях нет задач."
                : "В отслеживаемых репозиториях нет PR."
            : hasFilter
              ? `No ${kind === "issue" ? "issues" : "pull requests"} match. Change or clear the filter.`
              : `No ${kind === "issue" ? "issues" : "pull requests"} in the tracked repos.`
        }
      />
    );
  } else {
    body = (
      <div className="divide-y divide-border">
        {items.map((item) => (
          <ItemRow
            key={`${item.repo}#${item.number}`}
            item={item}
            links={links[`${kind}:${item.repo}#${item.number}`]}
            onOpen={() => onOpenItem(item.repo, item.number)}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="@container overflow-hidden rounded-lg bg-card">
      <div className="hidden items-center gap-3 border-b border-border bg-muted/50 px-3 py-2 text-xs font-medium uppercase tracking-wider text-muted-foreground @[48rem]:flex">
        <span className={COL.id}>ID</span>
        <span className="min-w-0 flex-1">{ru ? "Заголовок" : "Title"}</span>
        <span className={COL.assignee}>{ru ? "Исполнитель" : "Assignee"}</span>
        <span className={COL.status}>{ru ? "Статус" : "Status"}</span>
        <span className={COL.updated}>{ru ? "Обновлено" : "Updated"}</span>
        <span className={COL.actions} />
      </div>
      {body}
    </div>
  );
}

function SidebarHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
      {children}
    </h3>
  );
}

function AssigneePicker({
  repo,
  assignees,
  onToggle,
}: {
  repo: string;
  assignees: string[];
  onToggle: (login: string, assigned: boolean) => void;
}) {
  const ru = useContext(Russian);
  const rpc = useRpc<typeof githubRpcContract>();
  const viewer = useViewer();
  const [users, setUsers] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (users !== null) return;
    setLoadError(null);
    rpc.call("assignableUsers", { repo }).then(
      (result) => setUsers(result.users),
      (error: unknown) => setLoadError(errorText(error)),
    );
  }, [rpc, repo, users]);

  const ordered =
    users === null
      ? null
      : [...users].sort((a, b) => Number(b === viewer) - Number(a === viewer));

  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          aria-label={ru ? "Изменить исполнителей" : "Edit assignees"}
          className="h-6 px-2 text-xs text-muted-foreground"
        >
          {ru ? "Изменить" : "Edit"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-72 w-56 overflow-y-auto overscroll-contain"
      >
        <DropdownMenuLabel>
          {ru ? "Исполнители" : "Assignees"}
        </DropdownMenuLabel>
        {loadError !== null ? (
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              load();
            }}
          >
            {ru ? "Повторить" : "Retry"} · {loadError}
          </DropdownMenuItem>
        ) : ordered === null ? (
          <DropdownMenuItem disabled>
            {ru ? "Загрузка…" : "Loading…"}
          </DropdownMenuItem>
        ) : ordered.length === 0 ? (
          <DropdownMenuItem disabled>
            {ru ? "Нет доступных исполнителей" : "No assignable users"}
          </DropdownMenuItem>
        ) : (
          ordered.map((login) => (
            <DropdownMenuCheckboxItem
              key={login}
              checked={assignees.includes(login)}
              onCheckedChange={(checked) => onToggle(login, checked)}
              onSelect={(event) => event.preventDefault()}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Avatar login={login} size="size-4" />
                <span className="min-w-0 wrap-anywhere">
                  {login}
                  {login === viewer ? (ru ? " (ты)" : " (you)") : ""}
                </span>
              </span>
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LabelPicker({
  repo,
  labels,
  onToggle,
}: {
  repo: string;
  labels: string[];
  onToggle: (label: string, enabled: boolean) => void;
}) {
  const ru = useContext(Russian);
  const rpc = useRpc<typeof githubRpcContract>();
  const [available, setAvailable] = useState<string[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (available !== null) return;
    setLoadError(null);
    rpc.call("repositoryLabels", { repo }).then(
      (result) => setAvailable(result.labels),
      (error: unknown) => setLoadError(errorText(error)),
    );
  }, [rpc, repo, available]);

  const ordered =
    available === null
      ? null
      : [...new Set([...labels, ...available])].sort((a, b) =>
          a.localeCompare(b),
        );

  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          aria-label={ru ? "Изменить метки" : "Edit labels"}
          className="h-6 px-2 text-xs text-muted-foreground"
        >
          {ru ? "Изменить" : "Edit"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-72 w-56 overflow-y-auto overscroll-contain"
      >
        <DropdownMenuLabel>{ru ? "Метки" : "Labels"}</DropdownMenuLabel>
        {loadError !== null ? (
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              load();
            }}
          >
            {ru ? "Повторить" : "Retry"} · {loadError}
          </DropdownMenuItem>
        ) : ordered === null ? (
          <DropdownMenuItem disabled>
            {ru ? "Загрузка…" : "Loading…"}
          </DropdownMenuItem>
        ) : ordered.length === 0 ? (
          <DropdownMenuItem disabled>
            {ru ? "В репозитории нет меток" : "No labels in repo"}
          </DropdownMenuItem>
        ) : (
          ordered.map((label) => (
            <DropdownMenuCheckboxItem
              key={label}
              checked={labels.includes(label)}
              onCheckedChange={(checked) => onToggle(label, checked === true)}
              onSelect={(event) => event.preventDefault()}
            >
              <span className="min-w-0 wrap-anywhere">{label}</span>
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function IssueDetailView({
  repo,
  number,
  onBack,
}: {
  repo: string;
  number: number;
  onBack: () => void;
}) {
  const ru = useContext(Russian);
  const rpc = useRpc<typeof githubRpcContract>();
  const links = useLinks();
  const { spawn, spawningKey } = useSpawn();
  const { setIssueState, setAssignees, setLabels } = useIssueMutations();
  const [detail, setDetail] = useState<IssueDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [posting, setPosting] = useState(false);

  const load = useCallback(() => {
    rpc.call("getIssue", { repo, number }).then(
      (result) => {
        setDetail(result.issue);
        setError(null);
      },
      (err: unknown) => setError(errorText(err)),
    );
  }, [rpc, repo, number]);
  useEffect(() => {
    load();
  }, [load]);

  const changeState = useCallback(
    (next: "open" | "closed") => {
      setDetail((prev) =>
        prev === null
          ? prev
          : { ...prev, state: next === "closed" ? "CLOSED" : "OPEN" },
      );
      setIssueState(repo, number, next).catch((err: unknown) => {
        toast.error(errorText(err));
        load();
      });
    },
    [setIssueState, repo, number, load],
  );

  const toggleAssignee = useCallback(
    (login: string, assigned: boolean) => {
      if (!detail) return;
      const next = assigned
        ? [...new Set([...detail.assignees, login])]
        : detail.assignees.filter((entry) => entry !== login);
      setDetail({ ...detail, assignees: next });
      setAssignees(repo, number, next).catch((err: unknown) => {
        toast.error(errorText(err));
        load();
      });
    },
    [detail, setAssignees, repo, number, load],
  );

  const toggleLabel = useCallback(
    (label: string, enabled: boolean) => {
      if (!detail) return;
      const next = enabled
        ? [...new Set([...detail.labels, label])]
        : detail.labels.filter((entry) => entry !== label);
      setDetail({ ...detail, labels: next });
      setLabels(repo, number, next).catch((err: unknown) => {
        toast.error(errorText(err));
        load();
      });
    },
    [detail, setLabels, repo, number, load],
  );

  const postComment = useCallback(() => {
    if (comment.trim().length === 0) return;
    setPosting(true);
    rpc
      .call("commentIssue", { repo, number, body: comment })
      .then(() => {
        setComment("");
        load();
      })
      .catch((err: unknown) => toast.error(errorText(err)))
      .finally(() => setPosting(false));
  }, [rpc, repo, number, comment, load]);

  if (error !== null)
    return <RequestError message={error} onRetry={load} onBack={onBack} />;
  if (detail === null) {
    return <DetailSkeleton />;
  }

  const issueLinks = links[`issue:${repo}#${number}`];
  return (
    <div className="@container/github-detail flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onBack}>
          ← {ru ? "Задачи" : "Issues"}
        </Button>
        <span className="min-w-0 wrap-anywhere">
          {repo} · #{number}
        </span>
        <span className="flex-1" />
        <UrlLink href={detail.url} className="underline hover:text-foreground">
          {ru ? "Открыть на GitHub ↗" : "Open on GitHub ↗"}
        </UrlLink>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <h2 className="min-w-0 flex-1 basis-48 text-base font-semibold wrap-anywhere text-foreground">
          {detail.title}{" "}
          <span className="font-normal text-muted-foreground">
            #{detail.number}
          </span>
        </h2>
        <Button
          size="sm"
          disabled={spawningKey !== null}
          onClick={() => spawn("startWork", repo, number)}
        >
          {ru
            ? spawningKey !== null
              ? "Запуск…"
              : "Передать агенту"
            : spawningKey !== null
              ? "Starting…"
              : "Send agent"}
        </Button>
      </div>

      <div className="flex flex-col gap-6 @min-[56rem]/github-detail:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="overflow-hidden rounded-lg bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/50 px-4 py-2 text-xs text-muted-foreground">
              <Avatar login={detail.author} />
              <span className="font-medium text-foreground">
                {detail.author}
              </span>
              {ru ? "· задача обновлена" : "opened this issue · updated"}{" "}
              {relativeTime(detail.updatedAt, ru)}
            </div>
            <div className="p-4">
              {detail.body.length > 0 ? (
                <Markdown content={detail.body} className="text-sm" />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {ru ? "Нет описания" : "(no description)"}
                </p>
              )}
            </div>
          </div>

          {detail.comments.length > 0 ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-muted-foreground">
                {ru ? "Активность" : "Activity"} · {detail.comments.length}
              </h3>
              {detail.comments.map((entry, index) => (
                <div key={index} className="rounded-lg bg-muted/40 p-3">
                  <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Avatar login={entry.author} />
                    <span className="font-medium text-foreground">
                      {entry.author}
                    </span>{" "}
                    · {relativeTime(entry.createdAt, ru)}
                  </p>
                  <Markdown content={entry.body} className="text-sm" />
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <Textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              disabled={posting}
              aria-label={ru ? "Комментарий" : "Comment"}
              placeholder={ru ? "Оставить комментарий…" : "Leave a comment…"}
              rows={3}
            />
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={posting || comment.trim().length === 0}
                onClick={postComment}
              >
                {ru
                  ? posting
                    ? "Отправка…"
                    : "Отправить"
                  : posting
                    ? "Posting…"
                    : "Comment"}
              </Button>
            </div>
          </div>
        </div>

        <aside className="flex w-full shrink-0 flex-col gap-5 @min-[56rem]/github-detail:w-56">
          <div className="flex flex-col gap-2">
            <SidebarHeading>{ru ? "Статус" : "Status"}</SidebarHeading>
            <Select
              value={detail.state === "OPEN" ? "open" : "closed"}
              onValueChange={(value) =>
                changeState(value === "closed" ? "closed" : "open")
              }
            >
              <SelectTrigger
                aria-label={ru ? "Статус задачи" : "Issue status"}
                className="h-8 w-full text-sm"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="open">
                  <span className="flex items-center gap-2">
                    <StateDot kind="issue" state="OPEN" />{" "}
                    {ru ? "Открыта" : "Open"}
                  </span>
                </SelectItem>
                <SelectItem value="closed">
                  <span className="flex items-center gap-2">
                    <StateDot kind="issue" state="CLOSED" />{" "}
                    {ru ? "Закрыта" : "Closed"}
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <SidebarHeading>
                {ru ? "Исполнители" : "Assignees"}
              </SidebarHeading>
              <AssigneePicker
                repo={repo}
                assignees={detail.assignees}
                onToggle={toggleAssignee}
              />
            </div>
            {detail.assignees.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {ru ? "Нет исполнителей" : "No one assigned"}
              </p>
            ) : (
              detail.assignees.map((login) => (
                <p
                  key={login}
                  className="flex items-center gap-2 text-sm text-foreground"
                >
                  <Avatar login={login} />
                  <span className="min-w-0 wrap-anywhere">{login}</span>
                </p>
              ))
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <SidebarHeading>{ru ? "Метки" : "Labels"}</SidebarHeading>
              <LabelPicker
                repo={repo}
                labels={detail.labels}
                onToggle={toggleLabel}
              />
            </div>
            {detail.labels.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {ru ? "Нет меток" : "None yet"}
              </p>
            ) : (
              <LabelChips labels={detail.labels} className="flex flex-wrap" />
            )}
          </div>

          {issueLinks !== undefined && issueLinks.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <SidebarHeading>{ru ? "Агенты" : "Agents"}</SidebarHeading>
              <ThreadPills links={issueLinks} />
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

const REVIEW_STATE_LABELS: Record<string, string> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "requested changes",
  COMMENTED: "commented",
  DISMISSED: "dismissed",
  PENDING: "review requested",
};

const REVIEW_STATE_LABELS_RU: Record<string, string> = {
  APPROVED: "одобрено",
  CHANGES_REQUESTED: "нужны изменения",
  COMMENTED: "комментарий",
  DISMISSED: "ревью отклонено",
  PENDING: "запрошено ревью",
};

function reviewStateClass(state: string): string {
  if (state === "APPROVED") return "text-success-foreground";
  if (state === "CHANGES_REQUESTED") return "text-destructive-text";
  return "text-muted-foreground";
}

function ReviewDecisionBadge({ decision }: { decision: string }) {
  const ru = useContext(Russian);
  if (decision === "APPROVED") {
    return (
      <Badge variant="secondary" className="text-success-foreground">
        {ru ? "Одобрено" : "approved"}
      </Badge>
    );
  }
  if (decision === "CHANGES_REQUESTED") {
    return (
      <Badge variant="secondary" className="text-destructive-text">
        {ru ? "Нужны изменения" : "changes requested"}
      </Badge>
    );
  }
  if (decision === "REVIEW_REQUIRED") {
    return (
      <Badge variant="secondary">
        {ru ? "Нужно ревью" : "review required"}
      </Badge>
    );
  }
  return null;
}

const CHECK_STATES = {
  success: { en: "Passed", ru: "Успешно", color: "text-success-foreground" },
  failure: { en: "Failed", ru: "Ошибка", color: "text-destructive-text" },
  pending: { en: "Pending", ru: "В процессе", color: "text-warning-text" },
  neutral: { en: "Neutral", ru: "Нейтрально", color: "text-muted-foreground" },
} satisfies Record<
  PullCheck["status"],
  { en: string; ru: string; color: string }
>;

function ChecksSection({ checks }: { checks: PullCheck[] }) {
  const ru = useContext(Russian);
  const [open, setOpen] = useState(() =>
    checks.some((check) => check.status === "failure"),
  );
  if (checks.length === 0) return null;
  const title = ru ? "Проверки" : "Checks";
  const summary = Object.entries(CHECK_STATES)
    .flatMap(([status, state]) => {
      const count = checks.filter((check) => check.status === status).length;
      return count ? [`${ru ? state.ru : state.en} · ${count}`] : [];
    })
    .join(" · ");
  return (
    <TreeView label={title}>
      <TreeItem
        id="checks"
        level={1}
        label={`${title}, ${summary}`}
        expanded={open}
        onExpandedChange={setOpen}
        className={treeLevelTextClass(1)}
        group={checks.map((check, index) => {
          const state = CHECK_STATES[check.status];
          const status = ru ? state.ru : state.en;
          const id = `check-${index}`;
          return (
            <TreeItem
              key={id}
              id={id}
              level={2}
              label={`${check.name}, ${status}`}
              className={treeLevelTextClass(2)}
            >
              <span className="min-w-0 flex-1 wrap-anywhere">{check.name}</span>
              <span className={cn("text-xs", state.color)}>{status}</span>
              {check.url.length > 0 ? (
                <UrlLink
                  href={check.url}
                  aria-label={
                    ru
                      ? `Подробности проверки ${check.name}`
                      : `Details for ${check.name}`
                  }
                  className="shrink-0 text-xs text-muted-foreground underline hover:text-foreground"
                >
                  {ru ? "Подробности" : "Details"} ↗
                </UrlLink>
              ) : null}
            </TreeItem>
          );
        })}
      >
        {title}
        <span className="min-w-0 text-xs font-normal text-muted-foreground tabular-nums">
          {summary}
        </span>
      </TreeItem>
    </TreeView>
  );
}

function FileDiffCard({
  environmentId,
  file,
  url,
}: {
  environmentId: string | null;
  file: PullFile;
  url: string;
}) {
  const ru = useContext(Russian);
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg bg-card">
      <div className="relative flex w-full select-none items-center gap-2 px-3 py-2 hover:bg-accent/50">
        <button
          type="button"
          className="shrink-0 text-xs text-muted-foreground after:absolute after:inset-0 after:content-['']"
          aria-label={
            ru
              ? `${open ? "Свернуть" : "Развернуть"} изменения в ${file.path}`
              : `${open ? "Collapse" : "Expand"} ${file.path} diff`
          }
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <Icon
            name="ChevronRight"
            aria-hidden
            className={cn("size-3.5", open && "rotate-90")}
          />
        </button>
        {environmentId === null || file.status === "removed" ? (
          <span className="min-w-0 flex-1 font-mono text-xs wrap-anywhere text-foreground">
            {file.path}
          </span>
        ) : (
          <FileLink
            className="relative min-w-0 flex-1 font-mono text-xs wrap-anywhere text-foreground hover:underline"
            target={{
              kind: "workspace",
              environmentId,
              path: file.path,
            }}
          >
            {file.path}
          </FileLink>
        )}
        {file.status !== "modified" ? (
          <Badge
            variant="secondary"
            className="shrink-0 font-normal text-muted-foreground"
          >
            {file.status}
          </Badge>
        ) : null}
        <span className="shrink-0 text-xs text-diff-added tabular-nums">
          +{file.additions}
        </span>
        <span className="shrink-0 text-xs text-diff-removed tabular-nums">
          −{file.deletions}
        </span>
      </div>
      {open ? (
        file.patch !== null ? (
          <div className="border-t border-border">
            <Diff patch={file.patch} path={file.path} />
          </div>
        ) : (
          <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
            {ru ? "Слишком много изменений." : "Diff too large to inline."}{" "}
            <UrlLink href={`${url}/files`} className="underline">
              {ru ? "Открыть на GitHub ↗" : "View on GitHub ↗"}
            </UrlLink>
          </p>
        )
      ) : null}
    </div>
  );
}

function ReviewThreadCard({ thread }: { thread: ReviewThread }) {
  const ru = useContext(Russian);
  return (
    <div className="overflow-hidden rounded-lg bg-card">
      <p className="flex items-center gap-2 border-b border-border bg-muted/50 px-3 py-1.5 font-mono text-xs text-muted-foreground">
        <span className="min-w-0 wrap-anywhere">{thread.path}</span>
        {thread.line !== null ? (
          <span className="shrink-0">:{thread.line}</span>
        ) : null}
      </p>
      {thread.diffHunk.length > 0 ? (
        <div className="border-b border-border">
          <Diff patch={thread.diffHunk} path={thread.path} />
        </div>
      ) : null}
      <div className="flex flex-col gap-3 p-3">
        {thread.comments.map((entry, index) => (
          <div key={index}>
            <p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Avatar login={entry.author} size="size-4" />
              <span className="font-medium text-foreground">
                {entry.author}
              </span>{" "}
              · {relativeTime(entry.createdAt, ru)}
            </p>
            <Markdown content={entry.body} className="text-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}

type PullTimelineEntry =
  | { type: "comment"; author: string; body: string; createdAt: string }
  | {
      type: "review";
      author: string;
      state: string;
      body: string;
      createdAt: string;
    };

function PullTimeline({ pull }: { pull: PullDetail }) {
  const ru = useContext(Russian);
  const entries = useMemo<PullTimelineEntry[]>(() => {
    const merged: PullTimelineEntry[] = [
      ...pull.comments.map((comment) => ({
        type: "comment" as const,
        ...comment,
      })),
      ...pull.reviews
        .filter(
          (review) => review.body.length > 0 || review.state !== "COMMENTED",
        )
        .map((review) => ({ type: "review" as const, ...review })),
    ];
    return merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [pull]);
  if (entries.length === 0 && pull.reviewThreads.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold text-muted-foreground">
        {ru ? "Активность" : "Activity"} ·{" "}
        {entries.length + pull.reviewThreads.length}
      </h3>
      {entries.map((entry, index) => (
        <div key={index} className="rounded-lg bg-muted/40 p-3">
          <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Avatar login={entry.author} />
            <span className="font-medium text-foreground">{entry.author}</span>
            {entry.type === "review" ? (
              <span className={`font-medium ${reviewStateClass(entry.state)}`}>
                {(ru ? REVIEW_STATE_LABELS_RU : REVIEW_STATE_LABELS)[
                  entry.state
                ] ?? entry.state.toLowerCase()}
              </span>
            ) : null}
            · {relativeTime(entry.createdAt, ru)}
          </p>
          {entry.body.length > 0 ? (
            <Markdown content={entry.body} className="text-sm" />
          ) : null}
        </div>
      ))}
      {pull.reviewThreads.map((thread, index) => (
        <ReviewThreadCard key={index} thread={thread} />
      ))}
    </div>
  );
}

function PullReviewersList({ pull }: { pull: PullDetail }) {
  const ru = useContext(Russian);
  const rows = useMemo(() => {
    const latest = new Map<string, { login: string; state: string }>();
    for (const review of pull.reviews) {
      if (review.author.length > 0) {
        latest.set(review.author, {
          login: review.author,
          state: review.state,
        });
      }
    }
    for (const login of pull.reviewRequests) {
      latest.set(login, { login, state: "PENDING" });
    }
    return [...latest.values()];
  }, [pull]);
  if (rows.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        {ru ? "Нет ревьюеров" : "No reviewers"}
      </p>
    );
  return (
    <>
      {rows.map((row) => (
        <p
          key={row.login}
          className="flex items-center gap-2 text-sm text-foreground"
        >
          <Avatar login={row.login} />
          <span className="min-w-0 wrap-anywhere">{row.login}</span>
          <span
            className={`ml-auto shrink-0 text-xs ${reviewStateClass(row.state)}`}
          >
            {(ru ? REVIEW_STATE_LABELS_RU : REVIEW_STATE_LABELS)[row.state] ??
              row.state.toLowerCase()}
          </span>
        </p>
      ))}
    </>
  );
}

function PullCommentBox({
  repo,
  number,
  onPosted,
}: {
  repo: string;
  number: number;
  onPosted: () => void;
}) {
  const ru = useContext(Russian);
  const rpc = useRpc<typeof githubRpcContract>();
  const [comment, setComment] = useState("");
  const [posting, setPosting] = useState(false);
  const post = useCallback(() => {
    if (comment.trim().length === 0) return;
    setPosting(true);
    rpc
      .call("commentPull", { repo, number, body: comment })
      .then(() => {
        setComment("");
        onPosted();
      })
      .catch((error: unknown) => toast.error(errorText(error)))
      .finally(() => setPosting(false));
  }, [rpc, repo, number, comment, onPosted]);
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        disabled={posting}
        aria-label={ru ? "Комментарий" : "Comment"}
        placeholder={ru ? "Оставить комментарий…" : "Leave a comment…"}
        rows={3}
      />
      <div className="flex justify-end">
        <Button
          size="sm"
          disabled={posting || comment.trim().length === 0}
          onClick={post}
        >
          {ru
            ? posting
              ? "Отправка…"
              : "Отправить"
            : posting
              ? "Posting…"
              : "Comment"}
        </Button>
      </div>
    </div>
  );
}

function PullDetailView({
  repo,
  number,
  onBack,
  backLabel,
  compact = false,
  workspaceEnvironmentId = null,
}: {
  repo: string;
  number: number;
  onBack?: () => void;
  backLabel?: string;
  compact?: boolean;
  workspaceEnvironmentId?: string | null;
}) {
  const ru = useContext(Russian);
  const rpc = useRpc<typeof githubRpcContract>();
  const links = useLinks();
  const { spawn, spawningKey } = useSpawn();
  const [pull, setPull] = useState<PullDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    rpc.call("getPull", { repo, number }).then(
      (result) => {
        setPull(result.pull);
        setError(null);
      },
      (err: unknown) => setError(errorText(err)),
    );
  }, [rpc, repo, number]);
  useEffect(() => {
    load();
  }, [load]);

  if (error !== null)
    return <RequestError message={error} onRetry={load} onBack={onBack} />;
  if (pull === null) {
    return <DetailSkeleton />;
  }

  const pullLinks = links[`pr:${repo}#${number}`];
  const mainColumn = (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <ChecksSection checks={pull.checks} />

      <div className="overflow-hidden rounded-lg bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/50 px-4 py-2 text-xs text-muted-foreground">
          <Avatar login={pull.author} />
          <span className="font-medium text-foreground">{pull.author}</span>
          {ru ? "· PR обновлён" : "opened this pull request · updated"}{" "}
          {relativeTime(pull.updatedAt, ru)}
        </div>
        <div className="p-4">
          {pull.body.length > 0 ? (
            <Markdown content={pull.body} className="text-sm" />
          ) : (
            <p className="text-sm text-muted-foreground">
              {ru ? "Нет описания" : "(no description)"}
            </p>
          )}
        </div>
      </div>

      <PullTimeline pull={pull} />

      {pull.files.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-muted-foreground">
            {ru ? "Изменённые файлы" : "Files changed"} · {pull.files.length}
            <span className="ml-2 font-normal">
              <span className="text-diff-added tabular-nums">
                +{pull.additions}
              </span>{" "}
              <span className="text-diff-removed tabular-nums">
                −{pull.deletions}
              </span>
            </span>
          </h3>
          {pull.files.map((file) => (
            <FileDiffCard
              key={file.path}
              environmentId={workspaceEnvironmentId}
              file={file}
              url={pull.url}
            />
          ))}
        </div>
      ) : null}

      <PullCommentBox repo={repo} number={number} onPosted={load} />
    </div>
  );

  return (
    <div className="@container/github-detail flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        {onBack !== undefined ? (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2"
            onClick={onBack}
          >
            ← {backLabel ?? (ru ? "PR" : "Pull requests")}
          </Button>
        ) : null}
        <span className="min-w-0 wrap-anywhere">
          {repo} · #{number}
        </span>
        <span className="flex-1" />
        <UrlLink
          href={pull.url}
          className="shrink-0 underline hover:text-foreground"
        >
          {ru ? "Открыть на GitHub ↗" : "Open on GitHub ↗"}
        </UrlLink>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <h2 className="min-w-0 flex-1 basis-48 text-base font-semibold wrap-anywhere text-foreground">
          {pull.title}{" "}
          <span className="font-normal text-muted-foreground">
            #{pull.number}
          </span>
        </h2>
        <Button
          size="sm"
          disabled={spawningKey !== null}
          onClick={() => spawn("startReview", repo, number)}
        >
          {ru
            ? spawningKey !== null
              ? "Запуск…"
              : "Ревью с агентом"
            : spawningKey !== null
              ? "Starting…"
              : "Review with agent"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <StateBadge kind="pr" state={pull.state} />
        <ReviewDecisionBadge decision={pull.reviewDecision} />
        <span className="min-w-0 font-mono wrap-anywhere">
          {pull.baseRefName} ← {pull.headRefName}
        </span>
        <span>
          <span className="text-diff-added tabular-nums">
            +{pull.additions}
          </span>{" "}
          <span className="text-diff-removed tabular-nums">
            −{pull.deletions}
          </span>{" "}
          ·{" "}
          {ru
            ? `Файлов — ${pull.changedFiles}`
            : `${pull.changedFiles} ${pull.changedFiles === 1 ? "file" : "files"}`}
        </span>
        <LabelChips labels={pull.labels} className="flex flex-wrap" />
        <ThreadPills links={pullLinks} />
      </div>

      {compact ? (
        mainColumn
      ) : (
        <div className="flex flex-col gap-6 @min-[56rem]/github-detail:flex-row">
          {mainColumn}
          <aside className="flex w-full shrink-0 flex-col gap-5 @min-[56rem]/github-detail:w-56">
            <div className="flex flex-col gap-1">
              <SidebarHeading>{ru ? "Ревьюеры" : "Reviewers"}</SidebarHeading>
              <PullReviewersList pull={pull} />
            </div>
            <div className="flex flex-col gap-1">
              <SidebarHeading>
                {ru ? "Исполнители" : "Assignees"}
              </SidebarHeading>
              {pull.assignees.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {ru ? "Нет исполнителей" : "No one assigned"}
                </p>
              ) : (
                pull.assignees.map((login) => (
                  <p
                    key={login}
                    className="flex items-center gap-2 text-sm text-foreground"
                  >
                    <Avatar login={login} />
                    <span className="min-w-0 wrap-anywhere">{login}</span>
                  </p>
                ))
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <SidebarHeading>{ru ? "Метки" : "Labels"}</SidebarHeading>
              {pull.labels.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {ru ? "Нет меток" : "None yet"}
                </p>
              ) : (
                <LabelChips labels={pull.labels} className="flex flex-wrap" />
              )}
            </div>
            {pullLinks !== undefined && pullLinks.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <SidebarHeading>{ru ? "Агенты" : "Agents"}</SidebarHeading>
                <ThreadPills links={pullLinks} />
              </div>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}

function PullPickerList({
  onPick,
}: {
  onPick: (repo: string, number: number) => void;
}) {
  const ru = useContext(Russian);
  const { items, error, refetch } = useItems("pr");
  if (error !== null) return <RequestError message={error} onRetry={refetch} />;
  if (items === null) {
    return (
      <DelayedLoading>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-5/6" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      </DelayedLoading>
    );
  }
  const open = items.filter((item) => item.state === "OPEN");
  if (open.length === 0) {
    return (
      <EmptyState
        message={
          ru
            ? "В отслеживаемых репозиториях нет открытых PR."
            : "No open pull requests in the tracked repos."
        }
      />
    );
  }
  return (
    <div className="overflow-hidden rounded-lg bg-card">
      <div className="divide-y divide-border">
        {open.map((item) => (
          <button
            key={`${item.repo}#${item.number}`}
            type="button"
            className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-state-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            onClick={() => onPick(item.repo, item.number)}
          >
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              #{item.number}
            </span>
            <span className="min-w-0 flex-1 wrap-anywhere text-sm text-foreground">
              {item.title}
              <span className="block text-xs text-muted-foreground">
                {item.repo}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function PullPanelTab({ threadId }: ExperimentalThreadActionTabProps) {
  const ru = useUiPreference("appearance.language") === "ru";
  return (
    <Russian.Provider value={ru}>
      <ThreadPull key={threadId} threadId={threadId} />
    </Russian.Provider>
  );
}

function ThreadPull({ threadId }: { threadId: string }) {
  const ru = useContext(Russian);
  const rpc = useRpc<typeof githubRpcContract>();
  const [resolved, setResolved] = useState(false);
  const [selected, setSelected] = useState<{
    repo: string;
    number: number;
    environmentId: string | null;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    rpc.call("pullForThread", { threadId }).then(
      (result) => {
        if (cancelled) return;
        if (result.pull !== null) setSelected(result.pull);
        setResolved(true);
      },
      () => {
        if (!cancelled) setResolved(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [rpc, threadId]);

  if (!resolved) {
    return <DetailSkeleton />;
  }
  if (selected === null) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          {ru
            ? "Выбери PR для этого треда."
            : "Choose a pull request for this thread."}
        </p>
        <PullPickerList
          onPick={(repo, number) =>
            setSelected({ repo, number, environmentId: null })
          }
        />
      </div>
    );
  }
  return (
    <PullDetailView
      repo={selected.repo}
      number={selected.number}
      compact
      workspaceEnvironmentId={selected.environmentId}
      backLabel={ru ? "Все PR" : "All PRs"}
      onBack={() => setSelected(null)}
    />
  );
}

function NewIssueForm({
  repos,
  onCreated,
  onCancel,
}: {
  repos: RepoInfo[];
  onCreated: (repo: string, number: number | null) => void;
  onCancel: () => void;
}) {
  const rpc = useRpc<typeof githubRpcContract>();
  const ru = useContext(Russian);
  const [selectedRepo, setRepo] = useState<string | null>(null);
  const repo =
    selectedRepo === null
      ? (repos[0]?.repo ?? "")
      : repos.some((entry) => entry.repo === selectedRepo)
        ? selectedRepo
        : "";
  const repository = ru ? "Репозиторий" : "Repository";
  const titleLabel = ru ? "Заголовок" : "Title";
  const description = ru ? "Описание (Markdown)" : "Description (Markdown)";
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [creating, setCreating] = useState(false);

  const create = useCallback(() => {
    setCreating(true);
    rpc
      .call("createIssue", { repo, title, body })
      .then((result) => {
        toast.success(ru ? "Задача создана" : "Issue created");
        onCreated(repo, result.number);
      })
      .catch((err: unknown) => toast.error(errorText(err)))
      .finally(() => setCreating(false));
  }, [rpc, repo, title, body, onCreated, ru]);

  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <h2 className="text-base font-semibold text-foreground">
        {ru ? "Новая задача" : "New issue"}
      </h2>
      <Select value={repo} onValueChange={setRepo}>
        <SelectTrigger aria-label={repository} className="w-full">
          <SelectValue placeholder={repository} />
        </SelectTrigger>
        <SelectContent>
          {repos.map((entry) => (
            <SelectItem key={entry.repo} value={entry.repo}>
              {entry.repo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        aria-label={titleLabel}
        placeholder={titleLabel}
      />
      <Textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        aria-label={description}
        placeholder={description}
        rows={8}
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={creating || title.trim().length === 0 || repo.length === 0}
          onClick={create}
        >
          {ru
            ? creating
              ? "Создание…"
              : "Создать задачу"
            : creating
              ? "Creating…"
              : "Create issue"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {ru ? "Отмена" : "Cancel"}
        </Button>
      </div>
    </div>
  );
}

function useStatus(): { status: Status | null; refetch: () => void } {
  const rpc = useRpc<typeof githubRpcContract>();
  const [status, setStatus] = useState<Status | null>(null);
  const refetch = useCallback(() => {
    rpc.call("status").then(
      (result) => setStatus(result),
      () => {},
    );
  }, [rpc]);
  useEffect(() => {
    refetch();
  }, [refetch]);
  useRealtime("data-changed", refetch);
  return { status, refetch };
}

function PanelHeader() {
  const ru = useUiPreference("appearance.language") === "ru";
  const rpc = useRpc<typeof githubRpcContract>();
  const { status } = useStatus();
  const [syncing, setSyncing] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(() => {
    setSyncing(true);
    setFailed(false);
    rpc
      .call("refresh")
      .catch(() => {
        setFailed(true);
        toast.error(
          ru
            ? "Ошибка синхронизации. Проверь gh auth status."
            : "Sync failed. Check gh auth status.",
        );
      })
      .finally(() => setSyncing(false));
  }, [rpc, ru]);
  return (
    <>
      <span className="hidden text-xs text-muted-foreground @min-[40rem]/page-header:inline">
        {failed ? (
          ru ? (
            "Ошибка синхронизации. Проверь gh auth status."
          ) : (
            "Sync failed — check gh auth status"
          )
        ) : status === null ? (
          <DelayedLoading>{ru ? "Загрузка…" : "Loading…"}</DelayedLoading>
        ) : status.ghOk ? (
          ru ? (
            `Репозиториев — ${status.repos.length} · ${status.lastSyncedAt ? `обновлено ${relativeTime(status.lastSyncedAt, ru)}` : "нет обновлений"}`
          ) : (
            `${status.repos.length} repo${status.repos.length === 1 ? "" : "s"} · synced ${
              status.lastSyncedAt !== null
                ? relativeTime(status.lastSyncedAt, ru)
                : "never"
            }`
          )
        ) : status.ghState === "unavailable" ? (
          ru ? (
            "GitHub CLI недоступен. Повторяем попытку…"
          ) : (
            "GitHub CLI unavailable — retrying"
          )
        ) : ru ? (
          "Войди через gh auth login"
        ) : (
          "Sign in with gh auth login"
        )}
      </span>
      <Button
        size="sm"
        variant="outline"
        className="size-8 gap-1.5 px-0 @min-[32rem]/page-header:h-8 @min-[32rem]/page-header:w-auto @min-[32rem]/page-header:px-3"
        disabled={syncing}
        aria-busy={syncing}
        onClick={refresh}
        aria-label={
          ru
            ? syncing
              ? "Обновление данных GitHub"
              : "Обновить данные GitHub"
            : syncing
              ? "Syncing GitHub data"
              : "Refresh GitHub data"
        }
      >
        {syncing ? (
          <Icon
            name="Spinner"
            aria-hidden
            className="motion-safe:animate-spin"
          />
        ) : (
          <RefreshIcon />
        )}
        <span className="hidden @min-[32rem]/page-header:inline">
          {ru
            ? syncing
              ? "Обновление…"
              : "Обновить"
            : syncing
              ? "Syncing…"
              : "Refresh"}
        </span>
      </Button>
    </>
  );
}

const QUERY_KEY = "pult-plugin-github:query";
const DEFAULT_QUERY = "is:open ";

function GithubPanel({ subPath }: PluginNavPanelProps) {
  const ru = useUiPreference("appearance.language") === "ru";
  const [route, navigate] = useSubPathRoute(subPath);
  const { status } = useStatus();
  const [query, setQueryState] = useState<string>(() => {
    try {
      return window.localStorage.getItem(QUERY_KEY) ?? DEFAULT_QUERY;
    } catch {
      return DEFAULT_QUERY;
    }
  });
  const setQuery = useCallback((next: string) => {
    setQueryState(next);
    try {
      window.localStorage.setItem(QUERY_KEY, next);
    } catch {}
  }, []);

  return (
    <Russian.Provider value={ru}>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-5">
        <div className="mx-auto w-full max-w-5xl space-y-4">
          <GithubPanelBody
            route={route}
            navigate={navigate}
            status={status}
            query={query}
            setQuery={setQuery}
          />
        </div>
      </div>
    </Russian.Provider>
  );
}

function ListView({
  kind,
  query,
  setQuery,
  repos,
  onOpenItem,
}: {
  kind: "issue" | "pr";
  query: string;
  setQuery: (query: string) => void;
  repos: RepoInfo[];
  onOpenItem: (repo: string, number: number) => void;
}) {
  const { items, error, refetch } = useItems(kind);
  const viewer = useViewer();
  const parsed = useMemo(() => parseQuery(query), [query]);
  const filtered = useMemo(
    () =>
      items === null
        ? null
        : items.filter((item) => matchesQuery(item, parsed, viewer)),
    [items, parsed, viewer],
  );
  return (
    <>
      <FilterBar
        value={query}
        onChange={setQuery}
        items={items}
        repos={repos}
        kind={kind}
      />
      <ItemsTable
        kind={kind}
        items={filtered}
        error={error}
        onRetry={refetch}
        hasFilter={query.trim().length > 0}
        onOpenItem={onOpenItem}
      />
    </>
  );
}

function GithubPanelBody({
  route,
  navigate,
  status,
  query,
  setQuery,
}: {
  route: Route;
  navigate: (route: Route) => void;
  status: Status | null;
  query: string;
  setQuery: (query: string) => void;
}) {
  const ru = useContext(Russian);
  const openItem = useCallback(
    (itemKind: "issue" | "pr", repo: string, number: number) => {
      navigate(
        itemKind === "pr"
          ? { view: "pull", repo, number }
          : { view: "issue", repo, number },
      );
    },
    [navigate],
  );
  if (status !== null && status.ghState === "unavailable") {
    return (
      <EmptyState
        message={
          ru
            ? `GitHub CLI не смог подключиться к GitHub. Проверь сеть и связку ключей. Плагин повторит попытку. ${status.ghError ?? ""}`
            : `GitHub CLI could not reach GitHub. Check your network or keychain; the plugin retries by itself. (${status.ghError ?? ""})`
        }
      />
    );
  }
  if (status !== null && !status.ghOk) {
    return (
      <EmptyState
        message={
          ru
            ? `Установи GitHub CLI с cli.github.com, выполни gh auth login и перезагрузи плагин. ${status.ghError ?? ""}`
            : `GitHub CLI is not available or not authenticated. Install it from cli.github.com, run \`gh auth login\`, then reload the plugin. (${status.ghError ?? ""})`
        }
      />
    );
  }
  if (status !== null && status.repos.length === 0) {
    return (
      <EmptyState
        message={
          ru
            ? "Пока нет репозиториев GitHub. Создай проект с origin на GitHub или добавь репозитории в настройку extraRepos."
            : "No GitHub repos tracked yet. Create a Pult project whose checkout has a GitHub origin remote, or add repos via the extraRepos plugin setting."
        }
      />
    );
  }

  if (route.view === "issue") {
    return (
      <IssueDetailView
        key={route.repo + "#" + route.number}
        repo={route.repo}
        number={route.number}
        onBack={() => navigate({ view: "issues" })}
      />
    );
  }
  if (route.view === "pull") {
    return (
      <PullDetailView
        key={route.repo + "#" + route.number}
        repo={route.repo}
        number={route.number}
        onBack={() => navigate({ view: "pulls" })}
      />
    );
  }
  if (route.view === "new") {
    return (
      <NewIssueForm
        repos={status?.repos ?? []}
        onCreated={(repo, number) =>
          navigate(
            number !== null
              ? { view: "issue", repo, number }
              : { view: "issues" },
          )
        }
        onCancel={() => navigate({ view: "issues" })}
      />
    );
  }

  const kind = route.view === "pulls" ? "pr" : "issue";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={route.view}
          onValueChange={(value) => {
            navigate(
              value === "pulls" ? { view: "pulls" } : { view: "issues" },
            );
          }}
        >
          <TabsList aria-label="GitHub" className="h-auto min-h-9 flex-wrap">
            <TabsTrigger value="issues" className="transition-colors">
              {ru ? "Задачи" : "Issues"}
            </TabsTrigger>
            <TabsTrigger value="pulls" className="transition-colors">
              {ru ? "PR" : "Pull requests"}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex-1" />
        {route.view === "issues" ? (
          <Button size="sm" onClick={() => navigate({ view: "new" })}>
            {ru ? "Новая задача" : "New issue"}
          </Button>
        ) : null}
      </div>

      <ListView
        key={kind}
        kind={kind}
        query={query}
        setQuery={setQuery}
        repos={status?.repos ?? []}
        onOpenItem={(repo, number) => openItem(kind, repo, number)}
      />
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "github",
    title: "GitHub",
    icon: "Github",
    path: "github",
    component: GithubPanel,
    headerContent: PanelHeader,
  });
  app.slots.experimental_tab({
    context: { kind: "thread" },
    availability: "action",
    id: "pull",
    title: "GitHub PR",
    icon: "Github",
    component: PullPanelTab,
  });
});
