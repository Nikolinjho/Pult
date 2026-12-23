import { useCallback, useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_useUiPreference,
  useRealtime,
  useRpc,
  type StandardSchemaV1InferOutput,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  commitGlobalLimitDraft,
  commitHostLimitDraft,
  MAX_LIMIT_VALUE,
  summarizeUsage,
  type LimitDraftCommit,
  type PushLimitSetting,
} from "./limits.js";
import {
  hostDetails,
  UsageMeter,
  useUsage,
  WaitingThreads,
} from "./usage-view.js";
import type { concurrencyLimitRpcContract } from "./server.js";
import { isNonImeKey } from "@/lib/ime-keyboard";

type ConfigurationView = StandardSchemaV1InferOutput<
  (typeof concurrencyLimitRpcContract)["getConfiguration"]["output"]
>;
type ConfigurationInput = Pick<
  ConfigurationView,
  "globalLimit" | "hostOverrides"
>;
type SaveState = "idle" | "saving" | "saved" | "error";

const CONFIGURATION_CHANGED_CHANNEL = "configuration-changed";
const GLOBAL_FIELD = "global";
const PUSH_LIMIT_CHOICES = [1, 2, 3, 4, 6, 8];

function pushLimitChoices(setting: PushLimitSetting): number[] {
  if (typeof setting !== "number" || PUSH_LIMIT_CHOICES.includes(setting)) {
    return PUSH_LIMIT_CHOICES;
  }
  return [...PUSH_LIMIT_CHOICES, setting].sort((left, right) => left - right);
}

function parsePushLimitChoice(value: string): PushLimitSetting {
  return value === "auto" || value === "off" ? value : Number(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function draftsFor(view: ConfigurationView): Record<string, string> {
  const drafts: Record<string, string> = {
    [GLOBAL_FIELD]: view.globalLimit === null ? "" : String(view.globalLimit),
  };
  for (const host of view.hosts) {
    drafts[host.id] = host.override === null ? "" : String(host.override);
  }
  return drafts;
}

function ConcurrencyLimitSettings() {
  const ru = experimental_useUiPreference("appearance.language") === "ru";
  const { usage, connection, failed, retry } = useUsage();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const rpc = useRpc<typeof concurrencyLimitRpcContract>();
  const [view, setView] = useState<ConfigurationView | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const drafts = view === null ? edits : { ...draftsFor(view), ...edits };
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const activeRef = useRef(true);
  const savingRef = useRef(false);

  const latestLoad = useRef<Promise<ConfigurationView> | null>(null);

  const refetch = useCallback(() => {
    if (savingRef.current) return;
    const load = rpc.call("getConfiguration");
    latestLoad.current = load;
    void load.then(
      (configuration) => {
        if (load !== latestLoad.current) return;
        setView(configuration);
        setError(null);
        setSaveState("saved");
      },
      (loadError: unknown) => {
        if (load !== latestLoad.current) return;
        setError(errorMessage(loadError));
        setSaveState("error");
      },
    );
  }, [rpc]);

  useEffect(() => {
    activeRef.current = true;
    if (connection === "connected") refetch();
    return () => {
      activeRef.current = false;
      latestLoad.current = null;
    };
  }, [connection, refetch]);
  useRealtime(CONFIGURATION_CHANGED_CHANNEL, refetch);

  function save(next: ConfigurationInput): Promise<void> {
    return persist(() => rpc.call("setConfiguration", next), true);
  }

  function savePushLimit(
    hostId: string,
    limit: PushLimitSetting,
  ): Promise<void> {
    return persist(() => rpc.call("setPushLimit", { hostId, limit }), false);
  }

  async function persist(
    write: () => Promise<ConfigurationView>,
    clearsEdits: boolean,
  ): Promise<void> {
    latestLoad.current = null;
    savingRef.current = true;
    setSaveState("saving");
    setError(null);
    try {
      const saved = await write();
      if (!activeRef.current) return;
      setView(saved);
      if (clearsEdits) {
        setEdits({});
        setInvalidField(null);
      }
      setSaveState("saved");
    } catch (saveError) {
      if (!activeRef.current) return;
      setError(errorMessage(saveError));
      setSaveState("error");
    } finally {
      savingRef.current = false;
    }
  }

  function changeDraft(field: string, value: string): void {
    setEdits((current) => ({ ...current, [field]: value }));
    if (invalidField === field) setInvalidField(null);
  }

  function applyCommit(field: string, commit: LimitDraftCommit): void {
    if (commit.kind === "invalid") {
      setInvalidField(field);
      return;
    }
    if (commit.kind === "changed") {
      void save(commit.configuration);
    } else if (field in edits) {
      setEdits((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
  }

  function commitGlobal(): void {
    if (view === null) return;
    applyCommit(
      GLOBAL_FIELD,
      commitGlobalLimitDraft(view, drafts[GLOBAL_FIELD] ?? ""),
    );
  }

  function commitHost(hostId: string): void {
    if (view === null) return;
    applyCommit(
      hostId,
      commitHostLimitDraft(view, hostId, drafts[hostId] ?? ""),
    );
  }

  if (view === null) {
    return (
      <p
        className={
          error === null
            ? "text-sm text-muted-foreground"
            : "text-sm text-destructive-text"
        }
        role={error === null ? "status" : "alert"}
      >
        {error ?? (ru ? "Загружаем лимиты…" : "Loading limits…")}
      </p>
    );
  }

  const disabled = saveState === "saving";
  const validationMessage = ru
    ? `Введите целое число от 0 до ${MAX_LIMIT_VALUE} или оставьте поле пустым.`
    : `Use a whole number from 0 to ${MAX_LIMIT_VALUE}, or leave blank.`;
  const summary = usage && summarizeUsage(view, usage);
  const selected =
    view.hosts.find((host) => host.id === selectedId) ??
    view.hosts.find((host) => summary?.hosts.get(host.id)?.waiting.length) ??
    view.hosts[0];
  const selectedUsage = selected && summary?.hosts.get(selected.id);
  const globalReason =
    view.globalLimit === 0
      ? ru
        ? "Запуски приостановлены на всех машинах"
        : "Starts paused on all hosts"
      : ru
        ? "Достигнут общий лимит для всех машин"
        : "Overall limit reached across all hosts";

  function queueTitle(host: ConfigurationView["hosts"][number]) {
    const name = host.name.trim() || host.id;
    if (selectedUsage?.blockedBy === "global")
      return `${globalReason} · ${name}`;
    if (selectedUsage?.blockedBy === "host") {
      if (host.effectiveLimit === 0)
        return ru
          ? `Запуски на ${name} приостановлены`
          : `Starts paused on ${name}`;
      return ru ? `Ограничение на ${name}` : `Host limit reached on ${name}`;
    }
    return ru ? `В очереди на ${name}` : `Waiting on ${name}`;
  }

  return (
    <div className="@container/limits w-full space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-foreground">
            {ru ? "Общий лимит" : "Overall limit"}
          </h3>
          <Input
            aria-label={ru ? "Общий лимит тредов" : "Overall thread limit"}
            aria-invalid={invalidField === GLOBAL_FIELD}
            className="w-32 shrink-0"
            disabled={disabled}
            inputMode="numeric"
            max={MAX_LIMIT_VALUE}
            min={0}
            placeholder={ru ? "Без лимита" : "Unlimited"}
            step={1}
            type="number"
            value={drafts[GLOBAL_FIELD] ?? ""}
            onBlur={commitGlobal}
            onChange={(event) => changeDraft(GLOBAL_FIELD, event.target.value)}
            onKeyDown={(event) => {
              if (isNonImeKey(event, "Enter")) event.currentTarget.blur();
            }}
          />
        </div>
        {usage ? (
          <UsageMeter
            running={usage.runningCount}
            limit={view.globalLimit}
            waiting={usage.waiting.length}
            ru={ru}
          />
        ) : failed ? (
          <div
            className="flex flex-wrap items-center gap-2 text-xs text-destructive-text"
            role="alert"
          >
            {ru
              ? "Не удалось загрузить очередь и число занятых мест."
              : "Could not load usage and waiting threads."}
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              {ru ? "Повторить" : "Retry"}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground" role="status">
            {ru ? "Обновляем данные о загрузке…" : "Loading usage…"}
          </p>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {ru
            ? "Оставьте поле пустым, чтобы снять общий лимит. Укажите 0, чтобы приостановить новые запуски."
            : "Leave blank for no overall limit. Use 0 to pause new work."}
        </p>
      </div>

      <div className="space-y-3 border-t border-border/60 pt-4">
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-foreground">
            {ru ? "Лимиты машин" : "Host limits"}
          </h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {ru
              ? "В авторежиме лимит зависит от числа процессоров и объёма памяти."
              : "Auto follows the processors and memory of each host."}
          </p>
        </div>
        {view.hosts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {ru ? "Нет доступных машин." : "No hosts available."}
          </p>
        ) : (
          <div className="space-y-1 rounded-lg border border-border/60 p-2">
            {view.hosts.map((host) => {
              const name = host.name.trim() || host.id;
              const hostUsage = summary?.hosts.get(host.id);
              return (
                <div
                  key={host.id}
                  className="flex flex-col gap-2 @sm/limits:flex-row @sm/limits:items-center"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto min-w-0 flex-1 justify-start whitespace-normal px-2 text-left aria-pressed:text-primary"
                    aria-pressed={selected?.id === host.id}
                    onClick={() => setSelectedId(host.id)}
                  >
                    <Icon name="Laptop" aria-hidden />
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block truncate">{name}</span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        {hostDetails(
                          host.availableParallelism,
                          host.totalMemoryBytes,
                          host.status === "disconnected",
                          ru,
                        )}
                      </span>
                      {hostUsage && (
                        <UsageMeter
                          running={hostUsage.runningCount}
                          limit={host.effectiveLimit}
                          waiting={hostUsage.waiting.length}
                          ru={ru}
                        />
                      )}
                    </span>
                    <Icon name="ChevronRight" aria-hidden />
                  </Button>
                  <Input
                    aria-label={
                      ru ? `Лимит тредов на ${name}` : `${name} thread limit`
                    }
                    aria-invalid={invalidField === host.id}
                    className="shrink-0 @sm/limits:w-32"
                    disabled={disabled}
                    inputMode="numeric"
                    max={MAX_LIMIT_VALUE}
                    min={0}
                    placeholder={`${ru ? "Авто" : "Auto"} (${host.automaticLimit})`}
                    step={1}
                    type="number"
                    value={drafts[host.id] ?? ""}
                    onBlur={() => commitHost(host.id)}
                    onChange={(event) =>
                      changeDraft(host.id, event.target.value)
                    }
                    onKeyDown={(event) => {
                      if (isNonImeKey(event, "Enter"))
                        event.currentTarget.blur();
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}
        {selected &&
          selectedUsage &&
          (selectedUsage.waiting.length > 0 ? (
            <WaitingThreads
              title={queueTitle(selected)}
              threads={selectedUsage.waiting}
              ru={ru}
            />
          ) : (
            <p
              className="break-words text-sm text-muted-foreground"
              role="status"
            >
              {ru
                ? `На ${selected.name.trim() || selected.id} нет ожидающих тредов.`
                : `No threads are waiting on ${selected.name.trim() || selected.id}.`}
            </p>
          ))}
        {summary && summary.unassigned.length > 0 && (
          <WaitingThreads
            title={`${ru ? "Машина не определена" : "No matching host"}${summary.globalFull ? ` · ${globalReason}` : ""}`}
            threads={summary.unassigned}
            ru={ru}
          />
        )}
      </div>

      {view.hosts.length > 0 && (
        <div className="space-y-3 border-t border-border/60 pt-4">
          <div className="space-y-1">
            <h3 className="text-sm font-medium text-foreground">
              {ru ? "Очередь git push" : "Git push queue"}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {ru
                ? "Если pre-push hook запускает тесты или сборку, несколько push сразу перегружают машину. Лимит задаёт, сколько push агентов идут одновременно, остальные ждут."
                : "When a pre-push hook runs tests or a build, several pushes at once overload a machine. The limit sets how many agent pushes run at the same time; the rest wait."}
            </p>
          </div>
          {view.hosts.map((host) => {
            const name = host.name.trim() || host.id;
            const pushes =
              usage?.pushes.filter((push) => push.hostId === host.id) ?? [];
            const waiting = pushes.filter((push) => !push.running);
            return (
              <div key={host.id} className="space-y-2">
                <div className="flex flex-col gap-2 @sm/limits:flex-row @sm/limits:items-center">
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {name}
                    </span>
                    {usage && (
                      <UsageMeter
                        running={pushes.length - waiting.length}
                        limit={host.pushLimit.effective}
                        waiting={waiting.length}
                        ru={ru}
                      />
                    )}
                  </div>
                  <Select
                    disabled={disabled}
                    value={String(host.pushLimit.setting)}
                    onValueChange={(value) =>
                      void savePushLimit(host.id, parsePushLimitChoice(value))
                    }
                  >
                    <SelectTrigger
                      aria-label={
                        ru ? `Лимит push на ${name}` : `${name} push limit`
                      }
                      className="shrink-0 @sm/limits:w-40"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">
                        {`${ru ? "Авто" : "Auto"} (${host.pushLimit.automatic})`}
                      </SelectItem>
                      {pushLimitChoices(host.pushLimit.setting).map(
                        (choice) => (
                          <SelectItem key={choice} value={String(choice)}>
                            {choice}
                          </SelectItem>
                        ),
                      )}
                      <SelectItem value="off">
                        {ru ? "Без очереди" : "No queue"}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {waiting.length > 0 && (
                  <WaitingThreads
                    title={
                      ru ? `Ждут push на ${name}` : `Waiting to push on ${name}`
                    }
                    threads={waiting.map((push) => ({
                      key: push.requestId,
                      id: push.threadId,
                      title: push.title,
                      queuedAt: push.since,
                    }))}
                    ru={ru}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex min-h-5 justify-end" aria-live="polite">
        {invalidField !== null ? (
          <span className="text-xs text-destructive-text" role="alert">
            {validationMessage}
          </span>
        ) : error !== null ? (
          <span className="text-xs text-destructive-text" role="alert">
            {error}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground" role="status">
            {saveState === "saving"
              ? ru
                ? "Сохраняем…"
                : "Saving…"
              : ru
                ? "Сохранено"
                : "Saved"}
          </span>
        )}
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "configuration",
    component: ConcurrencyLimitSettings,
  });
});
