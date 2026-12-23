import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  definePluginApp,
  experimental_useUiPreference,
  UrlLink,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
} from "@pult/plugin-sdk/app";
import { Button } from "@pult/shared-ui/button";
import { Icon } from "@pult/shared-ui/icon";
import { cn } from "@pult/shared-ui/lib/utils";
import { CopyIconButton } from "@pult/shared-ui/copy-button";
import { useSdkClipboardCopy } from "@pult/shared-ui/sdk-clipboard-copy";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import { tailnetQr } from "./src/phone-qr.js";
import type { tailscaleRpcContract } from "./src/rpc.js";
import {
  TAILSCALE_REALTIME_CHANNEL,
  tailscaleStatusSchema,
  type TailscaleStatus,
} from "./src/types.js";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function asStatus(value: unknown): TailscaleStatus | null {
  const parsed = tailscaleStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const RUSSIAN: Record<string, string> = {
  "Connect phone": "Подключить телефон",
  "Connect another phone": "Подключить ещё один",
  "Creating the code…": "Создаём код…",
  "QR code that signs in your phone": "QR-код для входа с телефона",
  "Point the phone camera at the code to open Pult already signed in. The code works once and renews every 2 minutes. Don't show it to anyone: it gives full access to Pult.":
    "Наведи камеру телефона на код, и Pult откроется без пароля. Код действует один раз и обновляется каждые 2 минуты. Никому его не показывай: он даёт полный доступ к Pult.",
  Hide: "Скрыть",
  "Try again": "Повторить",
  "Couldn't create the code": "Не удалось создать код",
  "Phone connected": "Телефон подключён",
  "Remove access in Settings → Remote access.":
    "Отозвать доступ можно в разделе «Настройки → Удалённый доступ».",
  "Open Pult from any network, for a phone that can't join your tailnet. Every device must sign in: with a one-time QR code, or with a password and your approval on this machine.":
    "Открывай Pult из любой сети, даже если телефон не может войти в tailnet. Каждое устройство должно войти: по одноразовому QR-коду или по паролю с подтверждением на этом компьютере.",
};

function useTranslate(): (text: string) => string {
  const russian = experimental_useUiPreference("appearance.language") === "ru";
  return (text) => (russian ? (RUSSIAN[text] ?? text) : text);
}

const QR_POLL_MS = 2_000;
const QR_MAX_CODES = 5;

type PhoneSignIn =
  | { step: "idle" }
  | { step: "loading" }
  | { step: "code"; svg: string; linkId: string; codes: number }
  | { step: "connected"; deviceLabel: string | null }
  | { step: "failed"; message: string };

function ConnectPhone() {
  const t = useTranslate();
  const rpc = useRpc<typeof tailscaleRpcContract>();
  const [state, setState] = useState<PhoneSignIn>({ step: "idle" });
  const request = useRef(0);

  const show = useCallback(
    (codes: number) => {
      const current = ++request.current;
      if (codes === 1) setState({ step: "loading" });
      rpc.call("qr").then(
        (qr) => {
          if (current !== request.current) return;
          setState(
            qr === null || qr.linkId === null
              ? { step: "failed", message: "" }
              : { step: "code", svg: qr.svg, linkId: qr.linkId, codes },
          );
        },
        (error: unknown) => {
          if (current !== request.current) return;
          setState({ step: "failed", message: errorText(error) });
        },
      );
    },
    [rpc],
  );
  const hide = () => {
    request.current += 1;
    setState({ step: "idle" });
  };

  useEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );

  const linkId = state.step === "code" ? state.linkId : null;
  const codes = state.step === "code" ? state.codes : 0;
  useEffect(() => {
    if (linkId === null) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = () => {
      timer = setTimeout(() => {
        rpc.call("qrState", { linkId }).then(
          (result) => {
            if (!active) return;
            if (result.status === "used") {
              setState({ step: "connected", deviceLabel: result.deviceLabel });
            } else if (result.status === "waiting") {
              poll();
            } else if (codes < QR_MAX_CODES) {
              show(codes + 1);
            } else {
              setState({ step: "idle" });
            }
          },
          () => {
            if (active) poll();
          },
        );
      }, QR_POLL_MS);
    };
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [codes, linkId, rpc, show]);

  if (state.step === "code") {
    return (
      <figure className="space-y-2 py-2">
        <img
          width={192}
          height={192}
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(state.svg)}`}
          alt={t("QR code that signs in your phone")}
        />
        <figcaption className="text-sm text-muted-foreground">
          {t(
            "Point the phone camera at the code to open Pult already signed in. The code works once and renews every 2 minutes. Don't show it to anyone: it gives full access to Pult.",
          )}
        </figcaption>
        <Button size="sm" variant="outline" onClick={hide}>
          {t("Hide")}
        </Button>
      </figure>
    );
  }
  return (
    <div className="space-y-1.5 py-1.5">
      {state.step === "connected" ? (
        <div role="status">
          <p className="text-sm text-foreground">
            {t("Phone connected")}
            {state.deviceLabel === null ? "" : ` · ${state.deviceLabel}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("Remove access in Settings → Remote access.")}
          </p>
        </div>
      ) : null}
      {state.step === "failed" ? (
        <p role="alert" className="text-xs text-destructive-text">
          {t("Couldn't create the code")}
          {state.message === "" ? "" : `: ${state.message}`}
        </p>
      ) : null}
      <Button
        size="sm"
        disabled={state.step === "loading"}
        aria-busy={state.step === "loading"}
        onClick={() => show(1)}
      >
        {t(
          state.step === "loading"
            ? "Creating the code…"
            : state.step === "failed"
              ? "Try again"
              : state.step === "connected"
                ? "Connect another phone"
                : "Connect phone",
        )}
      </Button>
    </div>
  );
}

type Tone = "ok" | "warn" | "bad" | "muted";

type TailscaleAction =
  | "connect"
  | "setup"
  | "teardown"
  | "funnelOn"
  | "funnelOff";

const ACTION_PROGRESS: Record<TailscaleAction, string> = {
  connect: "Connecting Tailscale…",
  setup: "Setting up Tailscale Serve…",
  teardown: "Removing Pult's Tailscale Serve mapping…",
  funnelOn: "Turning on public access…",
  funnelOff: "Turning off public access…",
};

const ACTION_FAILURE: Record<TailscaleAction, string> = {
  connect: "Couldn't connect Tailscale",
  setup: "Couldn't set up Tailscale Serve",
  teardown: "Couldn't remove the Tailscale Serve mapping",
  funnelOn: "Couldn't turn on public access",
  funnelOff: "Couldn't turn off public access",
};

const FUNNEL_READY_STATES: ReadonlySet<TailscaleStatus["state"]> = new Set([
  "served",
  "not-served",
  "conflict",
]);

function funnelView(status: TailscaleStatus): {
  tone: Tone;
  title: string;
} {
  switch (status.funnel.state) {
    case "on":
      return { tone: "ok", title: "Public, sign-in required" };
    case "verifying":
      return { tone: "warn", title: "On, checking the public address" };
    case "blocked":
      return { tone: "bad", title: "Blocked" };
    case "off":
      return { tone: "muted", title: "Off" };
  }
}

function FunnelBlock({
  status,
  run,
  busy,
  mobile,
}: {
  status: TailscaleStatus;
  mobile: boolean;
  run: (method: TailscaleAction) => void;
  busy: boolean;
}) {
  const t = useTranslate();
  const { funnel } = status;
  const view = funnelView(status);
  const on = funnel.state !== "off";
  const ready = FUNNEL_READY_STATES.has(status.state);
  return (
    <div
      className="space-y-1.5 rounded-lg border border-border bg-card px-4 py-3"
      data-testid="tailscale-funnel"
    >
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2" role="status">
          <StatusDot tone={view.tone} />
          <span className="truncate text-sm font-medium">
            Public access (Funnel) · {view.title}
          </span>
        </div>
      </div>
      {funnel.url !== null ? (
        <div className="flex min-w-0 items-center gap-1.5">
          <UrlLink
            href={funnel.url}
            target="_blank"
            rel="noreferrer"
            className="truncate font-mono text-sm text-foreground hover:underline"
          >
            {funnel.url}
          </UrlLink>
          <CopyAddressButton url={funnel.url} />
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {funnel.message ??
          t(
            "Open Pult from any network, for a phone that can't join your tailnet. Every device must sign in: with a one-time QR code, or with a password and your approval on this machine.",
          )}
      </p>
      {mobile && funnel.state === "on" ? <ConnectPhone /> : null}
      <div className="pt-1.5">
        {on ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run("funnelOff")}
          >
            Turn off
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={busy || !ready}
            onClick={() => run("funnelOn")}
          >
            Turn on
          </Button>
        )}
      </div>
    </div>
  );
}

type PrimaryAction =
  | { kind: "connect" }
  | { kind: "setup" }
  | { kind: "remove" }
  | { kind: "link"; label: string; href: string }
  | null;

interface View {
  tone: Tone;
  title: string;
  body: string | null;
  primary: PrimaryAction;
}

function adminLink(status: TailscaleStatus, label: string): PrimaryAction {
  return status.adminUrl === null
    ? null
    : { kind: "link", label, href: status.adminUrl };
}

function servedView(status: TailscaleStatus): View {
  const remove: PrimaryAction =
    status.serve?.owner === "pult" ? { kind: "remove" } : null;
  if (status.https === null) {
    return {
      tone: "muted",
      title: "Checking the address…",
      body: null,
      primary: remove,
    };
  }
  if (status.https.result === "other-server") {
    return {
      tone: "bad",
      title: "Reaches a different Pult server",
      body: status.https.error,
      primary: remove,
    };
  }
  if (status.https.result === "no-answer") {
    return {
      tone: "warn",
      title: "Set up, but not answering yet",
      body: status.https.error,
      primary: remove,
    };
  }
  if (status.serve?.funnel === true) {
    return {
      tone: "warn",
      title: "Public on the internet (Funnel is on)",
      body: status.message,
      primary: remove,
    };
  }
  return {
    tone: "ok",
    title: "Reachable on your tailnet",
    body: null,
    primary: remove,
  };
}

function viewOf(status: TailscaleStatus): View {
  switch (status.state) {
    case "not-installed":
      return {
        tone: "muted",
        title: "Install Tailscale",
        body: "Install Tailscale on the machine running this Pult server, then sign in.",
        primary: adminLink(status, "Download Tailscale"),
      };
    case "not-running":
      return {
        tone: "muted",
        title: "Connect Tailscale",
        body: status.canConnect
          ? "Connect this server to your private Tailscale network."
          : status.message,
        primary: status.canConnect ? { kind: "connect" } : null,
      };
    case "logged-out":
      return {
        tone: "muted",
        title: "Sign in to Tailscale",
        body:
          status.adminUrl === null
            ? "Connect to get a sign-in link for this server."
            : "Continue in your browser to sign in to this server.",
        primary:
          status.adminUrl === null
            ? { kind: "connect" }
            : adminLink(status, "Sign in"),
      };
    case "needs-approval":
      return {
        tone: "warn",
        title: "Approve this machine",
        body: "This machine is waiting for approval in your tailnet.",
        primary: adminLink(status, "Open machines"),
      };
    case "needs-magicdns":
      return {
        tone: "warn",
        title: "Turn on MagicDNS",
        body: "Tailscale needs MagicDNS to give this machine a ts.net name.",
        primary: adminLink(status, "Open DNS settings"),
      };
    case "needs-https":
      return {
        tone: "warn",
        title: "Turn on HTTPS certificates",
        body: "Tailscale needs HTTPS certificates to serve Pult at an https:// address. They're in the same DNS settings.",
        primary: adminLink(status, "Open DNS settings"),
      };
    case "not-served":
      return {
        tone: "muted",
        title: "Not set up",
        body:
          status.dnsName === null
            ? "Gives Pult a private HTTPS address on your tailnet."
            : `Gives Pult a private HTTPS address at ${status.dnsName}. Only devices on your tailnet can open it.`,
        primary: { kind: "setup" },
      };
    case "conflict":
      return {
        tone: "bad",
        title: "Serve ports are in use",
        body: status.message,
        primary: null,
      };
    case "served":
      return servedView(status);
    case "error":
      return {
        tone: "bad",
        title: "Couldn't read Tailscale",
        body: status.message,
        primary: status.canConnect ? { kind: "connect" } : null,
      };
  }
}

function StatusDot({ tone }: { tone: Tone }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        tone === "ok" && "bg-success",
        tone === "warn" && "bg-warning",
        tone === "bad" && "bg-destructive",
        tone === "muted" && "bg-subtle-foreground",
      )}
    />
  );
}

function useTailscaleStatus() {
  const rpc = useRpc<typeof tailscaleRpcContract>();
  const connectionState = useRealtimeConnectionState();
  const [status, setStatus] = useState<TailscaleStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const latest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const pending = useRef(false);

  const accept = useCallback((value: unknown) => {
    const next = asStatus(value);
    if (next === null) return;
    latest.current += 1;
    setStatus(next);
    setLoadError(null);
  }, []);

  const refetch = useCallback(() => {
    const request = ++latest.current;
    rpc.call("status").then(
      (result) => {
        if (request !== latest.current) return;
        const next = asStatus(result);
        setStatus(next);
        setLoadError(next === null ? "Unexpected status payload." : null);
      },
      (error: unknown) => {
        if (request !== latest.current) return;
        setLoadError(errorText(error));
      },
    );
  }, [rpc]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const previousConnectionState = useRef(connectionState);
  useEffect(() => {
    const previous = previousConnectionState.current;
    previousConnectionState.current = connectionState;
    if (connectionState === "connected" && previous !== "connected") refetch();
  }, [connectionState, refetch]);

  useEffect(() => {
    window.addEventListener("focus", refetch);
    return () => window.removeEventListener("focus", refetch);
  }, [refetch]);

  useRealtime(TAILSCALE_REALTIME_CHANNEL, accept);

  const run = useCallback(
    (method: TailscaleAction) => {
      if (pending.current) return;
      pending.current = true;
      setBusy(true);
      setActionError(null);
      const id = toast.loading(ACTION_PROGRESS[method]);
      rpc
        .call(method)
        .then(
          (result) => {
            accept(result);
            const next = asStatus(result);
            if (method === "funnelOn" || method === "funnelOff") {
              if (method === "funnelOff") {
                toast.success("Funnel is off", { id });
              } else if (next?.funnel.state === "on") {
                toast.success("Pult is public behind sign-in", {
                  id,
                  description: next.funnel.url ?? undefined,
                });
              } else {
                toast.warning("Funnel is on, checking the public address", {
                  id,
                  description: next?.funnel.message ?? undefined,
                });
              }
              return;
            }
            if (method === "connect" && next?.state !== "served") {
              toast.success("Tailscale connection started", { id });
              return;
            }
            const probe = method !== "teardown" ? (next?.https ?? null) : null;
            if (probe !== null && probe.result !== "ok") {
              toast.warning(
                probe.result === "other-server"
                  ? "Tailscale Serve is set up, but the address reaches a different Pult server"
                  : "Tailscale Serve is set up, but the address isn't answering yet",
                { id, description: probe.error ?? undefined },
              );
              return;
            }
            toast.success(
              method !== "teardown"
                ? "Pult is reachable on your tailnet"
                : "Tailscale Serve mapping removed",
              {
                id,
                ...(method !== "teardown" && next?.serve
                  ? { description: next.serve.url }
                  : {}),
              },
            );
          },
          (error: unknown) => {
            setActionError(errorText(error));
            toast.error(ACTION_FAILURE[method], {
              id,
              description: errorText(error),
            });
            refetch();
          },
        )
        .finally(() => {
          pending.current = false;
          setBusy(false);
        });
    },
    [accept, refetch, rpc],
  );

  return { status, loadError, actionError, busy, run, refetch };
}

function CheckAgainButton({ onClick }: { onClick: () => void }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 text-muted-foreground"
            aria-label="Check again"
            onClick={onClick}
          >
            <Icon name="RotateCcw" className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Check again</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function PrimaryButton({
  action,
  run,
  busy,
}: {
  action: PrimaryAction;
  run: (method: TailscaleAction) => void;
  busy: boolean;
}) {
  if (action === null) return null;
  switch (action.kind) {
    case "connect":
      return (
        <Button
          size="sm"
          disabled={busy}
          aria-busy={busy}
          onClick={() => run("connect")}
        >
          {busy ? "Connecting…" : "Connect"}
        </Button>
      );
    case "setup":
      return (
        <Button size="sm" disabled={busy} onClick={() => run("setup")}>
          Set up
        </Button>
      );
    case "remove":
      return (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => run("teardown")}
        >
          Remove
        </Button>
      );
    case "link":
      return (
        <Button size="sm" asChild>
          <UrlLink href={action.href} target="_blank" rel="noreferrer">
            {action.label}
          </UrlLink>
        </Button>
      );
  }
}

function CopyAddressButton({ url }: { url: string }) {
  const { copied, copy } = useSdkClipboardCopy({ text: url });
  return (
    <CopyIconButton
      label="Copy address"
      className="size-6 shrink-0 rounded-md hover:bg-state-hover"
      iconClassName="size-3.5"
      copied={copied}
      onCopy={() => void copy()}
    />
  );
}

function TailscaleSettingsSection({ mobile = false }: { mobile?: boolean }) {
  const { status, loadError, actionError, busy, run, refetch } =
    useTailscaleStatus();

  if (loadError !== null) {
    return (
      <p role="alert" className="text-sm text-destructive-text">
        Failed to load Tailscale status: {loadError}
      </p>
    );
  }
  if (status === null) {
    return <p className="text-sm text-muted-foreground">Loading...</p>;
  }

  const view = viewOf(status);
  const serve = status.serve;
  const qr = mobile && status.funnel.state === "off" ? tailnetQr(status) : null;
  const address = mobile ? qr?.url : serve?.url;
  return (
    <div className="space-y-2">
      <div className="space-y-1.5 rounded-lg border border-border bg-card px-4 py-3">
        <div className="-mr-1.5 flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2" role="status">
            <StatusDot tone={view.tone} />
            <span className="truncate text-sm font-medium">{view.title}</span>
          </div>
          <CheckAgainButton onClick={refetch} />
        </div>
        {qr !== null ? (
          <figure className="space-y-2 py-2">
            <img
              width={192}
              height={192}
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.svg)}`}
              alt="QR code to open Pult on your phone"
            />
            <figcaption className="text-sm text-muted-foreground">
              Connect your iPhone to the same tailnet before scanning.
            </figcaption>
          </figure>
        ) : null}
        {address !== undefined ? (
          <div className="flex min-w-0 items-center gap-1.5">
            <UrlLink
              href={address}
              target="_blank"
              rel="noreferrer"
              className="truncate font-mono text-sm text-foreground hover:underline"
            >
              {address}
            </UrlLink>
            <CopyAddressButton url={address} />
          </div>
        ) : null}
        {view.body !== null ? (
          <p
            className={cn(
              "text-xs",
              serve !== null && view.tone !== "ok"
                ? "text-warning-text"
                : "text-muted-foreground",
            )}
          >
            {view.body}
          </p>
        ) : null}
        {serve !== null ? (
          <p className="text-xs text-subtle-foreground">
            {serve.owner === "adopted"
              ? "Set up outside Pult, so Pult won't remove it"
              : "Set up by Pult"}{" "}
            · forwards to {status.target}
          </p>
        ) : null}
        {view.primary !== null ? (
          <div className="pt-1.5">
            <PrimaryButton action={view.primary} run={run} busy={busy} />
          </div>
        ) : null}
      </div>
      <FunnelBlock status={status} run={run} busy={busy} mobile={mobile} />
      {actionError !== null ? (
        <p role="alert" className="text-xs text-destructive-text">
          {actionError}
        </p>
      ) : null}
      {status.managed ? (
        <p className="text-xs text-subtle-foreground">
          Runs while Pult is open. Its sign-in is saved in Pult's data folder,
          so it reconnects by itself after Pult restarts.
        </p>
      ) : null}
      {serve?.owner === "pult" && !status.managed ? (
        <p className="text-xs text-subtle-foreground">
          Stays on if Pult stops or this plugin is turned off. Remove turns it
          off.
        </p>
      ) : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "tailscale",
    component: TailscaleSettingsSection,
  });
  app.slots.settingsSection({
    id: "phone-access",
    title: "Tailscale",
    description: "Scan the QR code to open this server on your iPhone.",
    experimental_page: "mobile",
    component: () => <TailscaleSettingsSection mobile />,
  });
});
