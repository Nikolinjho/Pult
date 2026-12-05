export interface SignInLimits {
  perClientFailures: number;
  perClientWindowMs: number;
  globalFailures: number;
  globalWindowMs: number;
  lockoutMs: number;
}

export const DEFAULT_SIGN_IN_LIMITS: SignInLimits = {
  perClientFailures: 5,
  perClientWindowMs: 15 * 60_000,
  globalFailures: 20,
  globalWindowMs: 60 * 60_000,
  lockoutMs: 60 * 60_000,
};

export type SignInGate =
  | { allowed: true }
  | { allowed: false; reason: "client" | "locked"; retryAfterMs: number };

export class SignInLimiter {
  private readonly clients = new Map<string, number[]>();
  private globalFailures: number[] = [];
  private lockedUntilAt: number | null = null;

  constructor(
    private readonly limits: SignInLimits,
    private readonly now: () => number,
  ) {}

  lockedUntil(): number | null {
    if (this.lockedUntilAt !== null && this.lockedUntilAt <= this.now()) {
      this.lockedUntilAt = null;
    }
    return this.lockedUntilAt;
  }

  check(client: string): SignInGate {
    const now = this.now();
    const locked = this.lockedUntil();
    if (locked !== null) {
      return { allowed: false, reason: "locked", retryAfterMs: locked - now };
    }
    const recent = this.recent(client, now);
    if (recent.length >= this.limits.perClientFailures) {
      const oldest = recent[0] as number;
      return {
        allowed: false,
        reason: "client",
        retryAfterMs: oldest + this.limits.perClientWindowMs - now,
      };
    }
    return { allowed: true };
  }

  recordFailure(client: string): { lockedOut: boolean } {
    const now = this.now();
    this.clients.set(client, [...this.recent(client, now), now]);
    this.globalFailures = [
      ...this.globalFailures.filter(
        (at) => at > now - this.limits.globalWindowMs,
      ),
      now,
    ];
    if (
      this.globalFailures.length >= this.limits.globalFailures &&
      this.lockedUntil() === null
    ) {
      this.lockedUntilAt = now + this.limits.lockoutMs;
      return { lockedOut: true };
    }
    return { lockedOut: false };
  }

  recordSuccess(client: string): void {
    this.clients.delete(client);
  }

  unlock(): void {
    this.lockedUntilAt = null;
    this.globalFailures = [];
    this.clients.clear();
  }

  private recent(client: string, now: number): number[] {
    const recent = (this.clients.get(client) ?? []).filter(
      (at) => at > now - this.limits.perClientWindowMs,
    );
    if (recent.length === 0) this.clients.delete(client);
    else this.clients.set(client, recent);
    return recent;
  }
}
