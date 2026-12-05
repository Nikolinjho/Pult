import {
  experimental_DetailRow as DetailRow,
  type ExperimentalThreadInfoProps,
} from "@pult/plugin-sdk/app";
import type { MergeRequest } from "../../contract";
import {
  MERGE_REQUEST_STATE_DISPLAY,
  describeMergeRequestStatus,
  isLive,
} from "./display";
import {
  MergeRequestStateIcon,
  MergeRequestStepLabel,
} from "./MergeRequestContextSegment";
import {
  useEnvironmentMergeRequest,
  useMergeRequestWatch,
  useOpenInDashboard,
} from "./queries";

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

export function MergeRequestInfoRow({
  threadId,
  environment,
}: ExperimentalThreadInfoProps) {
  const { mergeRequest } = useEnvironmentMergeRequest(environment?.id ?? null);
  return mergeRequest === null ? null : (
    <MergeRequestRow mergeRequest={mergeRequest} threadId={threadId} />
  );
}
