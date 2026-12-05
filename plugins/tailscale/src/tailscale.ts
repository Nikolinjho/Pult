import { connect } from "node:net";
import {
  TAILSCALE_ADMIN_DNS_URL,
  findPultMapping,
  freeServePorts,
  proxiesTo,
  servePortCandidates,
  parseNodeStatus,
  parseServeConfig,
  serveUrl,
  type ServeConfig,
  type TailscaleNode,
} from "./serve-config.js";
import type { LocateTailscale, TailscaleCli } from "./tailscale-cli.js";
import {
  probeIngressGate,
  probePublicGate,
  type GateProbe,
} from "./funnel-probe.js";
import type { TailscaleConnection } from "./connection.js";
import type {
  TailscaleFunnel,
  TailscaleProbe,
  TailscaleServe,
  TailscaleState,
  TailscaleStatus,
} from "./types.js";

export interface OwnedMapping {
  port: number;
  target: string;
}

export interface OwnershipStore {
  get(): Promise<OwnedMapping | null>;
  set(mapping: OwnedMapping): Promise<void>;
  clear(): Promise<void>;
}

export interface TailscaleTiming {
  readMs: number;
  writeMs: number;
  probeMs: number;
  probeRetryMs: number;
  freshMs: number;
  funnelVerifyAttempts: number;
  funnelVerifyDelayMs: number;
  funnelRecheckMs: number;
}

const DEFAULT_TIMING: TailscaleTiming = {
  readMs: 10_000,
  writeMs: 30_000,
  probeMs: 4_000,
  probeRetryMs: 250,
  freshMs: 5_000,
  funnelVerifyAttempts: 6,
  funnelVerifyDelayMs: 2_500,
  funnelRecheckMs: 5 * 60_000,
};

export interface RemoteAccessGateStatus {
  enabled: boolean;
  gateActive: boolean;
  signInConfigured: boolean;
  ingressUrl: string | null;
  gateId: string;
}

export interface RemoteAccessGate {
  status(): Promise<RemoteAccessGateStatus>;
  setPublicOrigin(origin: string | null): Promise<void>;
}

const FUNNEL_PORTS = [443, 8443, 10000] as const;

const FUNNEL_OFF: TailscaleFunnel = {
  state: "off",
  url: null,
  port: null,
  message: null,
  checkedAt: null,
};

export function gateRefusal(status: RemoteAccessGateStatus): string {
  if (!status.enabled) {
    return "Turn on remote access first (Settings → Remote access, or pult remote enable). Pult only opens Funnel behind its sign-in gate.";
  }
  if (!status.signInConfigured) {
    return "Set a remote sign-in password first (Settings → Remote access, or pult remote password set). Pult only opens Funnel behind its sign-in gate.";
  }
  return "Pult's sign-in listener is not running yet. Check pult remote status, then try again.";
}

interface FunnelCheck {
  state: "on" | "verifying";
  message: string | null;
  checkedAt: number;
}

export interface TailscaleOptions {
  connection: TailscaleConnection | null;
  locate: LocateTailscale;
  target: () => string;
  ownership: OwnershipStore;
  fetch: typeof fetch;
  now?: () => number;
  timing?: Partial<TailscaleTiming>;
  onChange?: (status: TailscaleStatus, availabilityChanged: boolean) => void;
  listening?: (address: string, port: number) => Promise<boolean>;
  gate?: RemoteAccessGate;
  funnelOwnership?: OwnershipStore;
  probePublic?: (url: string, gateId: string) => Promise<GateProbe>;
  probeIngress?: (
    ingressUrl: string,
    host: string,
    gateId: string,
  ) => Promise<GateProbe>;
}

interface Snapshot {
  status: TailscaleStatus;
  cli: TailscaleCli | null;
  node: TailscaleNode | null;
  config: ServeConfig | null;
}

interface Read {
  state: Promise<Snapshot>;
  probed: Promise<Snapshot>;
}

const UNAVAILABLE_STATES: ReadonlySet<TailscaleState> = new Set([
  "not-installed",
  "not-running",
  "logged-out",
  "needs-approval",
  "error",
]);

export type TailscaleAvailability =
  | { status: "available"; serverUrl: string }
  | { status: "setup-required"; message: string }
  | { status: "unavailable"; message: string };

export function availabilityOf(status: TailscaleStatus): TailscaleAvailability {
  if (
    status.state === "served" &&
    status.serve !== null &&
    !status.serve.funnel
  ) {
    return { status: "available", serverUrl: status.serve.url };
  }
  const message = status.message ?? "Tailscale is not ready";
  return UNAVAILABLE_STATES.has(status.state)
    ? { status: "unavailable", message }
    : { status: "setup-required", message };
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "") ?? ""
  );
}

export function commandFailure(
  args: readonly string[],
  stderr: string,
  stdout: string,
): string {
  const detail = firstLine(stderr) || firstLine(stdout);
  if (/access denied/iu.test(stderr) || /operator/iu.test(stderr)) {
    return "Tailscale refused to change Serve for this user. Run `sudo tailscale set --operator=$USER` on the server's machine, then try again.";
  }
  return `tailscale ${args.join(" ")} failed${detail === "" ? "" : `: ${detail}`}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class Tailscale {
  private readonly options: TailscaleOptions;
  private readonly timing: TailscaleTiming;
  private readonly now: () => number;
  private snapshot: Snapshot | null = null;
  private inflight: Read | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private autoSetupPending = false;
  private connectRequest: Promise<TailscaleStatus> | null = null;
  private funnelCheck: FunnelCheck | null = null;
  private funnelNotice: string | null = null;
  private funnelOwned = false;

  get connecting(): boolean {
    return this.autoSetupPending;
  }

  constructor(options: TailscaleOptions) {
    this.options = options;
    this.timing = { ...DEFAULT_TIMING, ...options.timing };
    this.now = options.now ?? Date.now;
  }

  cached(): TailscaleStatus | null {
    return this.snapshot?.status ?? null;
  }

  async status(options: { maxAgeMs?: number } = {}): Promise<TailscaleStatus> {
    const maxAgeMs = options.maxAgeMs ?? this.timing.freshMs;
    const current = this.snapshot;
    if (current !== null && this.now() - current.status.checkedAt < maxAgeMs) {
      return current.status;
    }
    return (await this.refresh()).status;
  }

  async availability(): Promise<TailscaleAvailability> {
    const current = this.snapshot;
    if (
      current !== null &&
      this.now() - current.status.checkedAt < this.timing.freshMs
    ) {
      return availabilityOf(current.status);
    }
    return availabilityOf((await this.start().state).status);
  }

  refresh(): Promise<Snapshot> {
    return this.start().probed;
  }

  connect(): Promise<TailscaleStatus> {
    if (this.connectRequest !== null) return this.connectRequest;
    const request = this.serialized(async () => {
      let snapshot = await this.fresh();
      if (snapshot.cli === null)
        throw new Error(snapshot.status.message ?? "Install Tailscale first");
      if (snapshot.status.state === "error")
        throw new Error(snapshot.status.message ?? "Couldn't read Tailscale");
      if (snapshot.status.state === "served") return this.setupReady(snapshot);
      this.autoSetupPending = true;
      if (snapshot.status.state === "not-running" && snapshot.node === null) {
        if (this.options.connection === null)
          throw new Error(snapshot.status.message ?? "Start Tailscale first");
        await this.options.connection.start(snapshot.cli);
        snapshot = await this.fresh();
      }
      if (
        snapshot.status.state === "logged-out" ||
        snapshot.status.state === "not-running"
      ) {
        if (snapshot.cli === null)
          throw new Error("Tailscale CLI is unavailable");
        const result = await snapshot.cli.run(
          ["up", "--json", "--timeout=5s"],
          {
            timeoutMs: this.timing.writeMs,
          },
        );
        snapshot = await this.fresh();
        if (
          result.exitCode !== 0 &&
          snapshot.node?.authUrl == null &&
          (snapshot.status.state === "logged-out" ||
            snapshot.status.state === "not-running" ||
            snapshot.status.state === "error")
        ) {
          throw new Error(
            "Couldn't connect to Tailscale. Check the Tailscale installation and try again.",
          );
        }
      }
      return this.finishConnection(snapshot);
    })
      .catch((error: unknown) => {
        this.autoSetupPending = false;
        throw error;
      })
      .finally(() => {
        if (this.connectRequest === request) this.connectRequest = null;
      });
    this.connectRequest = request;
    return request;
  }

  async resumeSavedLogin(): Promise<void> {
    const connection = this.options.connection;
    if (connection === null || !(await connection.hasSavedLogin())) return;
    await this.serialized(async () => {
      const snapshot = await this.fresh();
      if (
        snapshot.cli === null ||
        snapshot.node !== null ||
        snapshot.status.state !== "not-running" ||
        !(await connection.canStart(snapshot.cli))
      ) {
        return;
      }
      await connection.start(snapshot.cli);
      await this.fresh();
    });
  }

  async reconcileConnection(): Promise<void> {
    if (!this.autoSetupPending) {
      await this.refresh();
      return;
    }
    await this.serialized(async () => {
      if (!this.autoSetupPending) return;
      await this.finishConnection(await this.fresh());
    });
  }

  private async finishConnection(snapshot: Snapshot): Promise<TailscaleStatus> {
    if (snapshot.status.state === "not-served") {
      try {
        return await this.setupReady(snapshot);
      } catch (error) {
        this.autoSetupPending = false;
        throw error;
      }
    }
    if (snapshot.status.state === "served") this.autoSetupPending = false;
    return snapshot.status;
  }

  private start(): Read {
    if (this.inflight !== null) return this.inflight;
    const state = this.read().finally(() => {
      if (this.inflight === entry) this.inflight = null;
    });
    const probed = state.then((snapshot) => this.withProbe(snapshot));
    probed.catch(() => undefined);
    const entry: Read = { state, probed };
    this.inflight = entry;
    return entry;
  }

  private async withProbe(snapshot: Snapshot): Promise<Snapshot> {
    const serve = snapshot.status.serve;
    if (serve === null) return snapshot;
    const probed: Snapshot = {
      ...snapshot,
      status: {
        ...snapshot.status,
        https: await this.probe(serve.url, snapshot.cli?.fetchHealth),
      },
    };
    if (this.snapshot === snapshot) this.publish(probed);
    return probed;
  }

  setup(): Promise<TailscaleStatus> {
    return this.serialized(async () => this.setupReady(await this.fresh()));
  }

  private async setupReady(snapshot: Snapshot): Promise<TailscaleStatus> {
    const { status, cli, node, config } = snapshot;
    if (status.state === "served") {
      if (status.serve?.funnel)
        throw new Error("Pult requires a private Tailscale Serve address.");
      return status;
    }
    if (
      status.state !== "not-served" ||
      cli === null ||
      node?.dnsName == null ||
      config === null
    ) {
      throw new Error(status.message ?? "Tailscale is not ready");
    }
    const target = this.options.target();
    const port = await this.pickPort(node, config, target);
    if (port === null) throw new Error(conflictMessage(target));
    await this.serve(cli, port, target);
    await this.options.ownership.set({ port, target });
    const after = await this.fresh();
    if (after.status.state !== "served") {
      throw new Error(
        after.status.message ??
          "Tailscale accepted the Serve command but Pult's mapping is not listed",
      );
    }
    this.autoSetupPending = false;
    return after.status;
  }

  teardown(): Promise<TailscaleStatus> {
    return this.serialized(async () => {
      this.autoSetupPending = false;
      const funnelOwned = await this.options.funnelOwnership?.get();
      if (funnelOwned != null) {
        const before = await this.fresh();
        await this.disableFunnel(before.cli, funnelOwned.port, null);
      }
      const owned = await this.options.ownership.get();
      const snapshot = await this.fresh();
      if (owned === null) {
        const serve = snapshot.status.serve;
        if (serve?.owner === "adopted") {
          throw new Error(
            `Pult didn't create the Tailscale Serve mapping at ${serve.url}, so it leaves it alone. Remove it yourself with \`tailscale serve --https=${serve.port} off\`.`,
          );
        }
        return snapshot.status;
      }
      if (this.isOurs(snapshot, owned) && snapshot.cli !== null) {
        await this.serveOff(snapshot.cli, owned.port);
      }
      await this.options.ownership.clear();
      return (await this.fresh()).status;
    });
  }

  get funnelOn(): boolean {
    return this.funnelOwned;
  }

  private requireGate(): RemoteAccessGate {
    if (this.options.gate === undefined || this.options.funnelOwnership === undefined) {
      throw new Error("Remote access is not available in this Pult");
    }
    return this.options.gate;
  }

  private probePublic(url: string, gateId: string): Promise<GateProbe> {
    return (
      this.options.probePublic?.(url, gateId) ??
      probePublicGate(this.options.fetch, url, gateId, this.timing.probeMs)
    );
  }

  private probeIngress(
    ingressUrl: string,
    host: string,
    gateId: string,
  ): Promise<GateProbe> {
    return (
      this.options.probeIngress?.(ingressUrl, host, gateId) ??
      probeIngressGate(ingressUrl, host, gateId, this.timing.probeMs)
    );
  }

  enableFunnel(): Promise<TailscaleStatus> {
    return this.serialized(async () => {
      const gate = this.requireGate();
      const store = this.options.funnelOwnership as OwnershipStore;
      const gateStatus = await gate.status();
      if (!gateStatus.gateActive || gateStatus.ingressUrl === null) {
        throw new Error(gateRefusal(gateStatus));
      }
      const snapshot = await this.fresh();
      const { cli, node, config, status } = snapshot;
      if (
        cli === null ||
        node?.dnsName == null ||
        config === null ||
        (status.state !== "served" &&
          status.state !== "not-served" &&
          status.state !== "conflict")
      ) {
        throw new Error(status.message ?? "Tailscale is not ready");
      }
      const owned = await store.get();
      const port =
        owned !== null && funnelMappingPort(config, node.dnsName, owned) !== null
          ? owned.port
          : await this.pickFunnelPort(snapshot);
      if (port === null) {
        throw new Error(
          "Ports 443, 8443 and 10000 on this machine's tailnet address are in use, so Funnel has nowhere to listen. Free one, then try again.",
        );
      }
      const url = serveUrl(node.dnsName, port);
      await gate.setPublicOrigin(url);
      const local = await this.probeIngress(
        gateStatus.ingressUrl,
        new URL(url).host,
        gateStatus.gateId,
      );
      if (local.result !== "gated") {
        await gate.setPublicOrigin(null).catch(() => undefined);
        throw new Error(
          `Pult's sign-in gate did not answer as expected (${local.detail}), so Funnel stays off.`,
        );
      }
      await this.runChecked(cli, [
        "funnel",
        "--bg",
        "--yes",
        `--https=${port}`,
        gateStatus.ingressUrl,
      ]);
      await store.set({ port, target: gateStatus.ingressUrl });
      this.funnelOwned = true;
      this.funnelNotice = null;
      await this.verifyFunnel(cli, port, url, gateStatus.gateId, this.timing.funnelVerifyAttempts);
      return (await this.fresh()).status;
    });
  }

  disableFunnelNow(): Promise<TailscaleStatus> {
    return this.serialized(async () => {
      const owned = await this.options.funnelOwnership?.get();
      const snapshot = await this.fresh();
      if (owned == null) return snapshot.status;
      await this.disableFunnel(snapshot.cli, owned.port, null);
      return (await this.fresh()).status;
    });
  }

  async reconcileFunnel(): Promise<void> {
    const store = this.options.funnelOwnership;
    const gate = this.options.gate;
    if (store === undefined || gate === undefined) return;
    const owned = await store.get();
    this.funnelOwned = owned !== null;
    if (owned === null) return;
    let gateStatus: RemoteAccessGateStatus | null = null;
    try {
      gateStatus = await gate.status();
    } catch {
      gateStatus = null;
    }
    await this.serialized(async () => {
      const current = await store.get();
      if (current === null) return;
      const snapshot = await this.fresh();
      if (
        gateStatus === null ||
        !gateStatus.gateActive ||
        gateStatus.ingressUrl === null
      ) {
        await this.disableFunnel(
          snapshot.cli,
          current.port,
          "Funnel was turned off because Pult's remote sign-in is off.",
        );
        return;
      }
      const { cli, node, config } = snapshot;
      if (cli === null || node?.dnsName == null || config === null) return;
      if (funnelMappingPort(config, node.dnsName, current) === null) {
        await store.clear();
        this.funnelOwned = false;
        this.funnelCheck = null;
        this.funnelNotice = "Funnel was turned off outside Pult.";
        await gate.setPublicOrigin(null).catch(() => undefined);
        return;
      }
      const url = serveUrl(node.dnsName, current.port);
      await gate.setPublicOrigin(url);
      if (current.target !== gateStatus.ingressUrl) {
        const local = await this.probeIngress(
          gateStatus.ingressUrl,
          new URL(url).host,
          gateStatus.gateId,
        );
        if (local.result !== "gated") {
          await this.disableFunnel(
            cli,
            current.port,
            `Funnel was turned off because Pult's sign-in gate did not answer as expected (${local.detail}).`,
          );
          return;
        }
        await this.runChecked(cli, [
          "funnel",
          "--bg",
          "--yes",
          `--https=${current.port}`,
          gateStatus.ingressUrl,
        ]);
        await store.set({ port: current.port, target: gateStatus.ingressUrl });
        this.funnelCheck = null;
      }
      const check = this.funnelCheck;
      if (
        check === null ||
        check.state !== "on" ||
        this.now() - check.checkedAt >= this.timing.funnelRecheckMs
      ) {
        await this.verifyFunnel(cli, current.port, url, gateStatus.gateId, 1);
      }
    });
  }

  private async verifyFunnel(
    cli: TailscaleCli,
    port: number,
    url: string,
    gateId: string,
    attempts: number,
  ): Promise<void> {
    let last: GateProbe = { result: "unreachable", detail: "not checked" };
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, this.timing.funnelVerifyDelayMs),
        );
      }
      last = await this.probePublic(url, gateId);
      if (last.result === "gated") {
        this.funnelCheck = { state: "on", message: null, checkedAt: this.now() };
        return;
      }
      if (last.result === "exposed") {
        await this.disableFunnel(
          cli,
          port,
          `Funnel was turned off because ${url} ${last.detail}.`,
        );
        throw new Error(
          `${url} ${last.detail}, so Pult turned Funnel off again.`,
        );
      }
    }
    this.funnelCheck = {
      state: "verifying",
      message: `Funnel is on, but ${url} doesn't answer from outside yet (${last.result === "unreachable" ? last.detail : "no answer"}). A new public address can take a few minutes; Pult keeps checking.`,
      checkedAt: this.now(),
    };
  }

  private async disableFunnel(
    cli: TailscaleCli | null,
    port: number,
    notice: string | null,
  ): Promise<void> {
    const store = this.options.funnelOwnership;
    const owned = await store?.get();
    if (cli !== null) {
      const args = ["funnel", "--yes", `--https=${port}`, "off"];
      const result = await cli.run(args, { timeoutMs: this.timing.writeMs });
      const after = await this.fresh();
      const dnsName = after.node?.dnsName;
      const stillMapped =
        owned != null &&
        after.config !== null &&
        dnsName != null &&
        after.config.rootProxy(dnsName, port) !== null &&
        proxiesTo(after.config.rootProxy(dnsName, port) as string, owned.target);
      if (stillMapped) await this.serveOff(cli, port);
      if (result.exitCode !== 0 && !stillMapped && after.config?.funnel(dnsName ?? "", port)) {
        throw new Error(commandFailure(args, result.stderr, result.stdout));
      }
    }
    await store?.clear();
    this.funnelOwned = false;
    this.funnelCheck = null;
    this.funnelNotice = notice;
    await this.options.gate?.setPublicOrigin(null).catch(() => undefined);
  }

  private async pickFunnelPort(snapshot: Snapshot): Promise<number | null> {
    const { node, config } = snapshot;
    if (node === null || config === null) return null;
    const listening = this.options.listening ?? listeningOn;
    for (const port of FUNNEL_PORTS) {
      if (!config.ports.has(port)) {
        const taken = await Promise.all(
          node.addresses.map((address) => listening(address, port)),
        );
        if (!taken.includes(true)) return port;
        continue;
      }
      if (port === 443 && (await this.moveServeOff443(snapshot))) return 443;
    }
    return null;
  }

  private async moveServeOff443(snapshot: Snapshot): Promise<boolean> {
    const { cli, node, config } = snapshot;
    const owned = await this.options.ownership.get();
    if (
      cli === null ||
      node === null ||
      config === null ||
      owned === null ||
      owned.port !== 443 ||
      !this.isOurs(snapshot, owned)
    ) {
      return false;
    }
    const alternate = Number(new URL(owned.target).port);
    if (!Number.isInteger(alternate) || config.ports.has(alternate)) {
      return false;
    }
    const listening = this.options.listening ?? listeningOn;
    const taken = await Promise.all(
      node.addresses.map((address) => listening(address, alternate)),
    );
    if (taken.includes(true)) return false;
    await this.serveOff(cli, 443);
    await this.serve(cli, alternate, owned.target);
    await this.options.ownership.set({ port: alternate, target: owned.target });
    return true;
  }

  private async runChecked(
    cli: TailscaleCli,
    args: readonly string[],
  ): Promise<void> {
    const result = await cli.run(args, { timeoutMs: this.timing.writeMs });
    if (result.exitCode !== 0) {
      throw new Error(commandFailure(args, result.stderr, result.stdout));
    }
  }

  private async funnelStatus(
    config: ServeConfig | null,
    dnsName: string | null,
  ): Promise<TailscaleFunnel> {
    const owned = await this.options.funnelOwnership?.get();
    this.funnelOwned = owned != null;
    if (owned == null || config === null || dnsName === null) {
      return { ...FUNNEL_OFF, message: this.funnelNotice };
    }
    const url = serveUrl(dnsName, owned.port);
    if (funnelMappingPort(config, dnsName, owned) === null) {
      return { ...FUNNEL_OFF, message: "Funnel is set up in Pult but missing from Tailscale. Turn it on again." };
    }
    const check = this.funnelCheck;
    return {
      state: check?.state ?? "verifying",
      url,
      port: owned.port,
      message:
        check?.message ??
        (check === null ? "Checking the public address…" : null),
      checkedAt: check?.checkedAt ?? null,
    };
  }

  private async pickPort(
    node: TailscaleNode,
    config: ServeConfig,
    target: string,
  ): Promise<number | null> {
    const listening = this.options.listening ?? listeningOn;
    for (const port of freeServePorts(config, target)) {
      const taken = await Promise.all(
        node.addresses.map((address) => listening(address, port)),
      );
      if (!taken.includes(true)) return port;
    }
    return null;
  }

  private isOurs(snapshot: Snapshot, owned: OwnedMapping): boolean {
    const { node, config } = snapshot;
    if (node?.dnsName == null || config === null) return false;
    const mapping = findPultMapping(config, node.dnsName, owned.target);
    return mapping?.port === owned.port;
  }

  private serialized<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async fresh(): Promise<Snapshot> {
    if (this.inflight !== null) {
      await this.inflight.state.catch(() => undefined);
    }
    return this.refresh();
  }

  private async serve(
    cli: TailscaleCli,
    port: number,
    target: string,
  ): Promise<void> {
    const args = ["serve", "--bg", "--yes", `--https=${port}`, target];
    const result = await cli.run(args, { timeoutMs: this.timing.writeMs });
    if (result.exitCode !== 0) {
      throw new Error(commandFailure(args, result.stderr, result.stdout));
    }
  }

  private async serveOff(cli: TailscaleCli, port: number): Promise<void> {
    const args = ["serve", "--yes", `--https=${port}`, "off"];
    const result = await cli.run(args, { timeoutMs: this.timing.writeMs });
    if (result.exitCode !== 0) {
      throw new Error(commandFailure(args, result.stderr, result.stdout));
    }
  }

  private async read(): Promise<Snapshot> {
    const target = this.options.target();
    const base = {
      target,
      cliPath: null,
      canConnect: false,
      managed: this.options.connection?.managed ?? false,
      version: null,
      tailnet: null,
      dnsName: null,
      serve: null,
      https: null,
      adminUrl: null,
      funnel: { ...FUNNEL_OFF, message: this.funnelNotice },
    };
    let snapshot: Snapshot;
    const cli = await this.options.locate();
    if (cli === null) {
      snapshot = {
        cli: null,
        node: null,
        config: null,
        status: {
          ...base,
          state: "not-installed",
          message:
            "Install Tailscale on this server's machine to reach Pult over your tailnet",
          adminUrl: "https://tailscale.com/download",
          checkedAt: this.now(),
        },
      };
    } else {
      snapshot = await this.readNode(cli, {
        ...base,
        cliPath: cli.path,
        canConnect: (await this.options.connection?.canStart(cli)) ?? false,
      });
    }
    this.publish(snapshot);
    return snapshot;
  }

  private publish(snapshot: Snapshot): void {
    const previous = this.snapshot?.status ?? null;
    this.snapshot = snapshot;
    this.notify(previous, snapshot.status);
  }

  private async readNode(
    cli: TailscaleCli,
    base: Omit<TailscaleStatus, "state" | "message" | "checkedAt">,
  ): Promise<Snapshot> {
    const failed = (
      state: TailscaleState,
      message: string,
      node: TailscaleNode | null = null,
      extra: Partial<TailscaleStatus> = {},
    ): Snapshot => ({
      cli,
      node,
      config: null,
      status: {
        ...base,
        ...extra,
        state,
        message,
        checkedAt: this.now(),
      },
    });
    let node: TailscaleNode;
    try {
      const result = await cli.run(["status", "--json"], {
        timeoutMs: this.timing.readMs,
      });
      if (result.exitCode !== 0 && result.stdout.trim() === "") {
        const detail = firstLine(result.stderr);
        return failed(
          "not-running",
          `Tailscale isn't running on this server's machine${detail === "" ? "" : ` (${detail})`}`,
        );
      }
      node = parseNodeStatus(result.stdout);
    } catch (error) {
      return failed(
        "error",
        `Couldn't read Tailscale status: ${errorMessage(error)}`,
      );
    }
    const nodeFields = {
      canConnect: true,
      version: node.version,
      tailnet: node.tailnet,
      dnsName: node.dnsName,
    };
    switch (node.backendState) {
      case "Running":
        break;
      case "NeedsLogin":
        return failed(
          "logged-out",
          "Sign in to Tailscale on this server's machine",
          node,
          { ...nodeFields, adminUrl: node.authUrl },
        );
      case "NeedsMachineAuth":
        return failed(
          "needs-approval",
          "This machine is waiting for approval in the Tailscale admin console",
          node,
          {
            ...nodeFields,
            adminUrl: "https://login.tailscale.com/admin/machines",
          },
        );
      default:
        return failed(
          "not-running",
          `Tailscale is ${node.backendState === "Stopped" ? "disconnected" : node.backendState.toLowerCase()} on this server's machine; connect it to reach Pult over your tailnet`,
          node,
          nodeFields,
        );
    }
    if (!node.magicDns || node.dnsName === null) {
      return failed(
        "needs-magicdns",
        "Turn on MagicDNS in your tailnet's DNS settings",
        node,
        { ...nodeFields, adminUrl: TAILSCALE_ADMIN_DNS_URL },
      );
    }
    if (!node.https) {
      return failed(
        "needs-https",
        "Turn on HTTPS certificates in your tailnet's DNS settings",
        node,
        { ...nodeFields, adminUrl: TAILSCALE_ADMIN_DNS_URL },
      );
    }
    let config: ServeConfig;
    try {
      const result = await cli.run(["serve", "status", "--json"], {
        timeoutMs: this.timing.readMs,
      });
      if (result.exitCode !== 0) {
        throw new Error(
          commandFailure(
            ["serve", "status", "--json"],
            result.stderr,
            result.stdout,
          ),
        );
      }
      config = parseServeConfig(result.stdout);
    } catch (error) {
      return failed(
        "error",
        `Couldn't read Tailscale Serve: ${errorMessage(error)}`,
        node,
        nodeFields,
      );
    }
    const dnsName = node.dnsName;
    const funnel = await this.funnelStatus(config, dnsName);
    const mapping = findPultMapping(config, dnsName, base.target);
    if (mapping === null) {
      const free = freeServePorts(config, base.target);
      return {
        cli,
        node,
        config,
        status: {
          ...base,
          ...nodeFields,
          funnel,
          state: free.length === 0 ? "conflict" : "not-served",
          message:
            free.length === 0
              ? conflictMessage(base.target)
              : "Set up Tailscale Serve for Pult in Settings → Tailscale, or run pult tailscale setup",
          checkedAt: this.now(),
        },
      };
    }
    const owned = await this.options.ownership.get();
    const url = serveUrl(dnsName, mapping.port);
    const previous = this.snapshot?.status;
    const serve: TailscaleServe = {
      port: mapping.port,
      url,
      owner:
        owned?.port === mapping.port && owned.target === base.target
          ? "pult"
          : "adopted",
      funnel: mapping.funnel,
    };
    return {
      cli,
      node,
      config,
      status: {
        ...base,
        ...nodeFields,
        funnel,
        state: "served",
        message: mapping.funnel
          ? `Tailscale Funnel points straight at Pult's main port, which refuses public traffic. Turn it off with \`tailscale funnel --https=${mapping.port} off\`, then use pult tailscale funnel on.`
          : null,
        serve,
        https: previous?.serve?.url === url ? previous.https : null,
        checkedAt: this.now(),
      },
    };
  }

  private async probe(
    url: string,
    remoteFetch: TailscaleCli["fetchHealth"],
  ): Promise<TailscaleProbe> {
    const checkedAt = this.now();
    const directFetch = (url: string, signal: AbortSignal) =>
      this.options.fetch(url, { signal });
    const fetchHealth = async (base: string, request = directFetch) => {
      const signal = AbortSignal.timeout(this.timing.probeMs);
      let response = await request(`${base}/health`, signal);
      for (
        let retries = FORBIDDEN_RETRIES;
        response.status === 403 && retries > 0;
        retries -= 1
      ) {
        await delay(this.timing.probeRetryMs, signal);
        response = await request(`${base}/health`, signal);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body: unknown = await response.json();
      if (
        typeof body !== "object" ||
        body === null ||
        !("ok" in body) ||
        body.ok !== true ||
        !("launchId" in body) ||
        typeof body.launchId !== "string" ||
        !body.launchId.trim()
      ) {
        throw new Error(`${base}/health returned no Pult server identity`);
      }
      return body.launchId;
    };
    let probe: TailscaleProbe;
    try {
      const [remote, local] = await Promise.all([
        fetchHealth(url, remoteFetch),
        fetchHealth(this.options.target()),
      ]);
      probe =
        remote !== local
          ? {
              result: "other-server",
              error: `${url} answers, but it is a different Pult server`,
              checkedAt,
            }
          : { result: "ok", error: null, checkedAt };
    } catch (error) {
      probe = {
        result: "no-answer",
        error: `Could not verify ${url}: ${errorMessage(error)}`,
        checkedAt,
      };
    }
    return probe;
  }

  private notify(previous: TailscaleStatus | null, next: TailscaleStatus) {
    const key = (status: TailscaleStatus) =>
      JSON.stringify({ ...status, checkedAt: 0, https: status.https?.result });
    if (previous !== null && key(previous) === key(next)) return;
    const availability = (status: TailscaleStatus | null) =>
      status === null ? null : JSON.stringify(availabilityOf(status));
    this.options.onChange?.(
      next,
      previous !== null && availability(previous) !== availability(next),
    );
  }
}

const FORBIDDEN_RETRIES = 8;

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

function conflictMessage(target: string): string {
  const ports = servePortCandidates(target).join(" and ");
  return `Ports ${ports} on this machine's tailnet address are already in use by other services. Free one (for a Tailscale Serve mapping, \`tailscale serve --https=<port> off\`), then set up again.`;
}

export function funnelMappingPort(
  config: ServeConfig,
  dnsName: string,
  owned: OwnedMapping,
): number | null {
  if (!config.https(owned.port) || !config.funnel(dnsName, owned.port)) {
    return null;
  }
  const proxy = config.rootProxy(dnsName, owned.port);
  return proxy !== null && proxiesTo(proxy, owned.target) ? owned.port : null;
}

export function listeningOn(
  address: string,
  port: number,
  timeoutMs = 750,
): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: address, port });
    const finish = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}
