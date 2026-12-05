import { isLoopbackAddress } from "@pult/config/loopback";

export type RequestOrigin =
  | { kind: "local" }
  | { kind: "remote"; via: "ingress" | "funnel-header" | "network" };

export interface RequestSocketInfo {
  localPort: number | null;
  remoteAddress: string | null;
}

export const FUNNEL_REQUEST_HEADER = "tailscale-funnel-request";

export function classifyRequestOrigin(args: {
  socket: RequestSocketInfo | null;
  isIngressPort(port: number): boolean;
  header(name: string): string | undefined;
}): RequestOrigin {
  if (
    args.socket !== null &&
    args.socket.localPort !== null &&
    args.isIngressPort(args.socket.localPort)
  ) {
    return { kind: "remote", via: "ingress" };
  }
  if (args.header(FUNNEL_REQUEST_HEADER) !== undefined) {
    return { kind: "remote", via: "funnel-header" };
  }
  if (
    args.socket !== null &&
    args.socket.remoteAddress !== null &&
    !isLoopbackAddress(args.socket.remoteAddress)
  ) {
    return { kind: "remote", via: "network" };
  }
  return { kind: "local" };
}

interface IncomingLike {
  socket?: { localPort?: number; remoteAddress?: string } | null;
}

export function requestSocketInfo(env: unknown): RequestSocketInfo | null {
  if (typeof env !== "object" || env === null || !("incoming" in env)) {
    return null;
  }
  const incoming = (env as { incoming: IncomingLike | undefined }).incoming;
  const socket = incoming?.socket;
  if (socket === undefined || socket === null) return null;
  return {
    localPort: typeof socket.localPort === "number" ? socket.localPort : null,
    remoteAddress:
      typeof socket.remoteAddress === "string" ? socket.remoteAddress : null,
  };
}

export function forwardedClientAddress(
  header: (name: string) => string | undefined,
  fallback: string | null,
): string | null {
  const forwarded = header("x-forwarded-for");
  if (forwarded !== undefined) {
    const last = forwarded.split(",").at(-1)?.trim();
    if (last !== undefined && last.length > 0 && last.length <= 64) return last;
  }
  return fallback;
}
