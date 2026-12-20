import { useMemo } from "react";
import { useSetAtom } from "jotai";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { SIDEBAR_CONTROL_PRIMARY_BUTTON_CLASS } from "@/components/ui/sidebar-row-classes";
import { cn } from "@/lib/utils";
import type { PreferenceValue } from "../../shared/preferences.js";
import { QUEUE_FILTER_LABELS, useTranslate } from "../language.js";
import type { ThreadComparator } from "../model/project-thread-groups.js";
import { useSidebarData } from "../model/use-sidebar-data.js";
import { sidebarQueueFilterAtom } from "../preferences/atoms.js";
import { ThreadRow, type ThreadRowOptions } from "../rows/ThreadRow.js";
import { SidebarHeaderControls } from "./SidebarHeaderControls.js";
import { TopLevelSidebarSection } from "./TopLevelSidebarSection.js";

const ROW_OPTIONS: ThreadRowOptions = {
  kind: "default",
  depth: 0,
  isCompact: false,
};

export function QueueFilteredThreads({
  filter,
  compareThreads,
  selectedThreadId,
  onProjectSelect,
}: {
  filter: Exclude<PreferenceValue<"queueFilter">, "all">;
  compareThreads: ThreadComparator;
  selectedThreadId?: string;
  onProjectSelect?: () => void;
}) {
  const t = useTranslate();
  const setFilter = useSetAtom(sidebarQueueFilterAtom);
  const { queueThreads, projectNamesById, status } = useSidebarData();
  const matches = queueThreads[filter];
  const sorted = useMemo(
    () => [...matches].sort(compareThreads),
    [matches, compareThreads],
  );
  const titles = useMemo(
    () =>
      new Map(
        queueThreads.all.map((thread) => [thread.id, thread.displayTitle]),
      ),
    [queueThreads.all],
  );
  const clear = () => setFilter("all");
  const label = t(QUEUE_FILTER_LABELS[filter]);

  return (
    <div className="@container">
      <TopLevelSidebarSection
        sectionId="queue"
        label={`${label} · ${matches.length}`}
        actionsAlwaysVisible
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t("Clear filter")}
              className={cn(
                SIDEBAR_CONTROL_PRIMARY_BUTTON_CLASS,
                "@xs:w-auto @xs:px-1 max-md:pointer-coarse:@xs:w-auto",
              )}
              onClick={clear}
            >
              <Icon name="X" className="@xs:hidden" />
              <span className="hidden @xs:inline">{t("Clear filter")}</span>
            </Button>
            <SidebarHeaderControls
              key={filter}
              label={t("Threads")}
              showNewThread={false}
            />
          </>
        }
      >
        {status === "error" || sorted.length === 0 ? (
          <div role="status" className="px-2 text-sm text-muted-foreground">
            {status === "error"
              ? t("Threads unavailable")
              : t("No matching threads")}
          </div>
        ) : null}
        {sorted.map((thread) => {
          const context =
            thread.parentThreadId === null
              ? projectNamesById.get(thread.projectId)
              : [t("Subthread"), titles.get(thread.parentThreadId)]
                  .filter(Boolean)
                  .join(" · ");
          return (
            <ThreadRow
              key={thread.id}
              thread={thread}
              crossProjectId={null}
              isActive={selectedThreadId === thread.id}
              onProjectSelect={onProjectSelect}
              options={ROW_OPTIONS}
              queueContext={[label, context].filter(Boolean).join(" · ")}
            />
          );
        })}
      </TopLevelSidebarSection>
    </div>
  );
}
