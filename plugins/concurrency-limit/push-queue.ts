export const PUSH_WAITER_LEASE_MS = 30_000;
export const PUSH_HOLDER_LEASE_MS = 60_000;

export interface PushQueueEntry {
  readonly requestId: string;
  readonly threadId: string;
  readonly hostId: string;
  readonly running: boolean;
  readonly since: number;
}

export interface PushClaim {
  readonly hostId: string;
  readonly threadId: string;
  readonly requestId: string;
  readonly holding: boolean;
  readonly limit: number | null;
}

export type PushClaimResult =
  | { readonly status: "granted" }
  | {
      readonly status: "waiting";
      readonly ahead: number;
      readonly runningThreadIds: readonly string[];
    };

interface MutableEntry {
  requestId: string;
  threadId: string;
  hostId: string;
  running: boolean;
  since: number;
  seenAt: number;
}

export class PushQueue {
  readonly #now: () => number;
  readonly #onChange: () => void;
  readonly #entries = new Map<string, MutableEntry>();

  constructor(args: { now: () => number; onChange: () => void }) {
    this.#now = args.now;
    this.#onChange = args.onChange;
  }

  claim(claim: PushClaim): PushClaimResult {
    const now = this.#now();
    let changed = this.#prune(now);
    let entry = this.#entries.get(claim.requestId);
    if (entry === undefined) {
      entry = {
        requestId: claim.requestId,
        threadId: claim.threadId,
        hostId: claim.hostId,
        running: claim.holding,
        since: now,
        seenAt: now,
      };
      this.#entries.set(claim.requestId, entry);
      changed = true;
    }
    entry.seenAt = now;
    const onHost = this.#onHost(claim.hostId);
    const running = onHost.filter((candidate) => candidate.running);
    if (!entry.running) {
      const ahead = onHost
        .filter((candidate) => !candidate.running)
        .indexOf(entry);
      if (claim.limit !== null && running.length + ahead >= claim.limit) {
        if (changed) this.#onChange();
        return {
          status: "waiting",
          ahead,
          runningThreadIds: running.map((candidate) => candidate.threadId),
        };
      }
      entry.running = true;
      entry.since = now;
      changed = true;
    }
    if (changed) this.#onChange();
    return { status: "granted" };
  }

  release(requestId: string): void {
    if (this.#entries.delete(requestId)) this.#onChange();
  }

  list(): PushQueueEntry[] {
    this.#prune(this.#now());
    return [...this.#entries.values()].map(
      ({ requestId, threadId, hostId, running, since }) => ({
        requestId,
        threadId,
        hostId,
        running,
        since,
      }),
    );
  }

  #onHost(hostId: string): MutableEntry[] {
    return [...this.#entries.values()].filter(
      (entry) => entry.hostId === hostId,
    );
  }

  #prune(now: number): boolean {
    let changed = false;
    for (const entry of this.#entries.values()) {
      const lease = entry.running ? PUSH_HOLDER_LEASE_MS : PUSH_WAITER_LEASE_MS;
      if (now - entry.seenAt <= lease) continue;
      this.#entries.delete(entry.requestId);
      changed = true;
    }
    return changed;
  }
}
