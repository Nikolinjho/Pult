import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  experimental_Diff as Diff,
  experimental_Icon as Icon,
  usePultNavigate,
} from "@pult/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyStatePanel } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  GUIDE_DIFF_MAX_CHARS,
  type Application,
  type ChangedFile,
  type DiffSide,
  type GuideFile,
  type GuideState,
  type GuideStep,
  type MergeRequest,
  type MergeRequestChanges,
  type ReviewGuide,
  type ViewedProgress,
} from "../../contract";
import {
  errorText,
  useChanges,
  useGuide,
  useMrDashboardMutation,
  useThreadLink,
} from "../queries";
import { relativeTime } from "./format";
import { Chip, useAskAgent, type PanelNavigate } from "./parts";
import { REVIEW_TABS, type ReviewTab } from "./route";
import { Breadcrumb, ViewBar } from "./ViewBar";

const TAB_LABEL: Record<ReviewTab, string> = {
  guide: "Guide",
  changes: "Changes",
};

export function describeProgress(progress: ViewedProgress): string {
  return `${progress.viewed} of ${progress.total} ${progress.total === 1 ? "file" : "files"} viewed`;
}

export function ViewedProgressMeter({
  progress,
  className,
}: {
  progress: ViewedProgress;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <Progress
        value={progress.total === 0 ? 0 : (progress.viewed / progress.total) * 100}
        aria-label={describeProgress(progress)}
        className="h-1 w-12"
      />
      <span className="text-xs text-muted-foreground tabular-nums">
        {describeProgress(progress)}
      </span>
    </span>
  );
}

export function ReviewView({
  mergeRequestKey,
  tab,
  mergeRequest,
  application,
  now,
  onNavigate,
}: {
  mergeRequestKey: string;
  tab: ReviewTab;
  mergeRequest: MergeRequest | null;
  application: Application | null;
  now: number;
  onNavigate: PanelNavigate;
}) {
  const navigate = usePultNavigate();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewBar
        breadcrumb={
          <Breadcrumb
            parent={`${application?.name ?? mergeRequest?.projectPath ?? "Merge request"} › !${mergeRequest?.iid ?? ""}`}
            onParent={() => onNavigate({ view: "list", key: mergeRequestKey })}
            trail={[]}
            current={TAB_LABEL[tab]}
          />
        }
      >
        <Tabs
          value={tab}
          onValueChange={(value) => {
            const next = REVIEW_TABS.find((entry) => entry === value);
            if (next !== undefined)
              onNavigate(
                { view: "review", key: mergeRequestKey, tab: next },
                { replace: true },
              );
          }}
        >
          <TabsList className="h-7 p-0.5">
            {REVIEW_TABS.map((entry) => (
              <TabsTrigger
                key={entry}
                value={entry}
                className="px-2 py-0.5 text-xs"
              >
                {TAB_LABEL[entry]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {mergeRequest !== null ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate.openUrl(`${mergeRequest.webUrl}/diffs`)}
          >
            Open on site ↗
          </Button>
        ) : null}
      </ViewBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "changes" ? (
          <ChangesTab mergeRequestKey={mergeRequestKey} />
        ) : (
          <GuideTab
            mergeRequestKey={mergeRequestKey}
            mergeRequest={mergeRequest}
            now={now}
            onOpenChanges={() =>
              onNavigate(
                { view: "review", key: mergeRequestKey, tab: "changes" },
                { replace: true },
              )
            }
          />
        )}
      </div>
    </div>
  );
}

function ChangesTab({ mergeRequestKey }: { mergeRequestKey: string }) {
  const changes = useChanges(mergeRequestKey);
  const setViewed = useMrDashboardMutation("setViewed");
  const mark = (paths: string[], viewed: boolean) => {
    setViewed
      .mutate({ key: mergeRequestKey, paths, viewed })
      .catch((error: unknown) => toast.error(errorText(error)));
  };
  if (changes.data === undefined)
    return changes.error !== null ? (
      <p className="p-4 text-xs text-destructive-text" role="alert">
        {errorText(changes.error)}
      </p>
    ) : (
      <div className="space-y-2 p-4">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  return (
    <ChangesList
      changes={changes.data}
      pending={setViewed.isPending}
      onMark={mark}
    />
  );
}

export function ChangesList({
  changes,
  pending,
  onMark,
}: {
  changes: MergeRequestChanges;
  pending: boolean;
  onMark: (paths: string[], viewed: boolean) => void;
}) {
  const unviewed = changes.files
    .filter((file) => !file.viewed)
    .map((file) => file.path);
  if (changes.files.length === 0)
    return (
      <div className="p-4">
        <EmptyStatePanel>No changed files.</EmptyStatePanel>
      </div>
    );
  return (
    <div className="px-4 pt-2.5 pb-4">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <ViewedProgressMeter progress={changes.progress} />
        {changes.complete ? null : (
          <span className="text-xs text-muted-foreground">
            Only the first files of this diff are shown.
          </span>
        )}
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          disabled={pending || unviewed.length === 0}
          onClick={() => onMark(unviewed, true)}
        >
          Mark all viewed
        </Button>
      </div>
      <div className="space-y-2">
        {changes.files.map((file) => (
          <ChangedFileCard
            key={`${file.path}:${file.fingerprint}`}
            file={file}
            pending={pending}
            onMark={(viewed) => onMark([file.path], viewed)}
          />
        ))}
      </div>
    </div>
  );
}

const STATUS_ICON = {
  added: "DiffAdded",
  deleted: "DiffRemoved",
  renamed: "DiffRenamed",
  modified: "DiffModified",
} as const;

function ChangedFileCard({
  file,
  pending,
  onMark,
}: {
  file: ChangedFile;
  pending: boolean;
  onMark: (viewed: boolean) => void;
}) {
  const [open, setOpen] = useState(!file.viewed);
  const checkboxId = `viewed-${file.fingerprint}-${file.path}`;
  return (
    <section
      aria-label={file.path}
      className="overflow-hidden rounded-lg border border-border"
    >
      <div className="flex items-center gap-1.5 border-b border-border bg-muted/40 px-2 py-1.5 text-xs">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? `Collapse ${file.path}` : `Expand ${file.path}`}
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <Icon
            name="ChevronRight"
            className={cn(
              "size-3 shrink-0 text-subtle-foreground transition-transform",
              open && "rotate-90",
            )}
          />
          <Icon
            name={STATUS_ICON[file.status]}
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="min-w-0 truncate font-mono text-foreground">
            {file.path}
          </span>
          {file.status === "renamed" ? (
            <span className="min-w-0 shrink truncate font-mono text-subtle-foreground">
              ← {file.oldPath}
            </span>
          ) : null}
          <span className="shrink-0 tabular-nums text-success-foreground">
            +{file.additions}
          </span>
          <span className="shrink-0 tabular-nums text-destructive-text">
            −{file.deletions}
          </span>
        </button>
        {file.changedSinceViewed ? (
          <Chip tone="warning">Changed since viewed</Chip>
        ) : null}
        <label
          htmlFor={checkboxId}
          className="flex shrink-0 cursor-pointer items-center gap-1.5 pl-1 text-muted-foreground"
        >
          <Checkbox
            id={checkboxId}
            checked={file.viewed}
            disabled={pending}
            onCheckedChange={(checked) => {
              const viewed = checked === true;
              setOpen(!viewed);
              onMark(viewed);
            }}
          />
          Viewed
        </label>
      </div>
      {!open ? null : file.tooLarge ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          This diff is too large to show here. Open it on the site.
        </p>
      ) : file.patch.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          No text changes (binary file or mode change).
        </p>
      ) : (
        <Diff patch={file.patch} path={file.path} />
      )}
    </section>
  );
}

function GuideTab({
  mergeRequestKey,
  mergeRequest,
  now,
  onOpenChanges,
}: {
  mergeRequestKey: string;
  mergeRequest: MergeRequest | null;
  now: number;
  onOpenChanges: () => void;
}) {
  const guide = useGuide(mergeRequestKey);
  const generate = useMrDashboardMutation("generateGuide");
  const start = (regenerate: boolean) => {
    generate
      .mutate({ key: mergeRequestKey, regenerate })
      .catch((error: unknown) => toast.error(errorText(error)));
  };
  if (guide.data === undefined)
    return guide.error !== null ? (
      <p className="p-4 text-xs text-destructive-text" role="alert">
        {errorText(guide.error)}
      </p>
    ) : (
      <div className="space-y-2 p-4">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  return (
    <GuideContent
      state={guide.data}
      mergeRequest={mergeRequest}
      now={now}
      starting={generate.isPending}
      onGenerate={start}
      onOpenChanges={onOpenChanges}
    />
  );
}

export function GuideContent({
  state,
  mergeRequest,
  now,
  starting,
  onGenerate,
  onOpenChanges,
}: {
  state: GuideState;
  mergeRequest: MergeRequest | null;
  now: number;
  starting: boolean;
  onGenerate: (regenerate: boolean) => void;
  onOpenChanges: () => void;
}) {
  const guide =
    state.state === "ready"
      ? state.guide
      : state.state === "none"
        ? null
        : state.previous;
  const notice = (() => {
    switch (state.state) {
      case "none":
        return null;
      case "generating":
        return (
          <p className="text-xs text-muted-foreground" role="status">
            Generating the guide with the default agent… This takes a minute
            or two.
          </p>
        );
      case "failed":
        return (
          <p className="text-xs text-destructive-text" role="alert">
            The guide failed: {state.message}{" "}
            <button
              type="button"
              className="text-foreground underline underline-offset-2"
              onClick={() => onGenerate(true)}
            >
              Try again
            </button>
          </p>
        );
      case "too_large":
        return (
          <p className="text-xs text-muted-foreground" role="alert">
            This diff is too large for a guide:{" "}
            {state.chars.toLocaleString("en-US")} characters, the limit is{" "}
            {GUIDE_DIFF_MAX_CHARS.toLocaleString("en-US")}.{" "}
            <button
              type="button"
              className="text-foreground underline underline-offset-2"
              onClick={onOpenChanges}
            >
              Read it in Changes
            </button>
          </p>
        );
      case "ready":
        return state.stale ? (
          <p className="text-xs text-warning-text" role="status">
            New commits since this guide.{" "}
            <button
              type="button"
              className="text-foreground underline underline-offset-2"
              disabled={starting}
              onClick={() => onGenerate(true)}
            >
              Regenerate
            </button>
          </p>
        ) : null;
    }
  })();
  if (guide === null)
    return (
      <div className="space-y-3 p-4">
        {notice}
        {state.state === "none" ? (
          <EmptyStatePanel>
            <div className="space-y-2">
              <p>
                A guide orders this merge request&apos;s diff into reading
                steps: what to read first and why. The default agent writes it
                in a hidden helper thread.
              </p>
              <Button
                size="sm"
                disabled={starting}
                onClick={() => onGenerate(false)}
              >
                Generate guide
              </Button>
            </div>
          </EmptyStatePanel>
        ) : state.state === "generating" ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : null}
      </div>
    );
  return (
    <GuideSteps
      key={`${guide.headSha}:${guide.generatedAt}`}
      guide={guide}
      mergeRequest={mergeRequest}
      now={now}
      notice={notice}
      regenerating={starting || state.state === "generating"}
      onRegenerate={() => onGenerate(true)}
    />
  );
}

function GuideSteps({
  guide,
  mergeRequest,
  now,
  notice,
  regenerating,
  onRegenerate,
}: {
  guide: ReviewGuide;
  mergeRequest: MergeRequest | null;
  now: number;
  notice: ReactNode;
  regenerating: boolean;
  onRegenerate: () => void;
}) {
  const [index, setIndex] = useState(0);
  const step = guide.steps[Math.min(index, guide.steps.length - 1)]!;
  return (
    <div className="@container">
      <div className="flex flex-col @3xl:flex-row">
        <nav
          aria-label="Guide steps"
          className="border-b border-border px-3 pt-2.5 pb-3 @3xl:w-72 @3xl:shrink-0 @3xl:border-r @3xl:border-b-0"
        >
          <p className="mb-2 px-1 text-xs text-muted-foreground">
            {guide.generatedBy === null
              ? "Generated"
              : `Generated by ${guide.generatedBy}`}{" "}
            for commit{" "}
            <code className="font-mono">{guide.headSha.slice(0, 8)}</code>
            {" · "}
            {relativeTime(guide.generatedAt, now)} ago{" · "}
            <button
              type="button"
              className="underline underline-offset-2 hover:text-foreground disabled:opacity-50"
              disabled={regenerating}
              onClick={onRegenerate}
            >
              {regenerating ? "Regenerating…" : "Regenerate"}
            </button>
          </p>
          <ol className="space-y-0.5">
            {guide.steps.map((entry, position) => (
              <li key={`${position}:${entry.title}`}>
                <button
                  type="button"
                  aria-current={position === index ? "step" : undefined}
                  onClick={() => setIndex(position)}
                  className={cn(
                    "flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left text-sm",
                    position === index
                      ? "bg-state-active"
                      : "hover:bg-state-hover",
                  )}
                >
                  <span className="mt-0.5 w-4 shrink-0 text-right text-xs text-subtle-foreground tabular-nums">
                    {position + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium text-foreground">
                      {entry.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {stepSummary(entry)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="min-w-0 flex-1 px-4 pt-2.5 pb-4">
          {notice === null ? null : <div className="mb-2">{notice}</div>}
          <h3 className="text-sm font-medium text-foreground">
            {Math.min(index, guide.steps.length - 1) + 1}. {step.title}
          </h3>
          {step.why.length > 0 ? (
            <p className="mt-0.5 mb-3 text-xs text-muted-foreground">
              {step.why}
            </p>
          ) : (
            <div className="mb-3" />
          )}
          <div className="space-y-2">
            {step.files.map((file) => (
              <GuideFileDiff
                key={`${index}:${file.path}`}
                file={file}
                mergeRequest={mergeRequest}
              />
            ))}
          </div>
          <div className="mt-3 flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={index === 0}
              onClick={() => setIndex((value) => Math.max(0, value - 1))}
            >
              ‹ Previous
            </Button>
            <Button
              size="sm"
              disabled={index >= guide.steps.length - 1}
              onClick={() =>
                setIndex((value) => Math.min(guide.steps.length - 1, value + 1))
              }
            >
              Next step ›
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function stepSummary(step: GuideStep): string {
  const names = step.files.map((file) => file.path.split("/").pop() ?? file.path);
  return `${step.files.length} ${step.files.length === 1 ? "file" : "files"} · ${names.join(", ")}`;
}

export function guideFilePatch(file: GuideFile): string {
  return file.hunks.map((hunk) => hunk.patch).join("");
}

interface LineDraft {
  side: DiffSide;
  line: number;
  excerpt: string;
}

function GuideFileDiff({
  file,
  mergeRequest,
}: {
  file: GuideFile;
  mergeRequest: MergeRequest | null;
}) {
  const [draft, setDraft] = useState<LineDraft | null>(null);
  const patch = useMemo(() => guideFilePatch(file), [file]);
  return (
    <section
      aria-label={file.path}
      className="overflow-hidden rounded-lg border border-border"
    >
      <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
        <span className="min-w-0 truncate font-mono text-foreground">
          {file.path}
        </span>
        <span className="ml-auto shrink-0">Click a line number to comment</span>
      </div>
      <Diff
        patch={patch}
        path={file.path}
        experimental_lineComments={{
          anchors:
            draft === null
              ? []
              : [{ id: "draft", side: draft.side, line: draft.line }],
          render: () =>
            draft === null || mergeRequest === null ? null : (
              <LineCommentBox
                mergeRequest={mergeRequest}
                file={file}
                draft={draft}
                onDone={() => setDraft(null)}
              />
            ),
          onRequest: (request) => {
            setDraft({
              side: request.side,
              line: request.endLine,
              excerpt: request.lines
                .map((line) => `${line.prefix}${line.text}`)
                .join("\n"),
            });
          },
        }}
      />
    </section>
  );
}

function LineCommentBox({
  mergeRequest,
  file,
  draft,
  onDone,
}: {
  mergeRequest: MergeRequest;
  file: GuideFile;
  draft: LineDraft;
  onDone: () => void;
}) {
  const [body, setBody] = useState("");
  const comment = useMrDashboardMutation("commentOnLine");
  const agent = useAskAgent();
  const { link } = useThreadLink(mergeRequest.key);
  const empty = body.trim().length === 0;
  return (
    <form
      className="m-2 flex flex-col gap-2 rounded-lg border border-border bg-card p-3 font-sans"
      onSubmit={(event) => {
        event.preventDefault();
        if (empty) return;
        comment
          .mutate({
            key: mergeRequest.key,
            path: file.path,
            oldPath: file.oldPath,
            side: draft.side,
            line: draft.line,
            body,
          })
          .then(() => {
            toast.success("Comment posted to GitLab");
            onDone();
          })
          .catch((error: unknown) => toast.error(errorText(error)));
      }}
    >
      <p className="text-xs text-muted-foreground">
        New comment on line {draft.line}
        {draft.side === "old" ? " (removed)" : ""}
      </p>
      <Textarea
        autoFocus
        value={body}
        rows={2}
        aria-label="Comment"
        placeholder="Comment or question…"
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={empty || agent.isPending}
          onClick={() => {
            void agent
              .ask({
                key: mergeRequest.key,
                threadId: link?.thread?.threadId ?? null,
                request: {
                  kind: "line",
                  path: file.path,
                  side: draft.side,
                  line: draft.line,
                  excerpt: draft.excerpt,
                  question: body,
                },
                openThread: false,
              })
              .then(onDone);
          }}
        >
          Ask agent
        </Button>
        <Button type="submit" size="sm" disabled={empty || comment.isPending}>
          Comment
        </Button>
      </div>
    </form>
  );
}
