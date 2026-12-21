import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { experimental_Icon as Icon } from "@pult/plugin-sdk/app";
import { COARSE_POINTER_TEXT_BASE_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS } from "@/components/ui/hover-reveal";
import { observeSharedResize } from "@/lib/shared-resize-observer";
import { cn } from "@/lib/utils";
import {
  definePluginApp,
  experimental_matchesShortcutKey as matchesShortcutKey,
  experimental_usePluginId,
  experimental_useUiPreference,
  Markdown,
  usePultContext,
  useComposer,
  useRpc,
  type ComposerDraft,
  type ComposerDraftReplacement,
  type ComposerInsertPart,
  type PluginComposerScope,
  type StandardSchemaV1InferOutput,
} from "@pult/plugin-sdk/app";
import {
  promptScopeSchema,
  type PromptScope,
  type PromptSnippet,
  type RecentPromptRow,
  type StarredPromptRow,
  type promptLibraryRpcContract,
} from "./contract.js";
import { isImeComposing, isNonImeKey } from "@/lib/ime-keyboard";

const POPUP_ID = "prompt-library";

type SearchResult = StandardSchemaV1InferOutput<
  (typeof promptLibraryRpcContract)["search"]["output"]
> & { query: string };

type ComposerKind = "new-thread" | "follow-up";

type Row =
  | { kind: "star-draft"; key: string }
  | { kind: "starred"; key: string; row: StarredPromptRow }
  | { kind: "recent"; key: string; row: RecentPromptRow };

const TWO_PANE_MIN_WIDTH = 560;
const SEARCH_TIMEOUT_MS = 5_000;
const SLOW_SEARCH_MS = 300;

const SCOPE_LABELS: Record<PromptScope, string> = {
  thread: "Thread",
  project: "Project",
  global: "All",
};

const RUSSIAN_SCOPES: Record<PromptScope, string> = {
  thread: "Тред",
  project: "Проект",
  global: "Все",
};

function composerKind(scope: PluginComposerScope): ComposerKind {
  return scope.kind === "new-thread" ? "new-thread" : "follow-up";
}

function scopesFor(kind: ComposerKind): PromptScope[] {
  return kind === "new-thread"
    ? ["project", "global"]
    : ["thread", "project", "global"];
}

function scopeStorageKey(pluginId: string, kind: ComposerKind): string {
  return `${pluginId}:scope:${kind}`;
}

function readStickyScope(pluginId: string, kind: ComposerKind): PromptScope {
  try {
    const stored = promptScopeSchema.safeParse(
      window.localStorage.getItem(scopeStorageKey(pluginId, kind)),
    );
    return stored.success && scopesFor(kind).includes(stored.data)
      ? stored.data
      : "global";
  } catch {
    return "global";
  }
}

function scopeTargets(
  scope: PluginComposerScope,
  contextProjectId: string | null,
): { projectId: string | null; threadId: string | null } {
  switch (scope.kind) {
    case "thread":
    case "queued-message":
      return { projectId: contextProjectId, threadId: scope.threadId };
    case "new-thread":
      return { projectId: scope.projectId, threadId: null };
  }
}

const relativeRussian = new Intl.RelativeTimeFormat("ru", { style: "short" });
const russianPlurals = new Intl.PluralRules("ru");

function formatLength(length: number, ru: boolean) {
  if (!ru)
    return `${length.toLocaleString("en")} ${length === 1 ? "character" : "characters"}`;
  const form = russianPlurals.select(length);
  return `${length.toLocaleString("ru")} ${form === "one" ? "символ" : form === "few" ? "символа" : "символов"}`;
}

function formatAge(timestamp: number, now: number, ru: boolean): string {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return ru ? "только что" : "just now";
  if (minutes < 60)
    return ru ? relativeRussian.format(-minutes, "minute") : `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return ru ? relativeRussian.format(-hours, "hour") : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30)
    return ru ? relativeRussian.format(-days, "day") : `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(ru ? "ru" : "en");
}

function isStarShortcut(event: ReactKeyboardEvent): boolean {
  return (
    matchesShortcutKey(event, "s") &&
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey
  );
}

function insertParts(prompt: ComposerDraft): ComposerInsertPart[] {
  const parts: ComposerInsertPart[] = [];
  let cursor = 0;
  for (const mention of [...prompt.mentions].sort(
    (left, right) => left.from - right.from,
  )) {
    if (mention.from < cursor) continue;
    if (mention.from > cursor)
      parts.push(prompt.text.slice(cursor, mention.from));
    parts.push(mention);
    cursor = mention.to;
  }
  if (cursor < prompt.text.length) parts.push(prompt.text.slice(cursor));
  return parts;
}

function Snippet({ snippet }: { snippet: PromptSnippet }) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of snippet.highlights) {
    if (start > cursor) parts.push(snippet.text.slice(cursor, start));
    parts.push(
      <span key={start} className="font-semibold text-foreground">
        {snippet.text.slice(start, end)}
      </span>,
    );
    cursor = end;
  }
  parts.push(snippet.text.slice(cursor));
  return <span className="w-full truncate text-foreground">{parts}</span>;
}

function SectionHeader({ children }: { children: string }) {
  return (
    <div className="sticky -top-1 z-10 bg-popover px-2 pb-1 pt-2 text-xs font-medium text-subtle-foreground">
      {children}
    </div>
  );
}

function PromptTitleEditor({
  id,
  title,
  editing,
  onEditingChange,
  onSaved,
}: {
  id: string;
  title: string | null;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onSaved: () => void;
}) {
  const rpc = useRpc<typeof promptLibraryRpcContract>();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(title ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (error !== null) inputRef.current?.focus();
  }, [error]);
  const cancel = () => {
    setValue(title ?? "");
    setError(null);
    onEditingChange(false);
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await rpc.call("setTitle", { id, title: value });
      onEditingChange(false);
      onSaved();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };
  if (title === null && !editing) return null;
  return (
    <div className="border-b border-border px-3 py-2">
      {editing ? (
        <div>
          <input
            autoFocus
            ref={inputRef}
            aria-label={ru ? "Название промпта" : "Prompt title"}
            aria-describedby={error === null ? undefined : errorId}
            maxLength={120}
            placeholder={ru ? "Добавить название" : "Add title"}
            value={value}
            disabled={saving}
            onChange={(event) => {
              setError(null);
              setValue(event.target.value);
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (isNonImeKey(event, "Enter")) {
                event.preventDefault();
                void save();
              } else if (isNonImeKey(event, "Escape")) {
                event.preventDefault();
                if (!saving) cancel();
              }
            }}
            className={cn(
              "w-full rounded border border-border bg-transparent px-2 py-1 text-foreground focus:border-ring focus-visible:ring-1 focus-visible:ring-ring",
              COARSE_POINTER_TEXT_BASE_CLASS,
            )}
          />
          <div className="mt-1 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="rounded px-2 py-1 text-xs hover:bg-state-hover"
            >
              {saving
                ? ru
                  ? "Сохранение…"
                  : "Saving…"
                : ru
                  ? "Сохранить название"
                  : "Save title"}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={cancel}
              className="rounded px-2 py-1 text-xs hover:bg-state-hover"
            >
              {ru ? "Отмена" : "Cancel"}
            </button>
          </div>
          {error === null ? null : (
            <p
              id={errorId}
              role="alert"
              className="mt-1 wrap-anywhere text-xs text-destructive-text"
            >
              {ru
                ? "Не удалось сохранить название. Попробуй ещё раз."
                : "Couldn’t save the title. Try again."}{" "}
              <span>{error}</span>
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          aria-label={ru ? "Изменить название" : "Edit title"}
          onClick={() => onEditingChange(true)}
          className="flex w-full items-center gap-2 rounded text-left text-sm font-medium text-foreground hover:bg-state-hover"
        >
          <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
          <Icon
            name="Edit"
            className="size-3.5 shrink-0 text-muted-foreground"
          />
        </button>
      )}
    </div>
  );
}

function PromptLibraryPopup() {
  const composer = useComposer();
  const rpc = useRpc<typeof promptLibraryRpcContract>();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const resultsId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pluginId = experimental_usePluginId();
  const context = usePultContext();
  const kind = composerKind(composer.scope);
  const targets = scopeTargets(composer.scope, context.projectId);
  const availableScopes = scopesFor(kind).filter(
    (scope) =>
      (scope !== "thread" || targets.threadId !== null) &&
      (scope !== "project" || targets.projectId !== null),
  );
  const [query, setQuery] = useState("");
  const [preferredScope, setPreferredScope] = useState(() =>
    readStickyScope(pluginId, kind),
  );
  const scope = availableScopes.includes(preferredScope)
    ? preferredScope
    : "global";
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starError, setStarError] = useState<{
    message: string;
    retry: () => void;
  } | null>(null);
  const retryHistoryRef = useRef(false);
  const pendingHistoryQueryRef = useRef<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [isSearching, setIsSearching] = useState(true);
  const [isSlowSearch, setIsSlowSearch] = useState(false);
  const isLoading = error === null && (isSearching || result?.loading === true);

  useEffect(() => {
    if (!isLoading) {
      setIsSlowSearch(false);
      return;
    }
    const timer = window.setTimeout(
      () => setIsSlowSearch(true),
      SLOW_SEARCH_MS,
    );
    return () => window.clearTimeout(timer);
  }, [isLoading]);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const [editingTitleKey, setEditingTitleKey] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [twoPane, setTwoPane] = useState(true);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const readTwoPane = () =>
      root.getBoundingClientRect().width >= TWO_PANE_MIN_WIDTH;
    setTwoPane(readTwoPane());
    return observeSharedResize(root, { read: readTwoPane, write: setTwoPane });
  }, []);

  useEffect(() => {
    let pending = true;
    let timeout: number | undefined;
    let poll: number | undefined;
    const finish = (apply: () => void) => {
      if (!pending) return;
      pending = false;
      window.clearTimeout(timeout);
      setIsSearching(false);
      apply();
    };
    const search = async () => {
      setError(null);
      setIsSearching(true);
      timeout = window.setTimeout(
        () =>
          finish(() =>
            setError(
              ru
                ? "Промпты не загрузились вовремя. Попробуй ещё раз."
                : "Loading prompts timed out. Try again.",
            ),
          ),
        SEARCH_TIMEOUT_MS,
      );
      try {
        const next = await rpc.call("search", {
          query,
          scope,
          projectId: targets.projectId,
          threadId: targets.threadId,
          composer: kind,
          waitForHistory: false,
          refreshHistory:
            retryHistoryRef.current || pendingHistoryQueryRef.current !== query,
        });
        finish(() => {
          retryHistoryRef.current = false;
          pendingHistoryQueryRef.current = next.loading ? query : null;
          setResult({ ...next, query });
          if (next.historyError !== null)
            setError(
              ru
                ? `История недоступна. ${next.historyError}`
                : `History unavailable: ${next.historyError}`,
            );
          if (next.loading)
            poll = window.setTimeout(
              () => setReloadCount((count) => count + 1),
              250,
            );
        });
      } catch (cause: unknown) {
        const reason = cause instanceof Error ? cause.message : String(cause);
        finish(() =>
          setError(
            ru
              ? `Не удалось загрузить промпты. ${reason}`
              : `Couldn’t load prompts. ${reason}`,
          ),
        );
      }
    };
    const handle = window.setTimeout(
      () => void search(),
      query.length === 0 ? 0 : 60,
    );
    return () => {
      pending = false;
      window.clearTimeout(handle);
      window.clearTimeout(timeout);
      window.clearTimeout(poll);
    };
  }, [
    kind,
    query,
    reloadCount,
    rpc,
    ru,
    scope,
    targets.projectId,
    targets.threadId,
  ]);

  const draftText = composer.draft.text.trim();
  const draftIsStarred =
    result?.prompts.some(
      (row) => row.kind === "starred" && row.prompt.text.trim() === draftText,
    ) ?? false;
  const ranked = result !== null && result.query.trim().length > 0;
  const rows: Row[] = [
    ...(draftText.length > 0 && !draftIsStarred && query.length === 0
      ? [{ kind: "star-draft", key: "star-draft" } as const]
      : []),
    ...(result?.prompts ?? []).map((row): Row => {
      const key = ranked
        ? `prompt:${row.prompt.text}`
        : `${row.kind}:${row.id}`;
      return row.kind === "starred"
        ? { kind: "starred", key, row }
        : { kind: "recent", key, row };
    }),
  ];
  const activeIndex = Math.max(
    rows.findIndex((row) => row.key === highlightedKey),
    0,
  );
  const activeRow = rows[activeIndex];
  const activeKey = activeRow?.key ?? null;
  if (highlightedKey !== activeKey) {
    setHighlightedKey(activeKey);
    setEditingTitleKey(null);
    setPreviewOpen(false);
  }
  const previewRow = twoPane || previewOpen ? activeRow : undefined;
  const showList = twoPane || previewRow === undefined;
  useEffect(() => {
    if (!showList) contentRef.current?.focus();
  }, [showList]);

  useEffect(() => {
    rowRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, showList]);

  const reload = () => setReloadCount((count) => count + 1);

  const changeScope = (next: PromptScope) => {
    setStarError(null);
    setPreferredScope(next);
    setHighlightedKey(null);
    try {
      window.localStorage.setItem(scopeStorageKey(pluginId, kind), next);
    } catch {}
  };

  const changeStar = async (request: () => Promise<unknown>) => {
    setStarError(null);
    try {
      await request();
      reload();
    } catch (cause) {
      setStarError({
        message: cause instanceof Error ? cause.message : String(cause),
        retry: () => void changeStar(request),
      });
    }
  };

  const starPrompt = ({ text, mentions }: ComposerDraft) => {
    void changeStar(() => rpc.call("star", { prompt: { text, mentions } }));
  };

  const unstar = (id: string) => {
    void changeStar(() => rpc.call("unstar", { id }));
  };

  const toggleStar = (row: Row) => {
    if (row.kind === "star-draft") {
      starPrompt(composer.draft);
    } else if (row.kind === "starred") {
      unstar(row.row.id);
    } else if (row.row.starredId !== null) {
      unstar(row.row.starredId);
    } else {
      starPrompt(row.row.prompt);
    }
  };

  const insertPrompt = (prompt: ComposerDraftReplacement) => {
    if (composer.isEmpty) {
      composer.replace({
        text: prompt.text,
        mentions: prompt.mentions,
        attachments: prompt.attachments ?? [],
      });
    } else {
      composer.insert(insertParts(prompt));
    }
    composer.experimental_closePopup();
    void rpc.call("recordInsertion").catch(() => {});
  };

  const activate = (row: Row) => {
    if (row.kind === "star-draft") {
      starPrompt(composer.draft);
      return;
    }
    if (row.kind === "starred") {
      void rpc.call("markUsed", { id: row.row.id }).catch(() => {});
    }
    insertPrompt(row.row.prompt);
  };

  const choose = (row: Row) => {
    setHighlightedKey(row.key);
    if (row.kind === "star-draft") {
      activate(row);
    } else {
      setPreviewOpen(!twoPane);
    }
  };

  const moveScope = (step: number) => {
    const index = availableScopes.indexOf(scope);
    const next =
      (index + step + availableScopes.length) % availableScopes.length;
    changeScope(availableScopes[next]);
    rootRef.current
      ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [next]?.focus();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    const row = rows[activeIndex];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (rows.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = rows[(activeIndex + step + rows.length) % rows.length];
      if (next !== undefined) setHighlightedKey(next.key);
    } else if (isNonImeKey(event, "Enter")) {
      event.preventDefault();
      if (row !== undefined) activate(row);
    } else if (event.key === "Tab" && rows.length > 0 && !error && !starError) {
      event.preventDefault();
      moveScope(event.shiftKey ? -1 : 1);
    } else if (isStarShortcut(event)) {
      event.preventDefault();
      if (row !== undefined) toggleStar(row);
    }
  };

  const isStarred = (row: Row) =>
    row.kind === "starred" ||
    (row.kind === "recent" && row.row.starredId !== null);

  const metaFor = (row: Row) =>
    row.kind === "recent"
      ? [
          row.row.projectId !== targets.projectId ? row.row.projectName : null,
          formatAge(row.row.createdAt, now, ru),
        ]
          .filter((part) => part !== null)
          .join(" · ")
      : row.kind === "starred"
        ? row.row.lastUsedAt === null
          ? `${ru ? "Добавлено в избранное" : "Starred"} ${formatAge(row.row.createdAt, now, ru)}`
          : `${ru ? "Использовано" : "Used"} ${formatAge(row.row.lastUsedAt, now, ru)}`
        : null;

  const renderRow = (row: Row, index: number) => {
    const starLabel = isStarred(row)
      ? ru
        ? "Убрать из избранного"
        : "Unstar"
      : ru
        ? "Добавить в избранное"
        : "Star prompt";
    const selected = index === activeIndex;
    const starred = isStarred(row);
    const meta = metaFor(row);
    return (
      <div
        ref={(element) => {
          rowRefs.current[index] = element;
        }}
        id={`${resultsId}-${index}`}
        role="option"
        aria-selected={selected}
        className={cn(
          "group relative flex select-none items-center gap-1 rounded px-2 py-1.5 text-xs",
          selected ? "bg-state-active font-medium" : "hover:bg-state-hover",
        )}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left after:absolute after:inset-0 after:rounded after:content-['']"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(row)}
        >
          {row.kind === "star-draft" ? (
            <span className="flex items-center gap-1.5 text-foreground">
              <Icon name="Star" className="size-3.5 text-subtle-foreground" />
              {ru ? "Добавить черновик в избранное" : "Star current draft"}
            </span>
          ) : (
            <>
              {row.kind === "starred" && row.row.titleSnippet !== null ? (
                <span className="w-full truncate font-medium">
                  <Snippet snippet={row.row.titleSnippet} />
                </span>
              ) : null}
              <Snippet snippet={row.row.snippet} />
            </>
          )}
          {meta === null ? null : (
            <span className="w-full truncate text-2xs text-subtle-foreground">
              {meta}
            </span>
          )}
        </button>
        {row.kind === "star-draft" ? null : (
          <button
            type="button"
            aria-label={starLabel}
            aria-pressed={starred}
            title={starLabel}
            className={cn(
              "relative flex size-6 shrink-0 items-center justify-center rounded text-subtle-foreground hover:text-foreground",
              !(selected || starred) && [
                "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                HOVER_REVEAL_NO_HOVER_VISIBLE_CLASS,
              ],
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => toggleStar(row)}
          >
            <Icon
              name="Star"
              className={cn("size-3.5", starred && "fill-current")}
            />
          </button>
        )}
      </div>
    );
  };

  const starredStart = ranked
    ? -1
    : rows.findIndex((row) => row.kind === "starred");
  const recentStart = ranked
    ? -1
    : rows.findIndex((row) => row.kind === "recent");

  const renderPreview = (row: Row) => {
    const starred = isStarred(row);
    const content =
      row.kind === "star-draft" ? composer.draft.text : row.row.prompt.text;
    const meta = metaFor(row);
    const titleKey =
      row.kind === "starred" ? `${row.row.id}:${row.row.title}` : null;
    const editingTitle = titleKey !== null && editingTitleKey === titleKey;
    return (
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        aria-label={ru ? "Предпросмотр промпта" : "Prompt preview"}
        role="region"
      >
        {twoPane ? null : (
          <div className="flex items-center border-b border-border px-1 py-1">
            <button
              type="button"
              className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setPreviewOpen(false)}
            >
              <Icon name="ArrowLeft" className="size-3.5" />
              {ru ? "Назад" : "Back"}
            </button>
          </div>
        )}
        {row.kind === "starred" ? (
          <PromptTitleEditor
            key={`${row.row.id}:${row.row.title}`}
            id={row.row.id}
            title={row.row.title}
            editing={editingTitle}
            onEditingChange={(editing) => {
              setEditingTitleKey(editing ? titleKey : null);
              if (!editing) (searchRef.current ?? contentRef.current)?.focus();
            }}
            onSaved={reload}
          />
        ) : null}
        <div
          key={row.key}
          ref={contentRef}
          tabIndex={0}
          role="group"
          aria-label={ru ? "Текст промпта" : "Prompt text"}
          className="min-h-24 flex-1 overflow-y-auto overscroll-contain wrap-anywhere px-3 py-2 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || isImeComposing(event))
              return;
            if (isNonImeKey(event, "Enter")) {
              event.preventDefault();
              activate(row);
            } else if (isStarShortcut(event)) {
              event.preventDefault();
              toggleStar(row);
            }
          }}
        >
          <Markdown content={content} className="text-sm" />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-3 py-1.5">
          <span className="min-w-0 flex-auto wrap-anywhere text-xs tabular-nums text-subtle-foreground">
            {meta ?? formatLength(content.length, ru)}
          </span>
          {row.kind === "starred" && row.row.title === null && !editingTitle ? (
            <button
              type="button"
              className="shrink-0 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground"
              onClick={() => setEditingTitleKey(titleKey)}
            >
              {ru ? "Добавить название" : "Add title"}
            </button>
          ) : null}
          {row.kind === "star-draft" ? (
            <button
              type="button"
              className="rounded bg-state-active px-2 py-1 text-xs text-foreground hover:bg-state-hover"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => activate(row)}
            >
              {ru ? "Добавить черновик в избранное" : "Star draft"}
            </button>
          ) : (
            <>
              <button
                type="button"
                aria-pressed={starred}
                className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-state-hover hover:text-foreground"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => toggleStar(row)}
              >
                <Icon
                  name="Star"
                  className={cn("size-3.5", starred && "fill-current")}
                />
                {starred
                  ? ru
                    ? "В избранном"
                    : "Starred"
                  : ru
                    ? "В избранное"
                    : "Star"}
              </button>
              <button
                type="button"
                className="rounded bg-state-active px-2 py-1 text-xs text-foreground hover:bg-state-hover"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => activate(row)}
              >
                {ru ? "Вставить" : "Insert"}
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const alert =
    starError !== null || error !== null ? (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs"
      >
        <span className="min-w-0 flex-1 wrap-anywhere text-destructive-text">
          {starError
            ? ru
              ? `Не удалось обновить избранное. ${starError.message}`
              : `Couldn’t update favorites. ${starError.message}`
            : error}
        </span>
        <button
          type="button"
          className="rounded px-2 py-1 text-foreground hover:bg-state-hover"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            (searchRef.current ?? contentRef.current)?.focus();
            if (starError) {
              starError.retry();
              return;
            }
            retryHistoryRef.current = true;
            reload();
          }}
        >
          {ru ? "Повторить" : "Retry"}
        </button>
      </div>
    ) : null;

  return (
    <div
      ref={rootRef}
      className="flex h-96 max-h-[75dvh] min-w-0"
      onKeyDown={(event) => {
        if (!isNonImeKey(event, "Escape") || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        if (!showList) setPreviewOpen(false);
        else composer.experimental_closePopup();
      }}
    >
      {showList ? (
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-col overflow-y-auto overscroll-contain",
            twoPane && previewRow
              ? "w-2/5 shrink-0 border-e border-border"
              : "flex-1",
          )}
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
            <div className="flex min-w-0 flex-1 basis-32 items-center gap-2">
              <Icon
                name={isSlowSearch ? "Spinner" : "Search"}
                aria-label={
                  isSlowSearch
                    ? ru
                      ? "Ищем промпты"
                      : "Searching prompts"
                    : undefined
                }
                className={cn(
                  "size-3.5 shrink-0 text-muted-foreground",
                  isSlowSearch && "motion-safe:animate-spin",
                )}
              />
              <input
                autoFocus
                ref={searchRef}
                aria-label={ru ? "Поиск промптов" : "Search prompts"}
                aria-controls={resultsId}
                aria-activedescendant={
                  activeRow ? `${resultsId}-${activeIndex}` : undefined
                }
                placeholder={ru ? "Поиск промптов" : "Search prompts"}
                value={query}
                onChange={(event) => {
                  setStarError(null);
                  setQuery(event.target.value);
                  setHighlightedKey(null);
                }}
                onKeyDown={handleKeyDown}
                className={cn(
                  "min-w-0 flex-1 rounded bg-transparent text-foreground placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring",
                  COARSE_POINTER_TEXT_BASE_CLASS,
                )}
              />
            </div>
            <div
              role="radiogroup"
              aria-label={ru ? "Область поиска" : "Search scope"}
              className="flex flex-wrap items-center gap-0.5"
            >
              {availableScopes.map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={option === scope}
                  tabIndex={option === scope ? 0 : -1}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                      event.preventDefault();
                      moveScope(-1);
                    } else if (
                      event.key === "ArrowRight" ||
                      event.key === "ArrowDown"
                    ) {
                      event.preventDefault();
                      moveScope(1);
                    }
                  }}
                  className={cn(
                    "min-h-6 rounded px-1.5 py-0.5 text-xs",
                    option === scope
                      ? "bg-state-active font-medium text-foreground"
                      : "text-muted-foreground hover:bg-state-hover",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    changeScope(option);
                    searchRef.current?.focus();
                  }}
                >
                  {ru ? RUSSIAN_SCOPES[option] : SCOPE_LABELS[option]}
                </button>
              ))}
            </div>
          </div>
          {alert}
          <div
            id={resultsId}
            role="listbox"
            aria-label={ru ? "Промпты" : "Prompts"}
            aria-busy={isLoading}
            className="min-h-24 flex-1 scroll-pt-8 overflow-y-auto overscroll-contain p-1"
          >
            {rows.length === 0 ? (
              result !== null && !isLoading && error === null ? (
                <div
                  role="status"
                  className="space-y-1 px-3 py-2 text-xs text-muted-foreground"
                >
                  <p>{ru ? "Промпты не найдены" : "No prompts found"}</p>
                  {query.length > 0 ? (
                    <button
                      type="button"
                      className="rounded py-1 text-foreground underline underline-offset-2"
                      onClick={() => {
                        setQuery("");
                        searchRef.current?.focus();
                      }}
                    >
                      {ru ? "Очистить поиск" : "Clear search"}
                    </button>
                  ) : (
                    <p>
                      {ru
                        ? "Здесь появятся отправленные сообщения и избранные промпты."
                        : "Sent messages and starred prompts will appear here."}
                    </p>
                  )}
                </div>
              ) : null
            ) : (
              rows.map((row, index) => (
                <Fragment key={row.key}>
                  {index === starredStart ? (
                    <SectionHeader>
                      {ru ? "Избранное" : "Starred"}
                    </SectionHeader>
                  ) : null}
                  {index === recentStart ? (
                    <SectionHeader>{ru ? "Недавние" : "Recent"}</SectionHeader>
                  ) : null}
                  {renderRow(row, index)}
                </Fragment>
              ))
            )}
          </div>
        </div>
      ) : null}
      {previewRow !== undefined ? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          {!showList && alert}
          {renderPreview(previewRow)}
        </div>
      ) : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.composer.customize({
    id: POPUP_ID,
    experimental_popups: [
      { id: POPUP_ID, label: "Prompts…", component: PromptLibraryPopup },
    ],
    plusMenu: [
      {
        id: "open",
        label: "Prompts…",
        icon: "Clock",
        run: ({ composer }) => {
          composer.experimental_openPopup(POPUP_ID);
        },
      },
    ],
  });
  app.composer.experimental_registerCommand({
    id: "search-prompts",
    title: "Search prompts",
    defaultShortcut: { key: "r", control: true },
    run: ({ composer }) => {
      composer.experimental_openPopup(POPUP_ID);
    },
  });
});
