import { useCallback, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  experimental_useUiPreference as useUiPreference,
  usePultNavigate,
} from "@pult/plugin-sdk/app";
import { DiffFileCard } from "@pult/shared-ui/git-diff/file-card";
import { filterDiffFilesByPath } from "@pult/shared-ui/git-diff/file-filters";
import {
  buildFilePatch,
  countPatchLines,
} from "@pult/shared-ui/git-diff/file-patch";
import { DiffFilesView } from "@pult/shared-ui/git-diff/files-view";
import type {
  DiffFilesViewEntry,
  DiffPatchState,
  DiffPatchStates,
} from "@pult/shared-ui/git-diff/files-view-types";
import type { DiffPresentation } from "@pult/shared-ui/git-diff/renderers";
import type { ExperimentalDiffLineComments } from "@pult/plugin-sdk";
import { Button } from "@/components/ui/button";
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
      <div
        className={cn(
          "min-h-0 flex-1",
          tab === "changes" ? "flex flex-col overflow-hidden" : "overflow-y-auto",
        )}
      >
        {tab === "changes" ? (
          <ChangesTab
            mergeRequestKey={mergeRequestKey}
            onOpenFile={
              mergeRequest === null
                ? undefined
                : (path, ref) =>
                    navigate.openUrl(
                      projectFileUrl(mergeRequest.webUrl, ref, path),
                    )
            }
          />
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

function ChangesTab({
  mergeRequestKey,
  onOpenFile,
}: {
  mergeRequestKey: string;
  onOpenFile?: (path: string, ref: string) => void;
}) {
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
  const headSha = changes.data.headSha;
  return (
    <ChangesList
      mergeRequestKey={mergeRequestKey}
      changes={changes.data}
      pending={setViewed.isPending}
      onMark={mark}
      onOpenFile={
        onOpenFile === undefined || headSha === null
          ? undefined
          : (path) => onOpenFile(path, headSha)
      }
    />
  );
}

function useDiffPresentation(): DiffPresentation {
  const wrap = useUiPreference("appearance.wrapCode") === true;
  return useMemo(
    () => ({
      view: "unified",
      overflow: wrap ? "wrap" : "scroll",
      showLineNumbers: true,
    }),
    [wrap],
  );
}

interface ChangedFileEntry extends DiffFilesViewEntry {
  file: ChangedFile;
}

function changedFileEntry(file: ChangedFile): ChangedFileEntry {
  return {
    path: file.path,
    previousPath: file.oldPath === file.path ? null : file.oldPath,
    changeKind: file.status,
    additions: file.additions,
    deletions: file.deletions,
    binary: false,
    loadMode: file.tooLarge ? "too_large" : "auto",
    revision: file.fingerprint,
    file,
  };
}

function loadedPatch(patch: string): DiffPatchState {
  return { status: "loaded", patch, truncated: false };
}

const IGNORE_PATCH_REQUEST = () => {};

export function projectFileUrl(
  mergeRequestWebUrl: string,
  ref: string,
  path: string,
): string {
  const project = mergeRequestWebUrl.split("/-/merge_requests/")[0];
  return `${project}/-/blob/${encodeURIComponent(ref)}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

export function ChangesList({
  mergeRequestKey,
  changes,
  pending,
  onMark,
  onOpenFile,
}: {
  mergeRequestKey: string;
  changes: MergeRequestChanges;
  pending: boolean;
  onMark: (paths: string[], viewed: boolean) => void;
  onOpenFile?: (path: string) => void;
}) {
  const presentation = useDiffPresentation();
  const [fileFilter, setFileFilter] = useState("");
  const [optimistic, setOptimistic] = useState<{
    source: MergeRequestChanges;
    viewed: ReadonlyMap<string, boolean>;
  }>({ source: changes, viewed: new Map() });
  const overrides =
    optimistic.source === changes ? optimistic.viewed : EMPTY_OVERRIDES;
  const files = useMemo(
    () =>
      changes.files.map((file) => {
        const viewed = overrides.get(file.path) ?? file.viewed;
        return changedFileEntry({
          ...file,
          viewed,
          changedSinceViewed: viewed ? false : file.changedSinceViewed,
        });
      }),
    [changes.files, overrides],
  );
  const visibleFiles = useMemo(
    () => filterDiffFilesByPath(files, fileFilter),
    [files, fileFilter],
  );
  const viewedRevisionByPath = useMemo(
    () =>
      new Map(
        files
          .filter((entry) => entry.file.viewed)
          .map((entry) => [entry.path, entry.revision]),
      ),
    [files],
  );
  const patches = useMemo<DiffPatchStates>(() => {
    const byPath = new Map(
      files.map((entry) => [
        entry.path,
        loadedPatch(
          entry.file.patch.length === 0 && entry.previousPath === null
            ? ""
            : buildFilePatch({
                path: entry.path,
                previousPath: entry.previousPath,
                changeKind: entry.changeKind,
                hunks: entry.file.patch,
              }),
        ),
      ]),
    );
    return {
      getPatchState: (path) => byPath.get(path) ?? loadedPatch(""),
      loadPath: IGNORE_PATCH_REQUEST,
      retry: IGNORE_PATCH_REQUEST,
    };
  }, [files]);
  const mark = useCallback(
    (paths: string[], viewed: boolean) => {
      setOptimistic((current) => {
        const next = new Map(
          current.source === changes ? current.viewed : EMPTY_OVERRIDES,
        );
        for (const path of paths) next.set(path, viewed);
        return { source: changes, viewed: next };
      });
      onMark(paths, viewed);
    },
    [changes, onMark],
  );
  const markOne = useCallback(
    (entry: ChangedFileEntry, viewed: boolean) => mark([entry.path], viewed),
    [mark],
  );
  const unviewed = files
    .filter((entry) => !entry.file.viewed)
    .map((entry) => entry.path);
  const progress = {
    viewed: files.length - unviewed.length,
    total: files.length,
  };
  if (changes.files.length === 0)
    return (
      <div className="p-4">
        <EmptyStatePanel>No changed files.</EmptyStatePanel>
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <ViewedProgressMeter progress={progress} />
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
          onClick={() => mark(unviewed, true)}
        >
          Mark all viewed
        </Button>
      </div>
      <DiffFilesView
        files={files}
        visibleFiles={visibleFiles}
        diffIdentity={`${mergeRequestKey}:${changes.headSha ?? "none"}`}
        fileFilter={fileFilter}
        onFileFilterChange={setFileFilter}
        viewedRevisionByPath={viewedRevisionByPath}
        isViewedLoaded={!pending}
        onViewedChange={markOne}
        patches={patches}
        presentation={presentation}
        ignoreWhitespace={false}
        isPlaceholder={false}
        onOpenFilePreview={onOpenFile}
        renderFileHeaderExtras={(entry) =>
          entry.file.changedSinceViewed ? (
            <Chip tone="warning">Changed since viewed</Chip>
          ) : null
        }
      />
    </div>
  );
}

const EMPTY_OVERRIDES: ReadonlyMap<string, boolean> = new Map();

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

export function guideFileEntry(file: GuideFile): DiffFilesViewEntry {
  const hunks = guideFilePatch(file);
  const first = file.hunks[0]?.header ?? "";
  return {
    path: file.path,
    previousPath: file.oldPath === file.path ? null : file.oldPath,
    changeKind:
      file.oldPath !== file.path
        ? "renamed"
        : /^@@ -0,0 /.test(first)
          ? "added"
          : / \+0,0 @@/.test(first)
            ? "deleted"
            : "modified",
    ...countPatchLines(hunks),
    binary: false,
    loadMode: "auto",
    revision: hunks,
  };
}

function GuideFileDiff({
  file,
  mergeRequest,
}: {
  file: GuideFile;
  mergeRequest: MergeRequest | null;
}) {
  const presentation = useDiffPresentation();
  const [draft, setDraft] = useState<LineDraft | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const entry = useMemo(() => guideFileEntry(file), [file]);
  const patchState = useMemo(
    () =>
      loadedPatch(
        buildFilePatch({
          path: entry.path,
          previousPath: entry.previousPath,
          changeKind: entry.changeKind,
          hunks: guideFilePatch(file),
        }),
      ),
    [entry, file],
  );
  const lineComments = useMemo<ExperimentalDiffLineComments>(
    () => ({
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
    }),
    [draft, file, mergeRequest],
  );
  const toggle = useCallback(() => setCollapsed((value) => !value), []);
  return (
    <DiffFileCard
      entry={entry}
      presentation={presentation}
      ignoreWhitespace={false}
      isViewed={false}
      headerExtras={GUIDE_COMMENT_HINT}
      lineComments={lineComments}
      isCollapsed={collapsed}
      onToggleCollapsed={toggle}
      patchState={patchState}
      onLoadPatch={IGNORE_PATCH_REQUEST}
      onRetry={IGNORE_PATCH_REQUEST}
    />
  );
}

const GUIDE_COMMENT_HINT = (
  <span className="hidden shrink-0 text-xs text-muted-foreground @md:inline">
    Click a line number to comment
  </span>
);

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
