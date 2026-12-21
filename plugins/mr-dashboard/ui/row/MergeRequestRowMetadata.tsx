import { useMemo, useState } from "react";
import {
  experimental_useRpcKeyedQuery as useRpcKeyedQuery,
  type ExperimentalThreadRowMetadataDataInput,
  type ExperimentalThreadRowMetadataProps,
} from "@pult/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  mrDashboardRpcContract,
  type EnvironmentMergeRequest,
  type MergeRequest,
  type ThreadMergeRequestBadge,
} from "../../contract";
import { environmentMergeRequestsReadContract } from "../../read-contract";
import {
  MERGE_REQUEST_STATE_DISPLAY,
  describeMergeRequestStatus,
  mergeRequestBadgeLabel,
  mergeRequestCounts,
  mergeRequestGlyph,
  type MergeRequestGlyph,
} from "./display";
import { useShowOnThreadRows } from "./queries";
import { useRefetchOnShowAndFocus } from "./refetch-on-show";

export function MergeRequestGlyphMark({
  glyph,
}: {
  glyph: Exclude<MergeRequestGlyph, null>;
}) {
  return glyph === "running" ? (
    <span
      data-merge-request-glyph="running"
      className="flex size-3 shrink-0 items-center justify-center"
    >
      <span className="size-1.5 rounded-full bg-attention" />
    </span>
  ) : (
    <span
      data-merge-request-glyph="blocked"
      className="flex size-3 shrink-0 items-center justify-center"
    >
      <Icon
        name="X"
        className="size-3 shrink-0 text-destructive-text [&_path]:stroke-[2.75]"
      />
    </span>
  );
}

export function MergeRequestBadge({
  mergeRequest,
  others = 0,
}: {
  mergeRequest: MergeRequest;
  others?: number;
}) {
  const [hovered, setHovered] = useState(false);
  const state = MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state];
  const glyph = mergeRequestGlyph(mergeRequest);
  const counts = mergeRequestCounts(mergeRequest);
  const badge = (
    <span
      role="img"
      aria-label={
        others === 0
          ? mergeRequestBadgeLabel(mergeRequest)
          : `${mergeRequestBadgeLabel(mergeRequest)}, and ${others} more`
      }
      data-merge-request-badge={mergeRequest.state}
      className="flex shrink-0 items-center gap-1 text-xs leading-3.5 tabular-nums"
      onPointerEnter={hovered ? undefined : () => setHovered(true)}
    >
      <span className={"inline-flex items-center gap-1 " + state.className}>
        <Icon name={state.icon} className="size-3" aria-hidden />!
        {mergeRequest.iid}
      </span>
      {glyph === null ? null : <MergeRequestGlyphMark glyph={glyph} />}
      {others === 0 ? null : (
        <span className="text-muted-foreground">+{others}</span>
      )}
    </span>
  );
  if (!hovered) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent side="top" className="max-w-72">
        <div className="wrap-anywhere">
          !{mergeRequest.iid} {mergeRequest.title}
        </div>
        <div className="text-primary-foreground/75">
          {describeMergeRequestStatus(mergeRequest)}
          {counts.length === 0 ? null : ` · ${counts.join(", ")}`}
        </div>
        {others === 0 ? null : (
          <div className="text-primary-foreground/75">
            {others === 1
              ? "1 more merge request"
              : `${others} more merge requests`}
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

interface MergeRequestRows {
  environments: Record<string, EnvironmentMergeRequest> | undefined;
  threads: Record<string, ThreadMergeRequestBadge> | undefined;
}

const NO_ROWS: MergeRequestRows = { environments: {}, threads: {} };

export function useMergeRequestRows({
  threads,
}: ExperimentalThreadRowMetadataDataInput): MergeRequestRows {
  const enabled = useShowOnThreadRows();
  const keys = useMemo(
    () =>
      enabled
        ? [
            ...new Set(
              threads.flatMap((thread) => {
                const environmentId = thread.environment?.id;
                return environmentId == null ? [] : [environmentId];
              }),
            ),
          ]
        : [],
    [threads, enabled],
  );
  const threadIds = useMemo(
    () => (enabled ? [...new Set(threads.map((thread) => thread.id))] : []),
    [threads, enabled],
  );
  const query = useRpcKeyedQuery({
    contract: environmentMergeRequestsReadContract,
    method: "environmentMergeRequests",
    keys,
    enabled: keys.length > 0,
  });
  const badges = useRpcKeyedQuery({
    contract: mrDashboardRpcContract,
    method: "threadMergeRequestBadges",
    keys: threadIds,
    enabled: threadIds.length > 0,
  });
  useRefetchOnShowAndFocus({
    shown: keys.length > 0 ? "thread-row-metadata" : null,
    loaded: query.data !== undefined && Object.keys(query.data).length > 0,
    refetch: query.refetch,
  });
  const environments = query.data;
  const threadRows = badges.data;
  return useMemo(
    () => (enabled ? { environments, threads: threadRows } : NO_ROWS),
    [enabled, environments, threadRows],
  );
}

export function MergeRequestRowMetadata({
  thread,
  data,
}: ExperimentalThreadRowMetadataProps<MergeRequestRows>) {
  const badge = data?.threads?.[thread.id];
  if (badge?.outcome === "available")
    return (
      <MergeRequestBadge
        mergeRequest={badge.mergeRequest}
        others={badge.others}
      />
    );
  if (badge?.outcome === "absent") return null;
  const environmentId = thread.environment?.id ?? null;
  const row =
    environmentId === null ? undefined : data?.environments?.[environmentId];
  return row?.outcome === "available" ? (
    <MergeRequestBadge mergeRequest={row.mergeRequest} />
  ) : null;
}
