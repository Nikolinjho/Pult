import {
  ACTIVE_WINDOW_MS,
  type ClientChannel,
  type ReportPresenceInput,
} from "./contract.js";

interface ClientPresence {
  channel: ClientChannel;
  focused: boolean;
  activeAt: number;
}

export interface PresenceSnapshot {
  focusedNow: boolean;
  atComputer: boolean;
  lastDesktopActiveAt: number | null;
}

export interface Presence {
  report(input: ReportPresenceInput): void;
  snapshot(): PresenceSnapshot;
}

export function createPresence(now: () => number = Date.now): Presence {
  const clients = new Map<string, ClientPresence>();

  function prune(at: number): void {
    for (const [clientId, client] of clients) {
      if (at - client.activeAt >= ACTIVE_WINDOW_MS) clients.delete(clientId);
    }
  }

  return {
    report({ clientId, channel, focused }) {
      const at = now();
      prune(at);
      clients.set(clientId, { channel, focused, activeAt: at });
    },
    snapshot() {
      const at = now();
      prune(at);
      let focusedNow = false;
      let lastDesktopActiveAt: number | null = null;
      for (const client of clients.values()) {
        if (client.focused) focusedNow = true;
        if (
          client.channel === "desktop" &&
          (lastDesktopActiveAt === null || client.activeAt > lastDesktopActiveAt)
        ) {
          lastDesktopActiveAt = client.activeAt;
        }
      }
      return {
        focusedNow,
        atComputer: lastDesktopActiveAt !== null,
        lastDesktopActiveAt,
      };
    },
  };
}
