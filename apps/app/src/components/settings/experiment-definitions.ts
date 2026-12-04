import { experimentKeys, type ExperimentKey } from "@pult/domain";

export const EXPERIMENT_DEFINITIONS: Record<
  VisibleExperimentKey,
  { label: string; description: string }
> = {
  agentCpuPriority: {
    label: "Lower agent CPU priority",
    description:
      "Keep Pult responsive when agents saturate the CPU. Agent processes, setup and teardown scripts, and the builds and tests they launch run at a lower CPU priority; on macOS the Pult server and machine daemon also get app-level scheduling. Terminals keep normal priority. Turning it on or off takes effect after restarting Pult.",
  },
  compactExpiredCache: {
    label: "Compact before resuming expired sessions",
    description:
      "When an idle thread holds at least 100k tokens and its prompt cache has expired, the composer offers to compact before your next send. Available for providers that support compaction.",
  },
  keyedPluginCss: {
    label: "Faster styles inside plugins",
    description:
      "Load each plugin's stylesheet so the browser can skip it inside other plugins' UI, such as the sidebar and composer, which makes style updates there cheaper. Pult marks plugin UI that a plugin labeled the old way so its styles still apply. Applies after a reload.",
  },
  performanceDiagnostics: {
    label: "Server performance diagnostics",
    description:
      "Collect CPU profiles and detailed performance logs while the server was launched with --perf-diagnostics. Turning this off stops collection; saved profiles remain.",
  },
  resumeDaemonSessions: {
    label: "Keep machines connected through network drops",
    description:
      "When a machine's connection to the server drops for under 30 seconds, it picks up where it left off instead of reconnecting from scratch, so its terminals and running requests carry on. Applies from the next drop.",
  },
  skipFocusedThreadNotifications: {
    label: "Skip notifications for the thread you're viewing",
    description:
      "Don't show a system notification for a thread that is open in a visible, focused Pult window or tab. Other threads, and the same thread in a window you're not using, still notify.",
  },
  threadContextCard: {
    label: "Thread context card",
    description:
      "Show a thread's changes, pull request, and parent and child threads in a card at the upper-right of each thread pane instead of above the composer. A header button opens or pins it; wide panes keep it beside the transcript.",
  },
  walCheckpointWorker: {
    label: "Background database checkpoints",
    description:
      "Copy recent writes into Pult's database files on a background thread instead of during a save, so heavy writing doesn't pause the server. Applies immediately.",
  },
};
type VisibleExperimentKey = Exclude<
  ExperimentKey,
  "pluginUpdates" | "serverMove"
>;

export function visibleExperimentKeys(
  performanceDiagnosticsAvailable: boolean,
): VisibleExperimentKey[] {
  return experimentKeys.filter(
    (key): key is VisibleExperimentKey =>
      key !== "pluginUpdates" &&
      key !== "serverMove" &&
      (key !== "performanceDiagnostics" || performanceDiagnosticsAvailable),
  );
}
