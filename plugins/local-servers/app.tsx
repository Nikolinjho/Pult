import { useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_InfoSection as InfoSection,
  experimental_useAppPanel,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  type ExperimentalThreadContextSegmentInput,
  type ExperimentalThreadContextSegmentProps,
  type ExperimentalThreadInfoProps,
} from "@pult/plugin-sdk/app";
import { serverContract, type LocalServer } from "./contract.js";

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
  const refresh = useRef(query.refetch);
  refresh.current = query.refetch;
  useEffect(() => {
    if (!poll || !environment) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh.current();
    }, 15000);
    return () => clearInterval(timer);
  }, [threadId, environment?.id, poll]);
  return query;
}

const button =
  "rounded border border-border px-2 py-1 text-caption hover:bg-muted disabled:opacity-50";
function ServerRow({
  threadId,
  server,
  onStop,
}: {
  threadId: string;
  server: LocalServer;
  onStop(): void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const stop = experimental_useRpcMutation({
    contract: serverContract,
    method: "stop",
  });
  async function terminate() {
    setError("");
    try {
      await stop.mutate({
        threadId,
        identity: server.identity,
        confirmExternal: confirm,
      });
      onStop();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not stop the server.");
    }
  }
  return (
    <div className="space-y-1 border-b border-border py-2 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <strong className="truncate">{server.name}</strong>
        <span className="text-caption text-success">Running</span>
      </div>
      <div className="font-mono text-caption">
        localhost:{server.port} · PID {server.pid}
      </div>
      <div className="text-caption text-muted-foreground">
        {server.source === "thread"
          ? "Started by this thread"
          : "Workspace process"}
      </div>
      {confirm ? (
        <div
          role="group"
          aria-label="Confirm stop"
          className="space-y-2 rounded border border-border p-2"
        >
          <p>
            Stop {server.name} (PID {server.pid}) on port {server.port}? It was
            started outside this thread.
          </p>
          <button
            className={button}
            disabled={stop.isPending}
            onClick={() => setConfirm(false)}
          >
            Cancel
          </button>{" "}
          <button
            className={button}
            disabled={stop.isPending}
            onClick={() => void terminate()}
          >
            {stop.isPending ? "Stopping…" : "Stop process"}
          </button>
        </div>
      ) : (
        <button
          className={button}
          disabled={stop.isPending}
          onClick={() =>
            server.source === "workspace" ? setConfirm(true) : void terminate()
          }
        >
          {stop.isPending ? "Stopping…" : "Stop"}
        </button>
      )}
      {error && (
        <p role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function ServersSection(props: ExperimentalThreadInfoProps) {
  const query = useServers(props, true);
  const [released, setReleased] = useState<number | null>(null);
  if (!props.environment) return null;
  return (
    <InfoSection label="Local servers" count={query.data?.length}>
      <div className="space-y-1 text-sm">
        {query.data?.map((server) => (
          <ServerRow
            key={server.identity}
            threadId={props.threadId}
            server={server}
            onStop={() => {
              setReleased(server.port);
              void query.refetch();
            }}
          />
        ))}
        {released !== null &&
          query.data?.every((server) => server.port !== released) && (
            <p role="status">Port {released} released.</p>
          )}
        {query.isLoading && <p>Checking ports…</p>}
        {query.error ? (
          <p role="alert">{query.error.message}</p>
        ) : (
          query.data?.length === 0 && (
            <p className="text-muted-foreground">No local servers.</p>
          )
        )}
        <button className={button} onClick={() => void query.refetch()}>
          Refresh
        </button>
      </div>
    </InfoSection>
  );
}

function Summary(props: ExperimentalThreadContextSegmentProps) {
  const query = useServers(props);
  const panel = experimental_useAppPanel();
  return (
    <button
      className="truncate text-caption text-muted-foreground hover:text-foreground"
      onClick={() => {
        const info = panel
          .getTabs()
          .tabs.find((tab) => tab.detail.kind === "info");
        if (info && panel.selectTab(info.key)) return;
        props.onToggle();
      }}
    >
      Local servers · {query.data?.length ?? 0}
    </button>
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
    details: (props) =>
      props.isExpanded ? <ServersSection {...props} /> : null,
  });
});
