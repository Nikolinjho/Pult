import type { BridgeServer } from "@pult/mobile-bridge";

export const CONFIRM_THRESHOLD = 0.56;

export function pullProgress(translationY: number, travel: number) {
  if (!Number.isFinite(translationY) || travel <= 0) return 0;
  return Math.max(0, Math.min(1, -translationY / travel));
}

export function profileChoices(servers: readonly BridgeServer[]) {
  return servers.filter(
    (server) => !server.active && /^https?:\/\//u.test(server.origin),
  );
}

export function releaseProfile(
  start: BridgeServer | null,
  selection: BridgeServer,
  progress: number,
  canceled: boolean,
) {
  if (
    canceled ||
    start === null ||
    start.id !== selection.id ||
    start.origin !== selection.origin ||
    start.name !== selection.name ||
    selection.active ||
    !Number.isFinite(progress) ||
    progress < CONFIRM_THRESHOLD
  ) {
    return null;
  }
  return selection.id;
}

export function profileKeyAction(key: string, expanded: boolean) {
  switch (key) {
    case "ArrowLeft":
      return "previous";
    case "ArrowRight":
      return "next";
    case "ArrowUp":
    case " ":
      return "preview";
    case "Enter":
      return expanded ? "confirm" : "preview";
    case "ArrowDown":
    case "Escape":
      return "cancel";
    default:
      return null;
  }
}
