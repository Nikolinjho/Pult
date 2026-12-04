import type { LocalServer } from "./contract.js";

const SUMMARY_PORTS = 2;

export function formatUptime(startedAt: number, now: number) {
  const minutes = Math.floor(Math.max(0, now - startedAt) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function serverUrl(server: Pick<LocalServer, "port">) {
  return `http://localhost:${server.port}`;
}

export function orderServers(servers: readonly LocalServer[]) {
  return [...servers].sort(
    (a, b) =>
      Number(a.source !== "thread") - Number(b.source !== "thread") ||
      a.port - b.port,
  );
}

export function summarizeServers(servers: readonly LocalServer[]) {
  const ordered = orderServers(servers);
  return {
    shown: ordered.slice(0, SUMMARY_PORTS),
    hidden: Math.max(0, ordered.length - SUMMARY_PORTS),
  };
}
