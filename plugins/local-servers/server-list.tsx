import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePrefersReducedMotion } from "@pult/shared-ui/hooks/use-media-query";
import { Icon } from "@pult/shared-ui/icon";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  CONTROL_HOVER_TRANSITION,
  LIST_HOVER_TRANSITION,
} from "@pult/shared-ui/motion";
import { PromptBannerActionButton } from "@pult/shared-ui/prompt-banner-actions";
import type { LocalServer, Stop } from "./contract.js";
import { formatUptime, orderServers, serverUrl } from "./display.js";
import {
  CONFIRM_THRESHOLD,
  PortLinks,
  useStopGesture,
} from "./stop-gesture.js";

const iconButton = cn(
  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
  CONTROL_HOVER_TRANSITION,
);

export function StatusDot({ pending }: { pending: boolean }) {
  return pending ? (
    <Icon
      name="Spinner"
      className="size-3 motion-safe:animate-spin text-muted-foreground"
      aria-hidden="true"
    />
  ) : (
    <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
  );
}

type Selection = {
  server: LocalServer;
  ports: readonly number[];
  amount: number;
  confirming: boolean;
};

type ServerListProps = {
  servers: readonly LocalServer[];
  ru: boolean;
  className?: string;
  onOpen(server: LocalServer): void;
  onStop(input: Stop): Promise<void>;
};

function stopQuestion(
  server: LocalServer,
  ports: readonly number[],
  ru: boolean,
) {
  const name = `${server.name} (PID ${server.pid})`;
  const external = server.source === "workspace";
  const list = ports.join(", ");
  if (ru) {
    const warning = external ? "Процесс запущен вне треда. " : "";
    const effect = ports.length === 1 ? "Закроется порт" : "Закроются порты";
    return `${warning}Остановить ${name}? ${effect} ${list}.`;
  }
  const warning = external ? "Started outside this thread. " : "";
  return `${warning}Stop ${name}? This will close ${ports.length === 1 ? "port" : "ports"} ${list}.`;
}

function ServerRow({
  server,
  ports,
  now,
  ru,
  reduced,
  selection,
  pendingPid,
  onSelect,
  onOpen,
  onStop,
}: {
  server: LocalServer;
  ports: readonly number[];
  now: number;
  ru: boolean;
  reduced: boolean;
  selection: Selection | null;
  pendingPid: number | null;
  onSelect(value: Selection | null): void;
  onOpen(server: LocalServer): void;
  onStop(server: LocalServer, ports: readonly number[]): void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1200);
    return () => clearTimeout(timer);
  }, [copied]);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const selected = selection?.server.identity === server.identity;
  const confirming = selected && selection.confirming;
  const pending = server.pid === pendingPid;
  const linked = selection?.server.pid === server.pid;
  const amount = linked ? selection.amount : 0;
  const shift = reduced ? 0 : amount;
  const question = confirming ? stopQuestion(server, ports, ru) : "";
  const hint = ru
    ? "Потяни влево или нажми стрелку влево, чтобы увидеть порты. Затем нажми Enter для подтверждения."
    : "Drag left or press Left Arrow to preview ports. Then press Enter to review.";
  const gesture = useStopGesture({
    previewing: selected && !confirming,
    preview(amount) {
      if (confirming) return;
      onSelect(amount ? { server, ports, amount, confirming: false } : null);
    },
    confirm() {
      onSelect({ server, ports, amount: 1, confirming: true });
    },
    click() {
      if (confirming) cancelButton.current?.focus();
      else if (server.source === "workspace" || ports.length > 1)
        onSelect({ server, ports, amount: 1, confirming: true });
      else onStop(server, ports);
    },
  });
  useLayoutEffect(() => {
    if (confirming) cancelButton.current?.focus();
  }, [confirming]);

  function cancel() {
    onSelect(null);
    trigger.current?.focus({ preventScroll: true });
  }
  async function copy() {
    setCopied(false);
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(serverUrl(server));
      setCopied(true);
    } catch {
      setCopyError(true);
    }
  }
  const meta = [server.name, server.command, `PID ${server.pid}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <li
      onKeyDown={(event) => {
        if (confirming && !pending && isNonImeKey(event, "Escape")) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
    >
      <div
        className={cn(
          "group/server grid grid-cols-[0.75rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 rounded-md px-2 py-1",
          LIST_HOVER_TRANSITION,
          linked ? "bg-timeline-accent/10" : "hover:bg-state-hover",
        )}
        style={shift ? { transform: `translateX(${-6 * shift}px)` } : undefined}
      >
        <span className="flex items-center justify-center">
          <StatusDot pending={pending} />
        </span>
        <span className="min-w-0">
          <span
            className="block truncate font-mono text-xs text-foreground"
            title={serverUrl(server)}
          >
            localhost:{server.port}
          </span>
          {selected && !confirming ? (
            <span
              role="status"
              className="block break-words text-xs tabular-nums text-timeline-accent"
            >
              {ports.length === 1
                ? ru
                  ? "Порт"
                  : "Port"
                : ru
                  ? "Порты"
                  : "Ports"}{" "}
              {ports.join(", ")} · PID {server.pid}
            </span>
          ) : (
            <span
              className="block truncate text-xs text-muted-foreground"
              title={meta}
            >
              {meta}
            </span>
          )}
        </span>
        <span className="text-2xs tabular-nums text-muted-foreground">
          {server.startedAt === null
            ? null
            : formatUptime(server.startedAt, now)}
        </span>
        <span
          className={cn(
            "flex items-center",
            !linked &&
              "opacity-60 motion-safe:transition-opacity group-hover/server:opacity-100 group-focus-within/server:opacity-100 [@media(hover:none)]:opacity-100",
          )}
        >
          <button
            type="button"
            className={cn(iconButton, selected && !reduced && "invisible")}
            aria-label={`${ru ? "Открыть" : "Open"} localhost:${server.port}`}
            title={ru ? "Открыть" : "Open"}
            onClick={() => onOpen(server)}
          >
            <Icon name="ExternalLink" className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={cn(iconButton, selected && !reduced && "invisible")}
            aria-label={`${ru ? "Скопировать" : "Copy"} ${serverUrl(server)}`}
            title={ru ? "Скопировать адрес" : "Copy address"}
            onClick={() => void copy()}
          >
            <Icon
              name={copied ? "Check" : "Copy"}
              className="size-3.5"
              aria-hidden="true"
            />
          </button>
          <button
            ref={trigger}
            type="button"
            data-port-link={selected ? "start" : linked ? "peer" : undefined}
            className={cn(
              iconButton,
              "touch-pan-y select-none hover:text-destructive-text",
              linked && "text-timeline-accent",
              selected &&
                (amount > CONFIRM_THRESHOLD
                  ? "bg-timeline-accent text-background hover:bg-timeline-accent hover:text-background"
                  : "bg-timeline-accent/15 hover:bg-timeline-accent/15 hover:text-timeline-accent"),
            )}
            style={
              selected && shift
                ? { transform: `translateX(${-200 * shift}%)` }
                : undefined
            }
            aria-label={
              ru
                ? `Остановить ${server.name} на порту ${server.port}`
                : `Stop ${server.name} on port ${server.port}`
            }
            aria-description={hint}
            title={hint}
            disabled={pendingPid !== null}
            {...gesture}
          >
            <Icon name="Square" className="size-3" aria-hidden="true" />
          </button>
        </span>
      </div>
      {confirming ? (
        <div
          role="group"
          aria-label={question}
          className="flex flex-wrap items-center gap-2 py-1 pl-2 pr-6 text-xs text-foreground"
        >
          <span className="min-w-0 break-words">{question}</span>
          <div className="flex gap-2">
            <PromptBannerActionButton
              ref={cancelButton}
              className="border-0 shadow-none"
              disabled={pending}
              onClick={cancel}
            >
              {ru ? "Отмена" : "Cancel"}
            </PromptBannerActionButton>
            <PromptBannerActionButton
              disabled={pending}
              onClick={() => onStop(server, ports)}
              className="border-0 text-destructive-text shadow-none hover:text-destructive-text"
            >
              {pending
                ? ru
                  ? "Остановка…"
                  : "Stopping…"
                : ru
                  ? "Остановить"
                  : "Stop"}
            </PromptBannerActionButton>
          </div>
        </div>
      ) : null}
      {copied && (
        <span role="status" className="sr-only">
          {ru ? "Адрес скопирован" : "Address copied"}
        </span>
      )}
      {copyError ? (
        <p role="alert" className="px-2 pt-1 text-xs text-destructive-text">
          {ru
            ? "Не удалось скопировать адрес. Скопируй его вручную."
            : "Could not copy the address. Copy it manually."}{" "}
          <span className="select-all break-all font-mono">
            {serverUrl(server)}
          </span>
        </p>
      ) : null}
    </li>
  );
}

function stopError(error: unknown, ru: boolean) {
  const message = error instanceof Error ? error.message : "";
  if (!ru)
    return (
      message || "Could not stop the server. Check the ports and try again."
    );
  if (message.includes("listener changed"))
    return "Процесс или список портов изменился. Проверь порты ещё раз.";
  if (message.includes("different process"))
    return "Порт уже занял другой процесс.";
  if (message.includes("still listens"))
    return "После SIGTERM процесс по-прежнему слушает порт.";
  if (message.includes("Confirm stopping"))
    return "Подтверди остановку процесса, запущенного вне треда.";
  return "Не удалось остановить сервер. Проверь порты и повтори попытку.";
}

export function ServerList({
  servers,
  ru,
  className,
  onOpen,
  onStop,
}: ServerListProps) {
  const reduced = usePrefersReducedMotion();
  const [now, setNow] = useState(() => Date.now());
  const [selection, setSelection] = useState<Selection | null>(null);
  const [pendingPid, setPendingPid] = useState<number | null>(null);
  const [released, setReleased] = useState<readonly number[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const { groups, byPid } = useMemo(() => {
    const ordered = orderServers(servers);
    const byPid = new Map<number, number[]>();
    for (const { pid, port } of ordered) {
      const ports = byPid.get(pid);
      if (ports) ports.push(port);
      else byPid.set(pid, [port]);
    }
    const groups = [
      { source: "thread", label: ru ? "Этот тред" : "This thread" },
      { source: "workspace", label: ru ? "Рабочая папка" : "Workspace" },
    ]
      .map((group) => ({
        ...group,
        items: ordered.filter((s) => s.source === group.source),
      }))
      .filter((group) => group.items.length > 0);
    return { groups, byPid };
  }, [servers, ru]);

  const stale =
    selection !== null &&
    (!servers.some(
      (row) =>
        row.identity === selection.server.identity &&
        row.source === selection.server.source,
    ) ||
      byPid.get(selection.server.pid)?.join() !== selection.ports.join());
  if (stale) setSelection(null);

  async function terminate(server: LocalServer, ports: readonly number[]) {
    if (pendingPid !== null || stale) return;
    setError("");
    setReleased([]);
    setPendingPid(server.pid);
    try {
      await onStop({
        identity: server.identity,
        confirmExternal: server.source === "workspace",
      });
      setReleased(ports);
    } catch (error) {
      setError(stopError(error, ru));
    }
    setSelection(null);
    setPendingPid(null);
  }

  return (
    <div className={cn("space-y-1", className)}>
      {groups.map((group) => (
        <section key={group.source} aria-label={group.label}>
          {groups.length > 1 ? (
            <div className="flex justify-between px-2 pb-0.5 pt-1 text-2xs uppercase tracking-wide text-subtle-foreground">
              <span>{group.label}</span>
              <span className="tabular-nums">{group.items.length}</span>
            </div>
          ) : null}
          <div className="relative">
            <ul className="space-y-px">
              {group.items.map((server) => (
                <ServerRow
                  key={server.identity}
                  server={server}
                  ports={byPid.get(server.pid)!}
                  now={now}
                  ru={ru}
                  reduced={reduced}
                  selection={stale ? null : selection}
                  pendingPid={pendingPid}
                  onSelect={(value) => {
                    setError("");
                    setSelection(value);
                  }}
                  onOpen={onOpen}
                  onStop={(server, ports) => void terminate(server, ports)}
                />
              ))}
            </ul>
            {!stale &&
            selection &&
            selection.ports.length > 1 &&
            selection.server.source === group.source ? (
              <PortLinks
                key={selection.server.identity}
                amount={reduced ? 1 : selection.amount}
              />
            ) : null}
          </div>
        </section>
      ))}
      {error && (
        <p
          role="alert"
          className="break-words px-2 text-xs text-destructive-text"
        >
          {error}
        </p>
      )}
      {released.length > 0 &&
      servers.every((server) => !released.includes(server.port)) ? (
        <p role="status" className="px-2 text-xs text-muted-foreground">
          {ru
            ? `${released.length === 1 ? "Освободился порт" : "Освободились порты"} ${released.join(", ")}.`
            : `${released.length === 1 ? "Port" : "Ports"} ${released.join(", ")} released.`}
        </p>
      ) : null}
    </div>
  );
}
