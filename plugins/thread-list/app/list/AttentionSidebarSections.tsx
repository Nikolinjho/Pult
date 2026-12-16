import { useTranslate } from "../language.js";
import { memo, useMemo } from "react";
import type {
  AttentionSectionId,
  AttentionThreadGroups,
} from "../model/attention-threads.js";
import {
  buildProjectThreadGroups,
  type ThreadComparator,
} from "../model/project-thread-groups.js";
import type { SidebarThread } from "../model/sidebar-thread.js";
import type { CollapsibleSidebarSectionId } from "../model/sidebar-section-id.js";
import { AttentionPreviewContext } from "../rows/ThreadRowAttentionPreview.js";
import { ProjectThreadTree } from "./ProjectRow.js";
import { TopLevelSidebarSection } from "./TopLevelSidebarSection.js";
import { useAttentionPreviews } from "./useAttentionPreviews.js";
import {
  SIDEBAR_SECTION_STACK_CLASS,
  SIDEBAR_SECTION_STACK_GAP_CLASS,
} from "./SidebarSectionOrderList.js";
import { cn } from "@/lib/utils";

interface AttentionSidebarSectionsProps {
  groups: AttentionThreadGroups;
  compareThreads: ThreadComparator;
  selectedThreadId?: string;
  collapsedSectionIds: ReadonlySet<CollapsibleSidebarSectionId>;
  collapsedThreadIds: Set<string>;
  collapsedEnvironmentIds: Set<string>;
  onProjectSelect?: () => void;
  onToggleCollapsed: (sectionId: CollapsibleSidebarSectionId) => void;
  onToggleThreadCollapsed: (threadId: string) => void;
  onToggleEnvironmentCollapsed: (environmentId: string) => void;
}

const SECTION_LABELS: Record<AttentionSectionId, string> = {
  needsYou: "Needs you",
  working: "Working",
};

interface AttentionSectionProps extends Omit<
  AttentionSidebarSectionsProps,
  "groups"
> {
  sectionId: AttentionSectionId;
  threads: readonly SidebarThread[];
}

function AttentionSection({
  sectionId,
  threads,
  compareThreads,
  selectedThreadId,
  collapsedSectionIds,
  collapsedThreadIds,
  collapsedEnvironmentIds,
  onProjectSelect,
  onToggleCollapsed,
  onToggleThreadCollapsed,
  onToggleEnvironmentCollapsed,
}: AttentionSectionProps) {
  const t = useTranslate();
  const rootItems = useMemo(
    () => buildProjectThreadGroups(threads, compareThreads, false),
    [compareThreads, threads],
  );
  const threadListState = useMemo(
    () => ({ status: "ready" as const, threads: [...threads] }),
    [threads],
  );
  if (threads.length === 0) return null;
  return (
    <TopLevelSidebarSection
      label={t(SECTION_LABELS[sectionId])}
      sectionId={sectionId}
      collapsedThreads={threads}
      collapseControl={{
        isCollapsed: collapsedSectionIds.has(sectionId),
        onToggleCollapsed: () => onToggleCollapsed(sectionId),
      }}
    >
      <ProjectThreadTree
        rootItems={rootItems}
        threadListState={threadListState}
        compareThreads={compareThreads}
        selectedThreadId={selectedThreadId}
        collapsedThreadIds={collapsedThreadIds}
        collapsedEnvironmentIds={collapsedEnvironmentIds}
        onProjectSelect={onProjectSelect}
        onToggleThreadCollapsed={onToggleThreadCollapsed}
        onToggleEnvironmentCollapsed={onToggleEnvironmentCollapsed}
      />
    </TopLevelSidebarSection>
  );
}

export const AttentionSidebarSections = memo(function AttentionSidebarSections({
  groups,
  ...props
}: AttentionSidebarSectionsProps) {
  const previews = useAttentionPreviews(groups.needsYou);
  if (groups.attentionThreadIds.size === 0) return null;
  return (
    <div
      className={cn(
        SIDEBAR_SECTION_STACK_CLASS,
        SIDEBAR_SECTION_STACK_GAP_CLASS,
      )}
    >
      <AttentionPreviewContext.Provider value={previews}>
        <AttentionSection
          {...props}
          sectionId="needsYou"
          threads={groups.needsYou}
        />
      </AttentionPreviewContext.Provider>
      <AttentionSection
        {...props}
        sectionId="working"
        threads={groups.working}
      />
    </div>
  );
});
