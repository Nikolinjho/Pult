import { useMemo } from "react";
import type {
  ExperimentalThreadRowMetadataDataInput,
  ExperimentalThreadRowMetadataProps,
} from "@pult/plugin-sdk/app";
import { DiffStatsTally } from "@pult/shared-ui/diff-stats-tally";
import type { WorkspaceStatus } from "../../contract.js";
import { formatChangeSummary, toChangeTally } from "../workspace-change-summary.js";
import { useGitWorkspaces } from "../queries.js";

export const DIFF_SIZE_ROW_METADATA_ID = "diff-size";

type DiffSizeRows = ReadonlyMap<string, WorkspaceStatus>;

export function useDiffSizeRows({
  threads,
}: ExperimentalThreadRowMetadataDataInput): DiffSizeRows {
  const environmentIds = useMemo(
    () => [
      ...new Set(
        threads.flatMap((thread) => {
          const environmentId = thread.environment?.id;
          return environmentId == null ? [] : [environmentId];
        }),
      ),
    ],
    [threads],
  );
  return useGitWorkspaces(environmentIds);
}

export function DiffSizeRowMetadata({
  thread,
  data,
}: ExperimentalThreadRowMetadataProps<DiffSizeRows>) {
  const environmentId = thread.environment?.id ?? null;
  const workspace = environmentId === null ? undefined : data.get(environmentId);
  if (workspace === undefined) return null;
  const tally = toChangeTally(workspace.allChanges);
  if (tally.insertions === 0 && tally.deletions === 0) return null;
  return (
    <span
      role="img"
      aria-label={`Changes: ${formatChangeSummary(tally)}`}
      title={formatChangeSummary(tally)}
      data-diff-size=""
      className="flex shrink-0 items-center text-xs leading-3.5 tabular-nums"
    >
      <DiffStatsTally
        insertions={tally.insertions}
        deletions={tally.deletions}
        hideZero
      />
    </span>
  );
}
