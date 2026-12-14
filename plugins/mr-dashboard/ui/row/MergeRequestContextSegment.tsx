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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type {
  MergeRequest,
  ThreadMergeRequestEntry,
  WatchState,
} from "../../contract";
import {
  MERGE_REQUEST_STATE_DISPLAY,
  MERGE_REQUEST_STEP_TONE_CLASS,
  describeMergeRequestStatus,
  isLive,
  mergeRequestGlyph,
  mergeRequestStep,
} from "./display";
import { MergeRequestGlyphMark } from "./MergeRequestRowMetadata";
import { useMergeRequestWatch, useOpenInDashboard } from "./queries";
import {
  useThreadMergeRequestEntries,
  useThreadMergeRequestSelection,
} from "./thread-selection";

const CHANGED_FILES_SEGMENT_KEY = "pult--git/changed-files";

const CHIPS_SHOWN = 3;

export function useMergeRequestSegmentVisible(
  input: ExperimentalThreadContextSegmentInput,
): boolean {
  const show = experimental_useThreadContextKind() === "banner";
  return (
    useThreadMergeRequestEntries(show ? input.threadId : null).entries.length >
    0
  );
}

export function entryRepositoryName(entry: ThreadMergeRequestEntry): string {
  const path = entry.repositoryPath;
  if (path !== null) {
    const name = path.split(/[\\/]/u).filter((part) => part.length > 0).at(-1);
    if (name !== undefined) return name;
  }
  return entry.mergeRequest.projectPath.split("/").at(-1) ?? entry.mergeRequest.projectPath;
}

function isDimmed(mergeRequest: MergeRequest): boolean {
  return mergeRequest.state === "merged" || mergeRequest.state === "closed";
}

export function MergeRequestChip({
  entry,
  selected,
  onSelect,
}: {
  entry: ThreadMergeRequestEntry;
  selected: boolean;
  onSelect: () => void;
}) {
  const { mergeRequest } = entry;
  const glyph = mergeRequestGlyph(mergeRequest);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      title={`${mergeRequest.projectPath}!${mergeRequest.iid} ${mergeRequest.title}`}
      aria-label={`Merge request !${mergeRequest.iid} in ${entryRepositoryName(entry)}: ${describeMergeRequestStatus(mergeRequest)}`}
      className={cn(
        "flex h-5 shrink-0 items-center gap-1 rounded-full border px-1.5 text-xs tabular-nums transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        selected
          ? "border-border bg-background text-foreground shadow-xs"
          : "border-transparent text-muted-foreground",
        isDimmed(mergeRequest) && !selected && "opacity-60",
      )}
    >
      <span className={MERGE_REQUEST_STATE_DISPLAY[mergeRequest.state].className}>
        !{mergeRequest.iid}
      </span>
      {glyph === null ? null : <MergeRequestGlyphMark glyph={glyph} />}
      <span className="max-w-24 truncate" data-promptbox-hide-compact="">
        {entryRepositoryName(entry)}
      </span>
    </button>
  );
}

function MoreMergeRequests({
  entries,
  onSelect,
}: {
  entries: readonly ThreadMergeRequestEntry[];
  onSelect: (entry: ThreadMergeRequestEntry) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${entries.length} more merge requests`}
          className="flex h-5 shrink-0 items-center rounded-full px-1.5 text-xs tabular-nums text-muted-foreground transition-colors hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          +{entries.length}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        {entries.map((entry) => (
          <DropdownMenuItem
            key={entry.mergeRequest.key}
            onSelect={() => onSelect(entry)}
            className={cn(
              "flex items-baseline gap-2",
              isDimmed(entry.mergeRequest) && "opacity-60",
            )}
          >
            <span
              className={cn(
                "shrink-0 tabular-nums",
                MERGE_REQUEST_STATE_DISPLAY[entry.mergeRequest.state].className,
              )}
            >
              !{entry.mergeRequest.iid}
            </span>
            <span className="min-w-0 truncate">{entry.mergeRequest.title}</span>
            <span className="shrink-0 text-muted-foreground">
              {entryRepositoryName(entry)}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MergeRequestChips({
  entries,
  selected,
  onSelect,
}: {
  entries: readonly ThreadMergeRequestEntry[];
  selected: ThreadMergeRequestEntry | null;
  onSelect: (entry: ThreadMergeRequestEntry) => void;
}) {
  const selectedIndex =
    selected === null
      ? -1
      : entries.findIndex(
          (entry) => entry.mergeRequest.key === selected.mergeRequest.key,
        );
  const shown =
    selectedIndex >= CHIPS_SHOWN && selected !== null
      ? [...entries.slice(0, CHIPS_SHOWN - 1), selected]
      : entries.slice(0, CHIPS_SHOWN);
  const shownKeys = new Set(shown.map((entry) => entry.mergeRequest.key));
  const rest = entries.filter((entry) => !shownKeys.has(entry.mergeRequest.key));
  return (
    <span
      role="group"
      aria-label="Merge requests of this thread"
      className={cn("flex min-w-0 items-center gap-0.5", CONTEXT_CARD_SEGMENT_CLASS)}
    >
      <Icon
        name="GitMerge"
        className="mr-0.5 size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      {shown.map((entry) => (
        <MergeRequestChip
          key={entry.mergeRequest.key}
          entry={entry}
          selected={entry.mergeRequest.key === selected?.mergeRequest.key}
          onSelect={() => onSelect(entry)}
        />
      ))}
      {rest.length === 0 ? null : (
        <MoreMergeRequests entries={rest} onSelect={onSelect} />
      )}
      {selected === null ? null : (
        <span
          className="ml-1 min-w-0 truncate text-xs text-muted-foreground"
          data-promptbox-hide-compact=""
          title={selected.mergeRequest.title}
        >
          {selected.mergeRequest.title}
        </span>
      )}
    </span>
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

export function WatchToggleButton(props: {
  state: WatchState;
  isPending: boolean;
  onToggle: () => void;
}) {
  return (
    <BannerActionSlot>
      <WatchToggleControl {...props} />
    </BannerActionSlot>
  );
}

function WatchToggleControl({
  state,
  isPending,
  onToggle,
}: {
  state: WatchState;
  isPending: boolean;
  onToggle: () => void;
}) {
  return (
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
  );
}

export function MergeRequestSegmentSummary({
  threadId,
  segments,
}: ExperimentalThreadContextSegmentProps) {
  const { entries, selected, select } = useThreadMergeRequestSelection(threadId);
  const openInDashboard = useOpenInDashboard();
  const only = entries.length === 1 ? entries[0] : undefined;
  if (only !== undefined)
    return (
      <MergeRequestSegmentButton
        mergeRequest={only.mergeRequest}
        segments={segments}
        onOpen={() => openInDashboard(only.mergeRequest.key)}
      />
    );
  if (entries.length === 0) return null;
  return (
    <MergeRequestChips entries={entries} selected={selected} onSelect={select} />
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
    <WatchToggleControl
      state={watch.state}
      isPending={watch.isPending}
      onToggle={watch.toggle}
    />
  );
}

export function MergeRequestSegmentAction({
  threadId,
}: ExperimentalThreadContextSegmentProps) {
  const { entries, selected, openDiff } =
    useThreadMergeRequestSelection(threadId);
  const openInDashboard = useOpenInDashboard();
  if (selected === null) return null;
  const several = entries.length > 1;
  return (
    <BannerActionSlot>
        <PromptBannerActionButton
          data-promptbox-hide-compact=""
          aria-label={`Show the changes of !${selected.mergeRequest.iid} in the Diff tab`}
          onClick={() => openDiff(selected)}
          className="inline-flex items-center gap-1"
        >
          <Icon name="FileDiff" className="size-3" aria-hidden="true" />
          Diff
        </PromptBannerActionButton>
        {several ? (
          <PromptBannerActionButton
            data-promptbox-hide-compact=""
            aria-label={`Open !${selected.mergeRequest.iid} in MR dashboard`}
            onClick={() => openInDashboard(selected.mergeRequest.key)}
            className="inline-flex items-center gap-1"
          >
            <Icon name="GitMerge" className="size-3" aria-hidden="true" />
            Open
          </PromptBannerActionButton>
        ) : null}
      {isLive(selected.mergeRequest) ? (
        <SegmentWatch mergeRequest={selected.mergeRequest} threadId={threadId} />
      ) : null}
    </BannerActionSlot>
  );
}
