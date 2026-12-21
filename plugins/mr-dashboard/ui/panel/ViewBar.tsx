import { usePanelLanguage } from "./language";
import type { ReactNode } from "react";

export function ViewBar({
  breadcrumb,
  children,
}: {
  breadcrumb: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
      <div className="min-w-0 flex-1 basis-56">{breadcrumb}</div>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

export function Breadcrumb({
  parent,
  onParent,
  trail,
  current,
}: {
  parent: string;
  onParent: () => void;
  trail: readonly string[];
  current: string;
}) {
  const { t } = usePanelLanguage();
  return (
    <nav
      aria-label={t("Breadcrumb")}
      className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
    >
      <button
        type="button"
        onClick={onParent}
        className="min-w-0 text-left wrap-anywhere underline underline-offset-2 hover:text-foreground"
      >
        {parent}
      </button>
      {trail.map((entry) => (
        <span key={entry} className="shrink-0">
          › {entry}
        </span>
      ))}
      <span className="min-w-0 font-medium wrap-anywhere text-foreground">
        › {current}
      </span>
    </nav>
  );
}
