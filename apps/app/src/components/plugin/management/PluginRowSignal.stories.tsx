import type { ReactNode } from "react";
import { PluginRowSignalView } from "./PluginRowSignal";

export default {
  title: "plugin/Row Signal",
};

function StateRow({
  label,
  children,
}: {
  label: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="flex min-h-7 items-center">{children}</span>
    </div>
  );
}

export const RuntimeStatus = () => (
  <div className="flex max-w-xl flex-col gap-3 p-4">
    <StateRow label="Degraded plugin">
      <PluginRowSignalView
        signal={{
          icon: "AlertTriangle",
          label: "Degraded",
          tone: "warning",
          detail: "One background service failed.",
        }}
        onStatusClick={() => {}}
      />
    </StateRow>
  </div>
);
