import type { Host, InterfaceLanguage, MachineLifecycle } from "@pult/domain";
import { english, fillTemplate, translateRussian } from "@/lib/i18n";
import { formatRelativeTime } from "@/lib/relative-time";

export type MachineStatusTone = "online" | "attention" | "failed" | "offline";

export function machinePhaseLabel(
  lifecycle: MachineLifecycle,
): "Paused" | "Pausing" | "Resuming" | "Removing" | "Cleanup failed" | null {
  if (
    lifecycle.phase === "removing" &&
    lifecycle.teardown?.status === "failed"
  ) {
    return "Cleanup failed";
  }
  if (lifecycle.phase === "suspending") return "Pausing";
  if (lifecycle.phase === "suspended") return "Paused";
  if (lifecycle.phase === "resuming") return "Resuming";
  if (lifecycle.phase === "removing") return "Removing";
  return null;
}

export function machineStatusTone(host: Host): MachineStatusTone {
  if (machinePhaseLabel(host.lifecycle) === "Cleanup failed") return "failed";
  if (
    host.lifecycle.phase === "removing" ||
    host.lifecycle.phase === "suspending" ||
    host.lifecycle.phase === "resuming"
  )
    return "attention";
  return host.status === "connected" ? "online" : "offline";
}

export function machineStatusLabel({
  host,
  now,
  language = "en",
}: {
  host: Host;
  now: number;
  language?: InterfaceLanguage;
}): string {
  const t = language === "ru" ? translateRussian : english;
  const parts: string[] = [];
  const phase = machinePhaseLabel(host.lifecycle);
  parts.push(t(phase ?? (host.status === "connected" ? "Online" : "Offline")));
  if (host.lifecycle.message !== null) parts.push(host.lifecycle.message);
  else if (host.status !== "connected" && host.lastSeenAt !== null) {
    parts.push(
      fillTemplate(t("last seen {time}"), {
        time: formatRelativeTime({
          timestamp: host.lastSeenAt,
          now,
          language,
        }),
      }),
    );
  }
  return parts.join(" · ");
}

export function canReconnectMachine(host: Host): boolean {
  return host.status !== "connected" && host.lifecycle.phase === "active";
}

export function canForceRemoveMachine(host: Host): boolean {
  return (
    host.status !== "connected" &&
    host.lifecycle.phase === "removing" &&
    host.lifecycle.teardown?.status === "failed"
  );
}
