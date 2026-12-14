import { useMemo } from "react";
import {
  usePultNavigate,
  type PluginNavPanelProps,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { CHROME_SECTION_LABEL_CLASS } from "@/components/ui/chrome-style-tokens";
import { PROJECT_LIST_ACTION_BUTTON_CLASS } from "@/components/ui/sidebar-row-classes";
import { cn } from "@/lib/utils";
import {
  FEATURES_PANEL_PATH,
  sectionCounts,
  sectionFromSubPath,
  sectionsOf,
  toFeatureRows,
} from "./model";
import {
  useExploredFeatures,
  useFeatureDeclarations,
  useNewBaseline,
} from "./store";

function SectionRow({
  label,
  count,
  active,
  onSelect,
}: {
  label: string;
  count: number;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-current={active ? "page" : undefined}
      onClick={onSelect}
      className={cn(
        PROJECT_LIST_ACTION_BUTTON_CLASS,
        "w-full",
        active && "bg-sidebar-accent text-sidebar-foreground",
      )}
    >
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">
        {count}
      </span>
    </Button>
  );
}

export function FeaturesSidebar({ subPath }: PluginNavPanelProps) {
  const navigate = usePultNavigate();
  const active = sectionFromSubPath(subPath);
  const { declarations, sections } = useFeatureDeclarations({
    refresh: false,
  });
  const { explored } = useExploredFeatures();
  const baseline = useNewBaseline({ panelSession: true });
  const rows = useMemo(
    () => toFeatureRows(declarations ?? [], explored, baseline),
    [baseline, declarations, explored],
  );
  const counts = sectionCounts(rows);
  const exploredCount = rows.filter((row) => row.explored).length;
  const percent =
    rows.length === 0 ? 0 : Math.round((exploredCount / rows.length) * 100);
  const select = (section: string | null) =>
    navigate.toPluginPanel(FEATURES_PANEL_PATH, {
      subPath: section ?? "",
      replace: true,
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col px-2 pb-2">
      <div className="px-2 pt-1 pb-3" data-testid="features-progress">
        <div className="text-xs text-muted-foreground">
          Explored {exploredCount} of {rows.length}
        </div>
        <div
          role="progressbar"
          aria-label="Explored features"
          aria-valuemin={0}
          aria-valuemax={rows.length}
          aria-valuenow={exploredCount}
          className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-success-foreground transition-[width]"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      <div className={cn(CHROME_SECTION_LABEL_CLASS, "px-2")}>Sections</div>
      <div className="mt-1 space-y-0.5">
        <SectionRow
          label="All"
          count={rows.length}
          active={active === null}
          onSelect={() => select(null)}
        />
        {sectionsOf(rows, sections).map((section) => (
          <SectionRow
            key={section}
            label={section}
            count={counts.get(section) ?? 0}
            active={active === section}
            onSelect={() => select(section)}
          />
        ))}
      </div>
    </div>
  );
}
