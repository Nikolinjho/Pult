import {
  experimental_ThreadRowMetadata as ThreadRowMetadata,
  type ExperimentalThreadRowMetadataSlotFilter,
} from "@pult/plugin-sdk/app";
import { useAtomValue } from "jotai";
import { Icon } from "@/components/ui/icon";
import { InfoRowTime } from "@pult/shared-ui/info-list-row";
import { cn } from "@/lib/utils";
import type { RowMetadataPlacement } from "../../shared/preferences.js";
import type { SidebarThread } from "../model/sidebar-thread.js";
import {
  sidebarRowMetadataPlacementAtom,
  sidebarShowRowBranchAtom,
  sidebarShowRowDiffStatsAtom,
  sidebarShowRowMetadataAtom,
  sidebarShowRowUpdatedAtAtom,
} from "../preferences/atoms.js";

export const GIT_DIFF_SIZE_SLOT = "pult--git/diff-size";

const DIFF_SIZE_ONLY: ExperimentalThreadRowMetadataSlotFilter = {
  include: [GIT_DIFF_SIZE_SLOT],
};
const ALL_BUT_DIFF_SIZE: ExperimentalThreadRowMetadataSlotFilter = {
  exclude: [GIT_DIFF_SIZE_SLOT],
};

export type RowMetadataSlots =
  | { kind: "none" }
  | { kind: "some"; filter: ExperimentalThreadRowMetadataSlotFilter | undefined };

export function rowMetadataSlots({
  pluginMetadata,
  diffStats,
}: {
  pluginMetadata: boolean;
  diffStats: boolean;
}): RowMetadataSlots {
  if (pluginMetadata && diffStats) return { kind: "some", filter: undefined };
  if (pluginMetadata) return { kind: "some", filter: ALL_BUT_DIFF_SIZE };
  if (diffStats) return { kind: "some", filter: DIFF_SIZE_ONLY };
  return { kind: "none" };
}

export interface ThreadRowDetailsLayout {
  branch: boolean;
  updatedAt: boolean;
  slots: RowMetadataSlots;
  placement: RowMetadataPlacement;
}

export function useThreadRowDetailsLayout(): ThreadRowDetailsLayout {
  const pluginMetadata = useAtomValue(sidebarShowRowMetadataAtom);
  const diffStats = useAtomValue(sidebarShowRowDiffStatsAtom);
  return {
    branch: useAtomValue(sidebarShowRowBranchAtom),
    updatedAt: useAtomValue(sidebarShowRowUpdatedAtAtom),
    slots: rowMetadataSlots({ pluginMetadata, diffStats }),
    placement: useAtomValue(sidebarRowMetadataPlacementAtom),
  };
}

export function hasThreadRowDetails(layout: ThreadRowDetailsLayout): boolean {
  return layout.branch || layout.updatedAt || layout.slots.kind !== "none";
}

export const THREAD_ROW_DETAILS_SELECTOR = "[data-thread-row-details]";

export function ThreadRowBranch({ branchName }: { branchName: string }) {
  return (
    <span
      data-has-items=""
      data-thread-row-branch=""
      title={branchName}
      className="flex min-w-0 shrink items-center gap-1 text-xs leading-3.5 text-muted-foreground"
    >
      <Icon name="GitBranch" className="size-3 shrink-0" aria-hidden />
      <span className="min-w-0 truncate">{branchName}</span>
    </span>
  );
}

export function ThreadRowUpdatedAt({
  timestamp,
  now,
}: {
  timestamp: number;
  now?: number;
}) {
  return (
    <span
      data-has-items=""
      data-thread-row-updated-at=""
      className="ml-auto flex shrink-0 items-center"
    >
      <InfoRowTime timestamp={timestamp} detail="Updated" now={now} />
    </span>
  );
}

export function ThreadRowDetails({
  thread,
  layout,
  className,
}: {
  thread: SidebarThread;
  layout: ThreadRowDetailsLayout;
  className?: string;
}) {
  const branchName = layout.branch
    ? (thread.environment?.branchName ?? null)
    : null;
  return (
    <span
      data-thread-row-details={layout.placement}
      className={cn("flex min-w-0 items-center gap-2", className)}
    >
      {branchName === null ? null : <ThreadRowBranch branchName={branchName} />}
      {layout.slots.kind === "none" ? null : (
        <ThreadRowMetadata
          thread={thread}
          experimental_slots={layout.slots.filter}
        />
      )}
      {layout.updatedAt ? (
        <ThreadRowUpdatedAt timestamp={thread.updatedAt} />
      ) : null}
    </span>
  );
}
