import { useCallback, useEffect, useRef, useState } from "react";
import {
  experimental_ThreadTitleText as ThreadTitleText,
  usePultNavigate,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
  useSdk,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { concurrencyLimitRpcContract } from "./server.js";
import type { Usage } from "./usage.js";

const PUSH_QUEUE_CHANGED_CHANNEL = "push-queue-changed";

export function useUsage() {
  const rpc = useRpc<typeof concurrencyLimitRpcContract>();
  const sdk = useSdk();
  const connection = useRealtimeConnectionState();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refreshRef = useRef<(() => void) | null>(null);
  useRealtime(
    PUSH_QUEUE_CHANGED_CHANNEL,
    useCallback(() => refreshRef.current?.(), []),
  );

  useEffect(() => {
    if (connection !== "connected") return;
    let active = true;
    let loading = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function refresh() {
      if (loading) {
        pending = true;
      } else if (timer === undefined) {
        timer = setTimeout(load, 200);
      }
    }
    function load() {
      timer = undefined;
      loading = true;
      void rpc.call("getUsage").then(
        (next) => finish(next),
        () => finish(null),
      );
    }
    function finish(next: Usage | null) {
      if (!active) return;
      setUsage(next);
      setFailed(next === null);
      loading = false;
      if (pending) {
        pending = false;
        refresh();
      }
    }
    const unsubscribe = sdk.subscribe({
      event: "thread:changed",
      callback: ({ changes }) => {
        if (
          changes.some(
            (change) =>
              change === "queue-changed" ||
              change === "status-changed" ||
              change === "thread-created" ||
              change === "thread-deleted" ||
              change === "archived-changed" ||
              change === "title-changed" ||
              change === "environment-changed",
          )
        )
          refresh();
      },
    });
    refreshRef.current = refresh;
    load();
    return () => {
      active = false;
      refreshRef.current = null;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [connection, revision, rpc, sdk]);

  return {
    connection,
    usage: connection === "connected" ? usage : null,
    failed,
    retry: () => setRevision((value) => value + 1),
  };
}

export function UsageMeter({
  running,
  limit,
  waiting,
  ru,
}: {
  running: number;
  limit: number | null;
  waiting: number;
  ru: boolean;
}) {
  const busy =
    limit === null
      ? ru
        ? `Запущено ${running} · Без лимита`
        : `${running} running · Unlimited`
      : limit === 0
        ? ru
          ? `Запущено ${running} · Пауза`
          : `${running} running · Paused`
        : ru
          ? `Занято ${running} из ${limit}`
          : `${running} of ${limit} in use`;
  return (
    <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal tabular-nums text-muted-foreground">
      {limit !== null && limit > 0 && (
        <Progress
          aria-hidden
          value={Math.min(100, (running / limit) * 100)}
          className={cn(
            "h-1.5 min-w-12 flex-1 bg-muted",
            running >= limit && "[&>div]:bg-warning",
          )}
        />
      )}
      <span>{busy}</span>
      <span
        className={cn(
          "rounded-md bg-muted px-1.5 py-0.5 font-medium",
          waiting > 0 && "bg-warning/10 text-warning",
        )}
      >
        {ru ? `Ждут ${waiting}` : `${waiting} waiting`}
      </span>
    </span>
  );
}

const processorPlural = new Intl.PluralRules("ru");

export function hostDetails(
  available: number | null,
  memoryBytes: number | null,
  offline: boolean,
  ru: boolean,
): string {
  const disconnected = ru ? "Не в сети" : "Offline";
  if (available === null) {
    if (offline) return disconnected;
    return ru ? "Определяем число процессоров…" : "Detecting processors…";
  }
  const suffix = ru
    ? processorPlural.select(available)
    : available === 1
      ? "one"
      : "other";
  const unit = ru
    ? suffix === "one"
      ? "процессор"
      : suffix === "few"
        ? "процессора"
        : "процессоров"
    : suffix === "one"
      ? "processor"
      : "processors";
  const memory =
    memoryBytes === null
      ? ""
      : ` · ${Math.round(memoryBytes / 1024 ** 3)} ${ru ? "ГБ" : "GB"}`;
  return `${available} ${unit}${memory}${offline ? ` · ${disconnected}` : ""}`;
}

function duration(elapsedMs: number, ru: boolean) {
  const minutes = Math.floor(elapsedMs / 60_000);
  const unit = ru ? "мин" : "min";
  if (minutes < 1) return `< 1 ${unit}`;
  if (minutes < 60) return `${minutes} ${unit}`;
  return `${Math.floor(minutes / 60)} ${ru ? "ч" : "h"} ${minutes % 60} ${unit}`;
}

export function WaitingThreads({
  title,
  threads,
  ru,
}: {
  title: string;
  threads: readonly {
    key?: string;
    id: string;
    title: string;
    queuedAt: number;
  }[];
  ru: boolean;
}) {
  const navigate = usePultNavigate();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <section className="min-w-0 space-y-1">
      <h4 className="break-words text-sm font-medium text-foreground">
        {title}
      </h4>
      <ul>
        {threads.map((thread) => (
          <li key={thread.key ?? thread.id}>
            <Button
              type="button"
              variant="ghost"
              className="w-full justify-start px-2 font-normal"
              onClick={() => navigate.toThread(thread.id)}
            >
              <Icon name="Clock" className="text-warning" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-left">
                <ThreadTitleText title={thread.title} />
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {duration(now - thread.queuedAt, ru)}
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
