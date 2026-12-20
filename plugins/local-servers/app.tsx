import { useEffect, useRef } from "react";
import {
  definePluginApp,
  experimental_InfoSection as InfoSection,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  experimental_useUiPreference,
  usePultNavigate,
  type ExperimentalThreadContextSegmentInput,
  type ExperimentalThreadContextSegmentProps,
  type ExperimentalThreadInfoProps,
} from "@pult/plugin-sdk/app";
import { Icon } from "@pult/shared-ui/icon";
import {
  BannerActionSlot,
  PromptBannerActionButton,
} from "@pult/shared-ui/prompt-banner-actions";
import {
  AnimatedDisclosureBody,
  SectionToggleButton,
} from "@pult/shared-ui/prompt-stack-disclosure";
import { serverContract, type LocalServer, type Stop } from "./contract.js";
import { ServerList, StatusDot } from "./server-list.js";
import { orderServers, serverUrl, summarizeServers } from "./display.js";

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

function useRussian() {
  return experimental_useUiPreference("appearance.language") === "ru";
}

function useOpenServer() {
  const navigate = usePultNavigate();
  return (server: LocalServer) => navigate.openUrl(serverUrl(server));
}

function ConnectedServerList({
  threadId,
  servers,
  className,
  refetch,
}: {
  threadId: string;
  servers: readonly LocalServer[];
  className?: string;
  refetch(): void;
}) {
  const ru = useRussian();
  const open = useOpenServer();
  const stop = experimental_useRpcMutation({
    contract: serverContract,
    method: "stop",
  });
  async function terminate(input: Stop) {
    await stop.mutate({ threadId, ...input }).finally(refetch);
  }
  return (
    <ServerList
      key={threadId}
      ru={ru}
      servers={servers}
      className={className}
      onOpen={open}
      onStop={terminate}
    />
  );
}

function ServersSection(props: ExperimentalThreadInfoProps) {
  const ru = useRussian();
  const query = useServers(props, true);
  if (!props.environment) return null;
  return (
    <InfoSection
      label={ru ? "Локальные серверы" : "Local servers"}
      count={query.data?.length}
    >
      {query.isLoading ? (
        <p className="text-xs text-muted-foreground">
          {ru ? "Проверка портов…" : "Checking ports…"}
        </p>
      ) : query.error ? (
        <p role="alert" className="text-xs text-destructive-text">
          {ru ? "Не удалось проверить порты." : query.error.message}
        </p>
      ) : query.data?.length ? (
        <ConnectedServerList
          threadId={props.threadId}
          servers={query.data}
          className="-mx-2"
          refetch={() => void query.refetch()}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          {ru ? "Нет локальных серверов." : "No local servers."}
        </p>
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
  const ru = useRussian();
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
      hideLabelInCompact={false}
      ariaLabel={`${ru ? "Локальные серверы" : "Local servers"}: ${orderServers(
        servers,
      )
        .map(
          (server) => `${ru ? "порт" : "port"} ${server.port} ${server.name}`,
        )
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
  const ru = useRussian();
  const servers = useServers(props).data ?? [];
  const open = useOpenServer();
  const first = orderServers(servers)[0];
  if (first === undefined) return null;
  return (
    <BannerActionSlot>
      <PromptBannerActionButton
        aria-label={`${ru ? "Открыть" : "Open"} localhost:${first.port}`}
        onClick={() => open(first)}
        className="gap-1"
      >
        <Icon name="ExternalLink" className="size-3" aria-hidden="true" />
        {ru ? "Открыть" : "Open"}
      </PromptBannerActionButton>
    </BannerActionSlot>
  );
}

function Details(props: ExperimentalThreadContextSegmentProps) {
  const ru = useRussian();
  const query = useServers(props, true);
  const ref = useFocusRef(props.threadId, "collapse", props.isExpanded);
  return (
    <AnimatedDisclosureBody
      collapsedBorder="reserve"
      id={BODY_ID}
      labelledBy={TOGGLE_ID}
      isExpanded={props.isExpanded}
      collapseLabel={
        ru ? "Свернуть список локальных серверов" : "Collapse local servers"
      }
      collapseRef={ref}
      onCollapse={() => {
        pendingFocus.set(props.threadId, "trigger");
        props.onToggle();
      }}
    >
      <ConnectedServerList
        threadId={props.threadId}
        servers={query.data ?? []}
        className="max-h-48 overflow-y-auto px-1 pb-1 pt-1"
        refetch={() => void query.refetch()}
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
