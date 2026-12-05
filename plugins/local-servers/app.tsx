import { useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_InfoSection as InfoSection,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  usePultNavigate,
  type ExperimentalThreadContextSegmentInput,
  type ExperimentalThreadContextSegmentProps,
  type ExperimentalThreadInfoProps,
} from "@pult/plugin-sdk/app";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import {
  BannerActionSlot,
  PromptBannerActionButton,
} from "@pult/shared-ui/prompt-banner-actions";
import {
  AnimatedDisclosureBody,
  SectionToggleButton,
} from "@pult/shared-ui/prompt-stack-disclosure";
import { serverContract, type LocalServer } from "./contract.js";
import {
  formatUptime,
  orderServers,
  serverUrl,
  summarizeServers,
} from "./display.js";

const TOGGLE_ID = "thread-prompt-banner-local-servers-toggle";
const BODY_ID = "thread-prompt-banner-local-servers-body";
const pendingFocus = new Map<string, "trigger" | "collapse">();

function useServers(
  { threadId, environment }: ExperimentalThreadContextSegmentInput,
  poll = false,
) {
  const query = experimental_useRpcQuery({
    contract: serverContract,
    method: "list",
    input: { threadId },
    enabled: environment !== null,
  });
  const refetch = query.refetch;
  const environmentId = environment?.id ?? null;
  useEffect(() => {
    if (!poll || environmentId === null) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refetch();
    }, 15000);
    return () => clearInterval(timer);
  }, [threadId, environmentId, poll, refetch]);
  return query;
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function useOpenServer() {
  const navigate = usePultNavigate();
  return (server: LocalServer) => navigate.openUrl(serverUrl(server));
}

const iconButton =
  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

function StatusDot({ pending }: { pending: boolean }) {
  return pending ? (
    <Icon
      name="Spinner"
      className="size-3 animate-spin text-muted-foreground"
      aria-hidden="true"
    />
  ) : (
    <span
      aria-hidden="true"
      className="size-1.5 rounded-full bg-success ring-2 ring-success/20"
    />
  );
}

function ServerRow({
  threadId,
  server,
  now,
  onStopped,
}: {
  threadId: string;
  server: LocalServer;
  now: number;
  onStopped(): void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const open = useOpenServer();
  const stop = experimental_useRpcMutation({
    contract: serverContract,
    method: "stop",
  });
  async function terminate(confirmExternal: boolean) {
    setError("");
    try {
      await stop.mutate({
        threadId,
        identity: server.identity,
        confirmExternal,
      });
      setConfirming(false);
      onStopped();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not stop the server.");
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(serverUrl(server));
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      setError("Could not copy the address.");
    }
  }
  const meta = [server.name, server.command, `PID ${server.pid}`]
    .filter((part) => part.length > 0)
    .join(" · ");
  return (
    <li className="group/server grid grid-cols-[0.75rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 rounded-md px-2 py-1 hover:bg-state-hover">
      <span className="flex items-center justify-center">
        <StatusDot pending={stop.isPending} />
      </span>
      <span className="min-w-0">
        <span className="block truncate font-mono text-xs text-foreground">
          localhost:{server.port}
        </span>
        <span
          className="block truncate text-2xs text-muted-foreground"
          title={meta}
        >
          {meta}
        </span>
      </span>
      <span className="text-2xs tabular-nums text-muted-foreground">
        {server.startedAt === null ? null : formatUptime(server.startedAt, now)}
      </span>
      <span className="flex items-center opacity-60 transition-opacity group-hover/server:opacity-100 group-focus-within/server:opacity-100 [@media(hover:none)]:opacity-100">
        <button
          type="button"
          className={iconButton}
          aria-label={`Open localhost:${server.port}`}
          title="Open"
          onClick={() => open(server)}
        >
          <Icon name="ExternalLink" className="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={iconButton}
          aria-label={`Copy http://localhost:${server.port}`}
          title="Copy address"
          onClick={() => void copy()}
        >
          <Icon
            name={copied ? "Check" : "Copy"}
            className="size-3.5"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          className={cn(iconButton, "hover:text-destructive-text")}
          aria-label={`Stop ${server.name} on port ${server.port}`}
          title="Stop"
          disabled={stop.isPending}
          onClick={() =>
            server.source === "workspace"
              ? setConfirming(true)
              : void terminate(false)
          }
        >
          <Icon name="Square" className="size-3" aria-hidden="true" />
        </button>
      </span>
      {confirming ? (
        <span
          role="group"
          aria-label="Confirm stop"
          className="col-start-2 col-end-5 flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground"
        >
          <span>Started outside this thread. Stop PID {server.pid}?</span>
          <PromptBannerActionButton
            disabled={stop.isPending}
            onClick={() => void terminate(true)}
            className="text-destructive-text"
          >
            {stop.isPending ? "Stopping…" : "Stop"}
          </PromptBannerActionButton>
          <PromptBannerActionButton
            disabled={stop.isPending}
            onClick={() => setConfirming(false)}
          >
            Cancel
          </PromptBannerActionButton>
        </span>
      ) : null}
      {error ? (
        <span
          role="alert"
          className="col-start-2 col-end-5 pt-1 text-xs text-destructive-text"
        >
          {error}
        </span>
      ) : null}
    </li>
  );
}

function ServerList({
  threadId,
  servers,
  className,
  onStopped,
}: {
  threadId: string;
  servers: readonly LocalServer[];
  className?: string;
  onStopped(): void;
}) {
  const now = useNow(30000);
  const [released, setReleased] = useState<{
    threadId: string;
    port: number;
  } | null>(null);
  const groups = [
    {
      label: "This thread",
      items: servers.filter((s) => s.source === "thread"),
    },
    {
      label: "Workspace",
      items: servers.filter((s) => s.source === "workspace"),
    },
  ].filter((group) => group.items.length > 0);
  const showHeaders = groups.length > 1;
  return (
    <div className={cn("space-y-1", className)}>
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label}>
          {showHeaders ? (
            <div className="flex justify-between px-2 pb-0.5 pt-1 text-2xs uppercase tracking-wide text-subtle-foreground">
              <span>{group.label}</span>
              <span className="tabular-nums">{group.items.length}</span>
            </div>
          ) : null}
          <ul className="space-y-px">
            {orderServers(group.items).map((server) => (
              <ServerRow
                key={server.identity}
                threadId={threadId}
                server={server}
                now={now}
                onStopped={() => {
                  setReleased({ threadId, port: server.port });
                  onStopped();
                }}
              />
            ))}
          </ul>
        </section>
      ))}
      {released?.threadId === threadId &&
      servers.every((server) => server.port !== released.port) ? (
        <p role="status" className="px-2 text-2xs text-muted-foreground">
          Port {released.port} released.
        </p>
      ) : null}
    </div>
  );
}

function ServersSection(props: ExperimentalThreadInfoProps) {
  const query = useServers(props, true);
  if (!props.environment) return null;
  return (
    <InfoSection label="Local servers" count={query.data?.length}>
      {query.isLoading ? (
        <p className="text-xs text-muted-foreground">Checking ports…</p>
      ) : query.error ? (
        <p role="alert" className="text-xs text-destructive-text">
          {query.error.message}
        </p>
      ) : query.data?.length ? (
        <ServerList
          threadId={props.threadId}
          servers={query.data}
          className="-mx-2"
          onStopped={() => void query.refetch()}
        />
      ) : (
        <p className="text-xs text-muted-foreground">No local servers.</p>
      )}
    </InfoSection>
  );
}

function SummaryLabel({ servers }: { servers: readonly LocalServer[] }) {
  const { shown, hidden } = summarizeServers(servers);
  return (
    <>
      {shown.map((server, index) => (
        <span key={server.identity}>
          {index > 0 ? " · " : null}
          <span className="font-mono text-foreground">:{server.port}</span>{" "}
          {server.name}
        </span>
      ))}
      {hidden > 0 ? ` · +${hidden}` : null}
    </>
  );
}

function useFocusRef(
  threadId: string,
  target: "trigger" | "collapse",
  isExpanded: boolean,
) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (pendingFocus.get(threadId) !== target) return;
    pendingFocus.delete(threadId);
    ref.current?.focus();
  }, [isExpanded, target, threadId]);
  return ref;
}

function Summary(props: ExperimentalThreadContextSegmentProps) {
  const servers = useServers(props).data ?? [];
  const ref = useFocusRef(props.threadId, "trigger", props.isExpanded);
  if (servers.length === 0) return null;
  return (
    <SectionToggleButton
      buttonRef={ref}
      fillRow
      id={TOGGLE_ID}
      controlsId={BODY_ID}
      icon={<StatusDot pending={false} />}
      label={<SummaryLabel servers={servers} />}
      compactLabel={`${servers.length} ${servers.length === 1 ? "server" : "servers"}`}
      hideLabelInCompact={props.segments.length > 2}
      ariaLabel={`Local servers: ${orderServers(servers)
        .map((server) => `port ${server.port} ${server.name}`)
        .join(", ")}`}
      isExpanded={props.isExpanded}
      onToggle={() => {
        if (!props.isExpanded) pendingFocus.set(props.threadId, "collapse");
        props.onToggle();
      }}
    />
  );
}

function Action(props: ExperimentalThreadContextSegmentProps) {
  const servers = useServers(props).data ?? [];
  const open = useOpenServer();
  const first = orderServers(servers)[0];
  if (first === undefined || props.segments.length > 2) return null;
  return (
    <BannerActionSlot hideInCompact>
      <PromptBannerActionButton
        aria-label={`Open localhost:${first.port}`}
        onClick={() => open(first)}
        className="gap-1"
      >
        <Icon name="ExternalLink" className="size-3" aria-hidden="true" />
        Open
      </PromptBannerActionButton>
    </BannerActionSlot>
  );
}

function Details(props: ExperimentalThreadContextSegmentProps) {
  const query = useServers(props, true);
  const ref = useFocusRef(props.threadId, "collapse", props.isExpanded);
  return (
    <AnimatedDisclosureBody
      collapsedBorder="reserve"
      id={BODY_ID}
      labelledBy={TOGGLE_ID}
      isExpanded={props.isExpanded}
      collapseLabel="Collapse local servers"
      collapseRef={ref}
      onCollapse={() => {
        pendingFocus.set(props.threadId, "trigger");
        props.onToggle();
      }}
    >
      <ServerList
        threadId={props.threadId}
        servers={query.data ?? []}
        className="max-h-48 overflow-y-auto px-1 pb-1 pt-1"
        onStopped={() => void query.refetch()}
      />
    </AnimatedDisclosureBody>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_threadInfoSection({
    id: "servers",
    group: "40-workspace",
    component: ServersSection,
  });
  app.slots.experimental_threadContextSegment({
    id: "servers",
    title: "Local servers",
    group: "40-workspace",
    useVisible: (props) => (useServers(props, true).data?.length ?? 0) > 0,
    summary: Summary,
    action: Action,
    details: Details,
  });
});
