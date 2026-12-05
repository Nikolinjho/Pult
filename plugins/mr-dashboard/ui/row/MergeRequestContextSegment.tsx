import {
  experimental_useThreadContextKind,
  type ExperimentalThreadContextSegmentInput,
  type ExperimentalThreadContextSegmentProps,
  type ExperimentalThreadContextSegmentReference,
} from "@pult/plugin-sdk/app";
import { CONTEXT_CARD_SEGMENT_CLASS } from "@/components/ui/chrome-style-tokens";
import { Icon } from "@/components/ui/icon";
import {
  BannerActionSlot,
  PromptBannerActionButton,
} from "@/components/ui/prompt-banner-actions";
import { cn } from "@/lib/utils";
import type { MergeRequest, WatchState } from "../../contract";
import {
  MERGE_REQUEST_STATE_DISPLAY,
  MERGE_REQUEST_STEP_TONE_CLASS,
  describeMergeRequestStatus,
  isLive,
  mergeRequestGlyph,
  mergeRequestStep,
} from "./display";
import { MergeRequestGlyphMark } from "./MergeRequestRowMetadata";
import {
  useEnvironmentMergeRequest,
  useMergeRequestWatch,
  useOpenInDashboard,
} from "./queries";

const CHANGED_FILES_SEGMENT_KEY = "pult--git/changed-files";

export function useMergeRequestSegmentVisible(
  input: ExperimentalThreadContextSegmentInput,
): boolean {
  const show = experimental_useThreadContextKind() === "banner";
  return (
    useEnvironmentMergeRequest(show ? (input.environment?.id ?? null) : null)
      .mergeRequest !== null
  );
}

export function MergeRequestStateIcon({
  mergeRequest,
  className,
}: {
  mergeRequest: MergeRequest;
  className?: string;
}) {
  const display = MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state];
  return (
    <Icon
      name={display.icon}
      className={cn("size-4 shrink-0", display.className, className)}
      aria-hidden="true"
    />
  );
}

export function MergeRequestStepLabel({
  mergeRequest,
}: {
  mergeRequest: MergeRequest;
}) {
  const step = mergeRequestStep(mergeRequest);
  if (step === null) return null;
  return (
    <>
      <span aria-hidden>·</span>
      <span
        className={cn(
          "min-w-0 shrink truncate",
          MERGE_REQUEST_STEP_TONE_CLASS[step.tone],
        )}
      >
        {step.label}
      </span>
    </>
  );
}

function isLabelShown(
  segments: readonly ExperimentalThreadContextSegmentReference[],
): boolean {
  return (
    segments.length === 1 ||
    (segments.length === 2 &&
      segments.some((segment) => segment.key === CHANGED_FILES_SEGMENT_KEY))
  );
}

export function MergeRequestSegmentButton({
  mergeRequest,
  segments,
  onOpen,
}: {
  mergeRequest: MergeRequest;
  segments: readonly ExperimentalThreadContextSegmentReference[];
  onOpen: () => void;
}) {
  const isAlone = segments.length === 1;
  const glyph = mergeRequestGlyph(mergeRequest);
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`!${mergeRequest.iid} ${mergeRequest.title}`}
      aria-label={`Merge request !${mergeRequest.iid}: ${describeMergeRequestStatus(mergeRequest)}. Open in MR dashboard`}
      className={cn(
        "flex min-w-8 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground transition-colors hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        CONTEXT_CARD_SEGMENT_CLASS,
      )}
    >
      <span className="flex h-5 shrink-0 items-center gap-1">
        <MergeRequestStateIcon mergeRequest={mergeRequest} />
        {glyph === null ? null : <MergeRequestGlyphMark glyph={glyph} />}
      </span>
      {isLabelShown(segments) ? (
        <>
          <span
            className="min-w-0 truncate"
            data-promptbox-hide-compact={isAlone ? undefined : ""}
          >
            MR !{mergeRequest.iid}
            {isAlone && mergeRequest.state !== "open"
              ? ` · ${MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state].label}`
              : ""}
          </span>
          <MergeRequestStepLabel mergeRequest={mergeRequest} />
        </>
      ) : null}
    </button>
  );
}

export function WatchToggleButton({
  state,
  isPending,
  onToggle,
}: {
  state: WatchState;
  isPending: boolean;
  onToggle: () => void;
}) {
  return (
    <BannerActionSlot>
      <PromptBannerActionButton
        aria-pressed={state.watching}
        aria-label={
          state.watching
            ? "Stop watching this merge request"
            : "Watch this merge request and post its updates to this thread"
        }
        disabled={isPending}
        onClick={onToggle}
        className="inline-flex items-center gap-1"
      >
        <Icon
          name={state.watching ? "Eye" : "EyeOff"}
          className="size-3"
          aria-hidden="true"
        />
        {state.watching ? "Watching" : "Watch"}
      </PromptBannerActionButton>
    </BannerActionSlot>
  );
}

export function MergeRequestSegmentSummary({
  environment,
  segments,
}: ExperimentalThreadContextSegmentProps) {
  const { mergeRequest } = useEnvironmentMergeRequest(environment?.id ?? null);
  const openInDashboard = useOpenInDashboard();
  if (mergeRequest === null) return null;
  return (
    <MergeRequestSegmentButton
      mergeRequest={mergeRequest}
      segments={segments}
      onOpen={() => openInDashboard(mergeRequest.key)}
    />
  );
}

function SegmentWatch({
  mergeRequest,
  threadId,
}: {
  mergeRequest: MergeRequest;
  threadId: string;
}) {
  const watch = useMergeRequestWatch(mergeRequest.key, threadId);
  if (watch.state === null) return null;
  return (
    <WatchToggleButton
      state={watch.state}
      isPending={watch.isPending}
      onToggle={watch.toggle}
    />
  );
}

export function MergeRequestSegmentAction({
  threadId,
  environment,
}: ExperimentalThreadContextSegmentProps) {
  const { mergeRequest } = useEnvironmentMergeRequest(environment?.id ?? null);
  if (mergeRequest === null || !isLive(mergeRequest)) return null;
  return <SegmentWatch mergeRequest={mergeRequest} threadId={threadId} />;
}
