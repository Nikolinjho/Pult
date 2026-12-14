import { useMemo, useState } from "react";
import {
  experimental_Icon as Icon,
  experimental_usePaletteAction as usePaletteAction,
  type PluginNavPanelProps,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isNonImeKey } from "@/lib/ime-keyboard";
import { cn } from "@/lib/utils";
import {
  filterFeatures,
  groupFeatures,
  newUnexploredCount,
  sectionFromSubPath,
  toFeatureRows,
  type FeatureFilterMode,
  type FeatureRowView,
} from "./model";
import {
  useExploredFeatures,
  useFeatureDeclarations,
  useNewBaseline,
} from "./store";

export function ExploredCheck({
  feature,
  onToggle,
}: {
  feature: Pick<FeatureRowView, "title" | "explored">;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={feature.explored}
      aria-label={
        feature.explored
          ? `Mark ${feature.title} not explored`
          : `Mark ${feature.title} explored`
      }
      className={cn(
        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full hover:bg-state-hover",
        feature.explored ? "text-success-foreground" : "text-subtle-foreground",
      )}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <Icon
        name={feature.explored ? "CircleCheck" : "Circle"}
        className="size-4"
      />
    </button>
  );
}

function NewTag() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-border px-1.5 text-xs leading-5 text-success-foreground">
      New
    </span>
  );
}

function FeatureDetails({
  feature,
  onExplored,
}: {
  feature: FeatureRowView;
  onExplored: (value: boolean) => void;
}) {
  const action = usePaletteAction(feature.show);
  return (
    <div className="mt-2 space-y-1.5 text-xs text-muted-foreground">
      <div>
        Where: <span className="text-foreground">{feature.where}</span>
      </div>
      {feature.cli === null ? null : (
        <div className="flex min-w-0 items-center gap-1">
          <span className="shrink-0">CLI:</span>
          <code className="min-w-0 truncate rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
            {feature.cli}
          </code>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {action === null ? null : (
          <Button
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={(event) => {
              event.stopPropagation();
              onExplored(true);
              action.run();
            }}
          >
            Show me
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-xs"
          onClick={(event) => {
            event.stopPropagation();
            onExplored(!feature.explored);
          }}
        >
          {feature.explored ? "Mark not explored" : "Mark explored"}
        </Button>
      </div>
    </div>
  );
}

function FeatureRow({
  feature,
  open,
  onToggleOpen,
  onExplored,
}: {
  feature: FeatureRowView;
  open: boolean;
  onToggleOpen: () => void;
  onExplored: (value: boolean) => void;
}) {
  return (
    <div
      role="listitem"
      data-feature-id={feature.id}
      aria-expanded={open}
      tabIndex={0}
      onClick={onToggleOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (isNonImeKey(event, "Enter") || isNonImeKey(event, " ")) {
          event.preventDefault();
          onToggleOpen();
        }
      }}
      className={cn(
        "grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2.5 border-b border-border px-4 py-2 outline-none focus-visible:bg-state-hover",
        open ? "bg-state-active" : "hover:bg-state-hover",
      )}
    >
      <ExploredCheck
        feature={feature}
        onToggle={() => onExplored(!feature.explored)}
      />
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              "truncate text-sm font-medium",
              feature.explored ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {feature.title}
          </span>
          {feature.isNew ? <NewTag /> : null}
        </div>
        <div
          className={cn(
            "mt-0.5 text-xs text-muted-foreground",
            !open && "line-clamp-1",
          )}
        >
          {feature.description}
        </div>
        {open ? (
          <FeatureDetails feature={feature} onExplored={onExplored} />
        ) : null}
      </div>
      {open ? (
        <span />
      ) : (
        <span className="hidden max-w-56 truncate pt-0.5 text-right text-xs text-subtle-foreground @2xl:block">
          {feature.where}
        </span>
      )}
    </div>
  );
}

const MODES: readonly { value: FeatureFilterMode; label: string }[] = [
  { value: "all", label: "All" },
  { value: "new", label: "New" },
  { value: "todo", label: "Not explored" },
];

export function FeaturesPanel({ subPath }: PluginNavPanelProps) {
  const section = sectionFromSubPath(subPath);
  const { declarations, sections, error, reload } = useFeatureDeclarations({
    refresh: true,
  });
  const { explored, setExplored } = useExploredFeatures();
  const baseline = useNewBaseline({ panelSession: true });
  const [mode, setMode] = useState<FeatureFilterMode>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = useMemo(
    () => toFeatureRows(declarations ?? [], explored, baseline),
    [baseline, declarations, explored],
  );
  const newCount = newUnexploredCount(rows);
  const groups = useMemo(
    () =>
      groupFeatures(filterFeatures(rows, { section, mode, query }), sections),
    [mode, query, rows, section, sections],
  );

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <div
        data-testid="features-toolbar"
        className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-1.5"
      >
        <label className="flex h-7 w-full max-w-64 min-w-0 items-center gap-1.5 rounded-md border border-input bg-transparent px-2 @lg:w-64">
          <Icon
            name="Search"
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search features"
            aria-label="Search features"
            className="h-6 min-w-0 flex-1 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
          />
        </label>
        <Tabs
          className="ml-auto"
          value={mode}
          onValueChange={(value) => {
            const next = MODES.find((entry) => entry.value === value);
            if (next !== undefined) setMode(next.value);
          }}
        >
          <TabsList className="h-7 p-0.5">
            {MODES.map((entry) => (
              <TabsTrigger
                key={entry.value}
                value={entry.value}
                className="px-2 py-0.5 text-xs"
              >
                {entry.value === "new" ? `New ${newCount}` : entry.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {declarations === null ? (
          error === null ? (
            <div className="space-y-2 p-4" aria-label="Loading features">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
              <span>Couldn't load features: {error}</span>
              <Button size="sm" variant="outline" onClick={reload}>
                Retry
              </Button>
            </div>
          )
        ) : groups.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">
            {query.trim() !== ""
              ? "No features match your search."
              : mode === "todo"
                ? "Everything here is explored."
                : mode === "new"
                  ? "Nothing new since you last looked."
                  : "No features here yet."}
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.section} aria-label={group.section}>
              <h3 className="px-4 pt-4 pb-1.5 text-xs font-medium text-muted-foreground">
                {group.section}
                <span className="ml-1 text-subtle-foreground">
                  · {group.features.length}
                </span>
              </h3>
              <div role="list">
                {group.features.map((feature) => (
                  <FeatureRow
                    key={feature.id}
                    feature={feature}
                    open={openId === feature.id}
                    onToggleOpen={() =>
                      setOpenId((current) =>
                        current === feature.id ? null : feature.id,
                      )
                    }
                    onExplored={(value) => setExplored(feature.id, value)}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
