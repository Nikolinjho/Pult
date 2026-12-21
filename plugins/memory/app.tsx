import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  definePluginApp,
  experimental_useUiPreference,
  useRpc,
  type PluginRpcResult,
} from "@pult/plugin-sdk/app";
import type { memoryRpcContract } from "./server.js";
import { isMemoryKind, MEMORY_KINDS } from "./memory-kinds.js";
import { Button } from "@/components/ui/button";
import { COARSE_POINTER_TEXT_BASE_CLASS } from "@/components/ui/coarse-pointer-sizing";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type MemoryRecord = PluginRpcResult<
  (typeof memoryRpcContract)["listMemories"]
>["memories"][number];

const kindNames: Record<MemoryRecord["kind"], string> = {
  fact: "Факт",
  preference: "Предпочтение",
  decision: "Решение",
  procedure: "Процедура",
  episode: "Событие",
  reference: "Справка",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function MemoryEditor({
  memory,
  onCancel,
  onSaved,
  saving,
  setSaving,
}: {
  memory: MemoryRecord;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onCancel: () => void;
  onSaved: (memory: MemoryRecord) => void;
}) {
  const rpc = useRpc<typeof memoryRpcContract>();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const [draft, setDraft] = useState({
    ...memory,
    importance: String(memory.importance),
  });
  const [tags, setTags] = useState(memory.tags.join(", "));
  const [error, setError] = useState<{
    field?: string;
    message: string;
  } | null>(null);
  const errorId = useId();
  const fieldProps = (name: string, extraClass = "") => ({
    name,
    "aria-invalid": error?.field === name || undefined,
    "aria-describedby": error?.field === name ? errorId : undefined,
    className: `text-foreground aria-invalid:border-destructive ${extraClass}`,
  });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    function invalid(field: string, message: string) {
      setError({ field, message });
      const control = form.elements.namedItem(field);
      if (control instanceof HTMLElement) control.focus();
    }

    if (!draft.summary.trim())
      return invalid(
        "summary",
        ru ? "Добавь краткое описание." : "Enter a summary.",
      );
    if (!draft.details.trim())
      return invalid(
        "details",
        ru ? "Добавь подробности." : "Enter the details.",
      );
    const importance = Number(draft.importance);
    if (
      !draft.importance ||
      !Number.isInteger(importance) ||
      importance < 0 ||
      importance > 100
    )
      return invalid(
        "importance",
        ru
          ? "Укажи важность целым числом от 0 до 100."
          : "Enter a whole number from 0 to 100 for importance.",
      );
    setSaving(true);
    setError(null);
    try {
      const result = await rpc.call("updateMemory", {
        id: draft.id,
        expectedVersion: draft.version,
        summary: draft.summary,
        details: draft.details,
        kind: draft.kind,
        tags: tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        importance,
        pinned: draft.pinned,
      });
      onSaved(result.memory);
    } catch (cause) {
      const reason = errorMessage(cause);
      setError({
        message: ru
          ? `Не удалось сохранить запись. Проверь данные и попробуй снова. ${reason}`
          : `Couldn’t save the memory. Check the fields and try again. ${reason}`,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void save(event)}
      onChange={(event) => {
        if (
          event.target instanceof HTMLElement &&
          error?.field === event.target.getAttribute("name")
        )
          setError(null);
      }}
    >
      <fieldset
        disabled={saving}
        className="@container/memory-editor min-w-0 space-y-3 border-0 p-0"
      >
        <div className="grid gap-3 @min-[36rem]/memory-editor:grid-cols-2">
          <label className="space-y-1 text-xs text-muted-foreground">
            {ru ? "Краткое описание" : "Summary"}
            <Input
              autoFocus
              required
              {...fieldProps("summary")}
              aria-label={ru ? "Краткое описание" : "Memory summary"}
              value={draft.summary}
              maxLength={400}
              onChange={(event) =>
                setDraft({ ...draft, summary: event.target.value })
              }
            />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            {ru ? "Теги" : "Tags"}
            <Input
              {...fieldProps("tags")}
              aria-label={ru ? "Теги" : "Memory tags"}
              value={tags}
              placeholder={ru ? "Теги через запятую" : "Comma-separated tags"}
              onChange={(event) => setTags(event.target.value)}
            />
          </label>
        </div>
        <label className="block space-y-1 text-xs text-muted-foreground">
          {ru ? "Подробности" : "Details"}
          <Textarea
            required
            {...fieldProps("details", "min-h-28 resize-y")}
            aria-label={ru ? "Подробности" : "Memory details"}
            value={draft.details}
            maxLength={16_000}
            onChange={(event) =>
              setDraft({ ...draft, details: event.target.value })
            }
          />
        </label>
        <div className="grid gap-3 @min-[32rem]/memory-editor:grid-cols-3">
          <label className="space-y-1 text-xs text-muted-foreground">
            {ru ? "Тип" : "Kind"}
            <select
              aria-label={ru ? "Тип" : "Memory kind"}
              value={draft.kind}
              className={`flex h-9 w-full rounded-md border border-input bg-background px-3 text-foreground ${COARSE_POINTER_TEXT_BASE_CLASS}`}
              onChange={(event) => {
                if (isMemoryKind(event.target.value)) {
                  setDraft({ ...draft, kind: event.target.value });
                }
              }}
            >
              {MEMORY_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {ru ? kindNames[kind] : kind}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            {ru ? "Важность" : "Importance"}
            <Input
              required
              {...fieldProps("importance")}
              aria-label={ru ? "Важность" : "Memory importance"}
              type="number"
              min={0}
              max={100}
              value={draft.importance}
              onChange={(event) =>
                setDraft({ ...draft, importance: event.target.value })
              }
            />
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <Switch
              aria-label={ru ? "Закрепить" : "Pinned memory"}
              checked={draft.pinned}
              onCheckedChange={(pinned) => setDraft({ ...draft, pinned })}
            />
            {ru ? "Закрепить" : "Pinned"}
          </label>
        </div>
        {error ? (
          <p
            id={errorId}
            className="wrap-anywhere text-xs text-destructive-text"
            role="alert"
          >
            {error.message}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {ru ? "Отмена" : "Cancel"}
          </Button>
          <Button type="submit" size="sm">
            {saving
              ? ru
                ? "Сохранение…"
                : "Saving…"
              : ru
                ? "Сохранить"
                : "Save"}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

function MemorySettings() {
  const rpc = useRpc<typeof memoryRpcContract>();
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const [saving, setSaving] = useState(false);
  const editButton = useRef<HTMLButtonElement | null>(null);
  const [deletionError, setDeletionError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (editingId === null && !saving) {
      editButton.current?.focus();
      editButton.current = null;
    }
  }, [editingId, saving]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setMemories((await rpc.call("listMemories")).memories);
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [rpc]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {ru ? "Загрузка записей…" : "Loading memories…"}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {ru
          ? "Плагин хранит общую память для всех провайдеров. Чтобы избежать дубликатов и противоречий, отключи встроенную память Claude Code и Codex в настройках плагинов."
          : "This plugin shares memory across providers. We recommend disabling provider-native memory under Settings → Plugins → Claude Code provider and Codex provider to avoid duplicate or conflicting stores."}
      </p>
      {error !== null ? (
        <div className="space-y-2">
          <p
            className="wrap-anywhere text-sm text-destructive-text"
            role="alert"
          >
            {ru ? "Не удалось загрузить записи." : "Couldn’t load memories."}{" "}
            {error}
          </p>
          <Button size="sm" variant="secondary" onClick={() => void load()}>
            {ru ? "Повторить" : "Retry"}
          </Button>
        </div>
      ) : memories.length === 0 ? (
        <div
          role="status"
          className="space-y-1 py-6 text-center text-sm text-muted-foreground"
        >
          <p className="font-medium text-foreground">
            {ru ? "Записей пока нет." : "No memories stored yet."}
          </p>
          <p>
            {ru
              ? "Попроси агента запомнить факт или предпочтение."
              : "Ask the agent to remember a fact or preference."}
          </p>
        </div>
      ) : (
        <div className="@container/memories rounded-md border border-border">
          <table className="w-full table-fixed text-sm @max-[32rem]/memories:block">
            <thead className="border-b border-border bg-muted/40 text-start text-xs text-muted-foreground @max-[32rem]/memories:sr-only">
              <tr>
                <th
                  scope="col"
                  className="w-auto px-3 py-2 text-start font-medium"
                >
                  {ru ? "Запись" : "Memory"}
                </th>
                <th
                  scope="col"
                  className="w-28 px-3 py-2 text-start font-medium"
                >
                  {ru ? "Область" : "Scope"}
                </th>
                <th scope="col" className="w-32 px-3 py-2 text-end font-medium">
                  {ru ? "Действия" : "Actions"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border @max-[32rem]/memories:block">
              {memories.map((memory) => (
                <Fragment key={memory.id}>
                  <tr className="align-top @max-[32rem]/memories:block">
                    <td className="min-w-0 p-3 @max-[32rem]/memories:block">
                      <div className="wrap-anywhere font-medium text-foreground">
                        {memory.pinned ? "📌 " : ""}
                        {memory.name}
                      </div>
                      <div className="mt-1 line-clamp-2 wrap-anywhere text-muted-foreground">
                        {memory.summary}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{ru ? kindNames[memory.kind] : memory.kind}</span>
                        <span>
                          {ru
                            ? `Важность ${memory.importance}`
                            : `importance ${memory.importance}`}
                        </span>
                        <span>
                          {ru
                            ? `Обновлено ${new Date(memory.updatedAt).toLocaleDateString("ru")}`
                            : `updated ${new Date(memory.updatedAt).toLocaleDateString("en")}`}
                        </span>
                      </div>
                    </td>
                    <td className="wrap-anywhere p-3 text-muted-foreground @max-[32rem]/memories:block @max-[32rem]/memories:pt-0">
                      <div>
                        {ru
                          ? memory.scope === "project"
                            ? "Проект"
                            : "Общая"
                          : memory.scope}
                      </div>
                      {memory.projectId ? (
                        <div className="mt-1 text-xs">{memory.projectId}</div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 @max-[32rem]/memories:block @max-[32rem]/memories:pt-0">
                      <div className="flex flex-col items-end gap-1 @max-[32rem]/memories:flex-row @max-[32rem]/memories:flex-wrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={editingId === memory.id}
                          disabled={saving || deletingId === memory.id}
                          onClick={(event) => {
                            editButton.current = event.currentTarget;
                            setEditingId((current) =>
                              current === memory.id ? null : memory.id,
                            );
                          }}
                        >
                          {ru ? "Изменить" : "Edit"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={saving || deletingId !== null}
                          className="text-destructive-text hover:text-destructive-text"
                          onClick={() => {
                            if (
                              !window.confirm(
                                ru
                                  ? `Удалить запись «${memory.name}»?`
                                  : `Delete memory “${memory.name}”?`,
                              )
                            ) {
                              return;
                            }
                            setDeletingId(memory.id);
                            setDeletionError(null);
                            void rpc
                              .call("deleteMemory", {
                                id: memory.id,
                                expectedVersion: memory.version,
                              })
                              .then(() => {
                                setMemories((current) =>
                                  current.filter(
                                    (entry) => entry.id !== memory.id,
                                  ),
                                );
                                setEditingId((current) =>
                                  current === memory.id ? null : current,
                                );
                              })
                              .catch((deleteError: unknown) =>
                                setDeletionError({
                                  id: memory.id,
                                  message: errorMessage(deleteError),
                                }),
                              )
                              .finally(() => setDeletingId(null));
                          }}
                        >
                          {deletingId === memory.id
                            ? ru
                              ? "Удаление…"
                              : "Deleting…"
                            : ru
                              ? "Удалить"
                              : "Delete"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {deletionError?.id === memory.id ? (
                    <tr className="@max-[32rem]/memories:block">
                      <td
                        colSpan={3}
                        className="p-3 @max-[32rem]/memories:block"
                      >
                        <p
                          role="alert"
                          className="wrap-anywhere text-sm text-destructive-text"
                        >
                          {ru
                            ? "Не удалось удалить запись. Попробуй ещё раз."
                            : "Couldn’t delete the memory. Try again."}{" "}
                          {deletionError.message}
                        </p>
                      </td>
                    </tr>
                  ) : null}
                  {editingId === memory.id ? (
                    <tr className="@max-[32rem]/memories:block">
                      <td
                        colSpan={3}
                        className="p-3 @max-[32rem]/memories:block"
                      >
                        <MemoryEditor
                          memory={memory}
                          saving={saving || deletingId === memory.id}
                          setSaving={setSaving}
                          onCancel={() => setEditingId(null)}
                          onSaved={(updated) => {
                            setMemories((current) =>
                              current.map((entry) =>
                                entry.id === updated.id ? updated : entry,
                              ),
                            );
                            setEditingId(null);
                          }}
                        />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "memory",
    title: "Memory",
    description:
      "Review and manage provider-independent global and project memories.",
    component: MemorySettings,
  });
});
