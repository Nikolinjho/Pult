import {
  experimental_DetailRow as DetailRow,
  type ExperimentalThreadInfoProps,
} from "@pult/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { MergeRequest, ThreadMergeRequestEntry } from "../../contract";
import {
  MERGE_REQUEST_STATE_DISPLAY,
  describeMergeRequestStatus,
  isLive,
} from "./display";
import {
  MergeRequestStateIcon,
  MergeRequestStepLabel,
  entryRepositoryName,
} from "./MergeRequestContextSegment";
import { MergeRequestGlyphMark } from "./MergeRequestRowMetadata";
import { mergeRequestGlyph } from "./display";
import { useMergeRequestWatch, useOpenInDashboard } from "./queries";
import { useThreadMergeRequestSelection } from "./thread-selection";

export function MergeRequestSummary({
  mergeRequest,
  watching,
  onOpen,
}: {
  mergeRequest: MergeRequest;
  watching: boolean;
  onOpen: () => void;
}) {
  return (
    <span className="flex h-5 max-w-full min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={onOpen}
        title={mergeRequest.title}
        aria-label={`Merge request !${mergeRequest.iid}: ${describeMergeRequestStatus(mergeRequest)}. Open in MR dashboard`}
        className="flex min-w-0 items-center gap-2 overflow-hidden text-xs text-foreground transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span className="shrink-0 text-muted-foreground">
          !{mergeRequest.iid}
        </span>
        <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full border border-border bg-background px-1.5 text-muted-foreground">
          <MergeRequestStateIcon
            mergeRequest={mergeRequest}
            className="size-3.5"
          />
          <span>{MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state].label}</span>
        </span>
        <MergeRequestStepLabel mergeRequest={mergeRequest} />
      </button>
      {watching ? (
        <span className="shrink-0 text-xs text-muted-foreground">Watching</span>
      ) : null}
    </span>
  );
}

function MergeRequestRow({
  mergeRequest,
  threadId,
}: {
  mergeRequest: MergeRequest;
  threadId: string;
}) {
  const openInDashboard = useOpenInDashboard();
  const watch = useMergeRequestWatch(mergeRequest.key, threadId);
  return (
    <DetailRow icon="GitMerge" label="Merge request">
      <MergeRequestSummary
        mergeRequest={mergeRequest}
        watching={isLive(mergeRequest) && watch.state?.watching === true}
        onOpen={() => openInDashboard(mergeRequest.key)}
      />
    </DetailRow>
  );
}

function MergeRequestListItem({
  entry,
  selected,
  onSelect,
  onOpen,
}: {
  entry: ThreadMergeRequestEntry;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const { mergeRequest } = entry;
  const glyph = mergeRequestGlyph(mergeRequest);
  const dimmed = !isLive(mergeRequest);
  return (
    <li className="flex min-w-0 items-center gap-1">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        title={`${mergeRequest.projectPath}!${mergeRequest.iid} ${mergeRequest.title}`}
        className={cn(
          "flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 text-xs transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          selected
            ? "bg-state-active text-foreground"
            : "text-muted-foreground",
          dimmed && !selected && "text-subtle-foreground",
        )}
      >
        <span
          className={cn(
            "shrink-0 tabular-nums",
            MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state].className,
          )}
        >
          !{mergeRequest.iid}
        </span>
        {glyph === null ? null : <MergeRequestGlyphMark glyph={glyph} />}
        <span
          className={cn(
            "min-w-0 truncate",
            (!dimmed || selected) && "text-foreground",
          )}
        >
          {mergeRequest.title}
        </span>
        <span className="ml-auto shrink-0">{entryRepositoryName(entry)}</span>
      </button>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open !${mergeRequest.iid} in MR dashboard`}
        title="Open in MR dashboard"
        className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Icon name="ArrowUpRight" className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

export function MergeRequestInfoRow({ threadId }: ExperimentalThreadInfoProps) {
  const { entries, selected, select } =
    useThreadMergeRequestSelection(threadId);
  const openInDashboard = useOpenInDashboard();
  const only = entries.length === 1 ? entries[0] : undefined;
  if (only !== undefined)
    return (
      <MergeRequestRow mergeRequest={only.mergeRequest} threadId={threadId} />
    );
  if (entries.length === 0) return null;
  return (
    <DetailRow icon="GitMerge" label="MRs">
      <ul className="flex min-w-0 flex-col gap-0.5" aria-label="Merge requests">
        {entries.map((entry) => (
          <MergeRequestListItem
            key={entry.mergeRequest.key}
            entry={entry}
            selected={entry.mergeRequest.key === selected?.mergeRequest.key}
            onSelect={() => select(entry)}
            onOpen={() => openInDashboard(entry.mergeRequest.key)}
          />
        ))}
      </ul>
    </DetailRow>
  );
}
