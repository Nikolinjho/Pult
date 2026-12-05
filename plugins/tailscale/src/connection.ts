import { experimental_spawnHostProcess as spawnHostProcess } from "@pult/plugin-sdk/process";
import type { ChildProcess } from "node:child_process";
import {
  access,
  chmod,
  constants,
  mkdir,
  mkdtemp,
  rm,
  stat,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fetchManagedHealth } from "./managed-health.js";
import {
  execTailscale,
  tailscaleCandidates,
  type LocateTailscale,
  type TailscaleCli,
} from "./tailscale-cli.js";

export interface TailscaleConnection {
  readonly managed: boolean;
  locate: LocateTailscale;
  canStart(cli: TailscaleCli): Promise<boolean>;
  start(cli: TailscaleCli): Promise<void>;
  hasSavedLogin(): Promise<boolean>;
  dispose(): Promise<void>;
}

interface Options {
  locate: LocateTailscale;
  candidates?: readonly string[];
  directory?: () => string;
  stateDirectory?: () => string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  startupMs?: number;
}

export const MANAGED_STATE_FILE = "tailscaled.state";

export class ManagedTailscale implements TailscaleConnection {
  private readonly options: Options;
  private child: ChildProcess | null = null;
  private cli: TailscaleCli | null = null;
  private directory: string | null = null;
  private starting: Promise<void> | null = null;
  private disposed = false;

  constructor(options: Options) {
    this.options = options;
  }

  get managed(): boolean {
    return (
      this.child !== null &&
      this.child.exitCode === null &&
      this.child.signalCode === null
    );
  }

  locate = async (): Promise<TailscaleCli | null> =>
    this.managed && this.cli !== null ? this.cli : this.options.locate();

  get persistent(): boolean {
    return this.options.stateDirectory !== undefined;
  }

  async hasSavedLogin(): Promise<boolean> {
    const directory = this.options.stateDirectory?.();
    if (directory === undefined) return false;
    const file = await stat(path.join(directory, MANAGED_STATE_FILE)).catch(
      () => null,
    );
    return file !== null && file.isFile() && file.size > 0;
  }

  private async stateArgs(): Promise<string[]> {
    const directory = this.options.stateDirectory?.();
    if (directory === undefined) {
      return ["--state=mem:", `--statedir=${this.directory}`];
    }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700);
    const file = path.join(directory, MANAGED_STATE_FILE);
    await chmod(file, 0o600).catch(() => undefined);
    return [`--state=${file}`, `--statedir=${directory}`];
  }

  private async protectState(): Promise<void> {
    const directory = this.options.stateDirectory?.();
    if (directory === undefined) return;
    await chmod(path.join(directory, MANAGED_STATE_FILE), 0o600).catch(
      () => undefined,
    );
  }

  async canStart(cli: TailscaleCli): Promise<boolean> {
    return (await this.managedCliPath(cli)) !== null;
  }

  private async managedCliPath(cli: TailscaleCli): Promise<string | null> {
    if ((this.options.platform ?? process.platform) !== "darwin") return null;
    const env = this.options.env ?? process.env;
    if (env.PULT_TAILSCALE_SOCKET?.trim()) return null;
    const override = env.PULT_TAILSCALE_CLI?.trim();
    const candidates = override
      ? [override]
      : [
          cli.path,
          ...(this.options.candidates ?? tailscaleCandidates("darwin", env)),
        ];
    for (const candidate of new Set(candidates)) {
      if (path.basename(candidate) !== "tailscale") continue;
      try {
        await Promise.all([
          access(candidate, constants.X_OK),
          access(
            path.join(path.dirname(candidate), "tailscaled"),
            constants.X_OK,
          ),
        ]);
        return candidate;
      } catch {
        continue;
      }
    }
    return null;
  }

  start(cli: TailscaleCli): Promise<void> {
    if (this.starting !== null) return this.starting;
    const pending = this.launch(cli).finally(() => {
      if (this.starting === pending) this.starting = null;
    });
    this.starting = pending;
    return pending;
  }

  private async launch(cli: TailscaleCli): Promise<void> {
    if (this.disposed) throw new Error("Tailscale connection is closed");
    if (this.managed) return;
    const cliPath = await this.managedCliPath(cli);
    if (cliPath === null) {
      throw new Error(
        "Start Tailscale on this server's machine, then try again.",
      );
    }
    await this.stop();
    const root = this.options.directory?.() ?? os.tmpdir();
    this.directory = await mkdtemp(path.join(root, "pult-ts-"));
    const socket = path.join(this.directory, "ts.sock");
    const stateArgs = await this.stateArgs();
    const managedCli: TailscaleCli = {
      ...execTailscale(cliPath, socket),
      fetchHealth: (url, signal) =>
        fetchManagedHealth(cliPath, socket, url, signal),
    };
    const child = spawnHostProcess(
      path.join(path.dirname(cliPath), "tailscaled"),
      [
        "--tun=userspace-networking",
        ...stateArgs,
        `--socket=${socket}`,
        "--port=0",
      ],
      {
        env: {
          ...(this.options.env ?? process.env),
          TS_BIND_TO_INTERFACE_BY_ROUTE: "1",
        },
        stdio: "ignore",
      },
    );
    this.child = child;
    let failed = false;
    child.once("error", () => {
      failed = true;
    });
    try {
      const deadline = Date.now() + (this.options.startupMs ?? 10_000);
      while (Date.now() < deadline) {
        if (this.disposed) throw new Error("Tailscale connection is closed");
        if (failed || child.exitCode !== null || child.signalCode !== null) {
          throw new Error(
            "Tailscale service exited before it was ready. Check the Tailscale installation.",
          );
        }
        if ((await stat(socket).catch(() => null))?.isSocket()) {
          const result = await managedCli.run(["status", "--json"], {
            timeoutMs: 1_000,
          });
          if (result.stdout.trim() !== "") {
            this.cli = managedCli;
            await this.protectState();
            return;
          }
        }
        await delay(50);
      }
      throw new Error(
        "Tailscale service did not become ready. Try connecting again.",
      );
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.starting?.catch(() => undefined);
    await this.stop();
  }

  private async stop(): Promise<void> {
    const child = this.child;
    this.child = null;
    this.cli = null;
    if (
      child !== null &&
      child.pid !== undefined &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 1_000);
        child.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill("SIGTERM");
      });
    }
    if (this.directory !== null) {
      await rm(this.directory, { recursive: true, force: true });
      this.directory = null;
    }
  }
}
