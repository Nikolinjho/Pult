import type { ReactNode } from "react";
import { PageShell } from "@/components/ui/page-shell.js";

export function LoadErrorState({
  title,
  reason = null,
  children,
}: {
  title: string;
  reason?: string | null;
  children: ReactNode;
}) {
  return (
    <PageShell contentClassName="min-h-full items-center justify-center">
      <div role="alert" className="space-y-3 py-12 text-center">
        <p className="text-sm text-destructive-text">{title}</p>
        {reason ? (
          <p className="text-xs text-muted-foreground wrap-anywhere">
            {reason}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {children}
        </div>
      </div>
    </PageShell>
  );
}
