import { useDiffLanguage } from "../diff-language";
import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { useIntersectionObserver } from "usehooks-ts";
import type { ExperimentalDiffLineComments } from "@pult/plugin-sdk";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { DiffLoadingSkeleton } from "../../ui/diff-loading-skeleton";
import { FilePathLink } from "../../ui/file-path-link";
import {
  getGitDiffCardImageSizeStat,
  GitDiffCardBody,
  GitDiffCardImagePreviewBody,
  useGitDiffCardBody,
  type DiffFileContentsResult,
  type DiffImageSizeStat,
  type GitDiffCardImagePreview,
  type GitDiffCardSvgDisplayMode,
  type RequestDiffFileContents,
} from "../GitDiffCardBody";
import {
  GitDiffCardHeader,
  GitDiffCardImageSizeStat,
  GitDiffCardRawToggle,
  gitDiffCardHeaderWrapperClass,
  type GitDiffCardHeaderModel,
} from "../GitDiffCardHeader";
import {
  isPreviewableImagePath,
  isSvgGitDiffFile,
  parseGitDiffFiles,
  type ParsedGitDiffFile,
} from "../git-diff-parsing";
import type { DiffPresentation } from "../renderers";
import { estimateCardBodyHeight } from "./diff-files-store";
import { useDiffFileLineComments } from "./diff-line-comments";
import type { DiffFilesViewEntry as DiffFileEntry, DiffPatchState } from "./types";

function formatDiffEntryLabel(entry: DiffFileEntry): string {
  if (
    (entry.changeKind === "renamed" || entry.changeKind === "copied") &&
    entry.previousPath &&
    entry.previousPath !== entry.path
  ) {
    return `${entry.previousPath} -> ${entry.path}`;
  }
  return entry.path;
}

function buildDiffEntryHeaderModel(
  entry: DiffFileEntry,
): GitDiffCardHeaderModel {
  return {
    label: formatDiffEntryLabel(entry),
    path: entry.path,
    openablePath: entry.path,
    changeKind: entry.changeKind,
    insertions: entry.additions,
    deletions: entry.deletions,
  };
}

interface BinaryImagePreviewSource {
  path: string;
  side: "old" | "new";
}

interface BinaryImagePreviewPlan {
  identity: string;
  old: BinaryImagePreviewSource | null;
  new: BinaryImagePreviewSource | null;
}

interface ReadyBinaryImagePreview extends GitDiffCardImagePreview {
  oldSizeBytes: number | null;
  newSizeBytes: number | null;
}

type BinaryImageContentsResult = Extract<
  DiffFileContentsResult,
  { kind: "image" }
>;

type BinaryImagePreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; preview: ReadyBinaryImagePreview }
  | { status: "unavailable" }
  | { status: "error" };

const EMPTY_BINARY_IMAGE_PREVIEW_STATE: BinaryImagePreviewState = {
  status: "idle",
};

function isPreviewableBinaryImageEntry(entry: DiffFileEntry): boolean {
  return (
    entry.binary &&
    (isPreviewableImagePath(entry.path) ||
      isPreviewableImagePath(entry.previousPath ?? undefined))
  );
}

function buildBinaryImagePreviewPlan(
  entry: DiffFileEntry,
): BinaryImagePreviewPlan | null {
  if (!isPreviewableBinaryImageEntry(entry)) {
    return null;
  }
  const previousPath = entry.previousPath ?? entry.path;
  const oldSource: BinaryImagePreviewSource | null =
    entry.changeKind === "added" ? null : { path: previousPath, side: "old" };
  const newSource: BinaryImagePreviewSource | null =
    entry.changeKind === "deleted" ? null : { path: entry.path, side: "new" };
  return {
    identity: `${entry.changeKind}:${oldSource?.path ?? ""}:${
      newSource?.path ?? ""
    }`,
    old: oldSource,
    new: newSource,
  };
}

export interface DiffFileCardProps {
  entry: DiffFileEntry;
  presentation: DiffPresentation;
  ignoreWhitespace: boolean;
  isViewed: boolean;
  isViewedDisabled?: boolean;
  onViewedChange?: (viewed: boolean) => void;
  headerExtras?: ReactNode;
  lineComments?: ExperimentalDiffLineComments;
  filePathRoot?: string | null;
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  patchState: DiffPatchState;
  onLoadPatch: () => void;
  onRetry: () => void;
  onOpenFileInEditor?: (path: string) => void;
  onOpenFilePreview?: (path: string) => void;
  onRequestFileContents?: RequestDiffFileContents;
}

function arePatchStatesEqual(a: DiffPatchState, b: DiffPatchState): boolean {
  return (
    a.status === b.status &&
    a.patch === b.patch &&
    a.truncated === b.truncated &&
    a.error === b.error
  );
}

function areDiffFileCardPropsEqual(
  previous: DiffFileCardProps,
  next: DiffFileCardProps,
): boolean {
  return (
    previous.entry === next.entry &&
    previous.presentation === next.presentation &&
    previous.ignoreWhitespace === next.ignoreWhitespace &&
    previous.isViewed === next.isViewed &&
    previous.isViewedDisabled === next.isViewedDisabled &&
    previous.onViewedChange === next.onViewedChange &&
    previous.headerExtras === next.headerExtras &&
    previous.lineComments === next.lineComments &&
    previous.filePathRoot === next.filePathRoot &&
    previous.isCollapsed === next.isCollapsed &&
    previous.onToggleCollapsed === next.onToggleCollapsed &&
    previous.onLoadPatch === next.onLoadPatch &&
    previous.onRetry === next.onRetry &&
    previous.onOpenFileInEditor === next.onOpenFileInEditor &&
    previous.onOpenFilePreview === next.onOpenFilePreview &&
    previous.onRequestFileContents === next.onRequestFileContents &&
    arePatchStatesEqual(previous.patchState, next.patchState)
  );
}

async function resolveBinaryImagePreviewSource(
  source: BinaryImagePreviewSource | null,
  fetcher: RequestDiffFileContents,
): Promise<BinaryImageContentsResult | null> {
  if (source === null) {
    return null;
  }
  const result = await fetcher(source.path, source.side);
  return result?.kind === "image" ? result : null;
}

type SettledBinaryImagePreviewState = Exclude<
  BinaryImagePreviewState,
  { status: "idle" } | { status: "loading" }
>;

const LOADING_BINARY_IMAGE_PREVIEW_STATE: BinaryImagePreviewState = {
  status: "loading",
};

function useBinaryImagePreview({
  enabled,
  onRequestFileContents,
  plan,
}: {
  enabled: boolean;
  onRequestFileContents?: RequestDiffFileContents;
  plan: BinaryImagePreviewPlan | null;
}): BinaryImagePreviewState {
  const [result, setResult] = useState<{
    identity: string;
    fetcher: RequestDiffFileContents;
    state: SettledBinaryImagePreviewState;
  } | null>(null);
  const settled =
    result !== null &&
    plan !== null &&
    result.identity === plan.identity &&
    result.fetcher === onRequestFileContents
      ? result.state
      : null;
  const shouldLoad =
    enabled &&
    plan !== null &&
    onRequestFileContents !== undefined &&
    settled === null;

  useEffect(() => {
    if (!shouldLoad || plan === null || onRequestFileContents === undefined) {
      return;
    }
    const run = { cancelled: false };
    const settle = (state: SettledBinaryImagePreviewState) => {
      if (run.cancelled) return;
      setResult({
        identity: plan.identity,
        fetcher: onRequestFileContents,
        state,
      });
    };
    void Promise.all([
      resolveBinaryImagePreviewSource(plan.old, onRequestFileContents),
      resolveBinaryImagePreviewSource(plan.new, onRequestFileContents),
    ])
      .then(([oldResult, newResult]) => {
        if (oldResult === null && newResult === null) {
          settle({ status: "unavailable" });
          return;
        }
        settle({
          status: "ready",
          preview: {
            oldImageUrl: oldResult?.dataUrl ?? null,
            newImageUrl: newResult?.dataUrl ?? null,
            oldSizeBytes: oldResult?.sizeBytes ?? null,
            newSizeBytes: newResult?.sizeBytes ?? null,
          },
        });
      })
      .catch(() => {
        settle({ status: "error" });
      });
    return () => {
      run.cancelled = true;
    };
  }, [onRequestFileContents, plan, shouldLoad]);

  if (settled !== null) return settled;
  return shouldLoad
    ? LOADING_BINARY_IMAGE_PREVIEW_STATE
    : EMPTY_BINARY_IMAGE_PREVIEW_STATE;
}

export const DiffFileCard = memo(function DiffFileCard({
  entry,
  presentation,
  ignoreWhitespace,
  isViewed,
  isViewedDisabled = false,
  onViewedChange,
  headerExtras,
  lineComments,
  filePathRoot,
  isCollapsed,
  onToggleCollapsed,
  patchState,
  onLoadPatch,
  onRetry,
  onOpenFileInEditor,
  onOpenFilePreview,
  onRequestFileContents,
}: DiffFileCardProps) {
  const ru = useDiffLanguage() === "ru";
  const headerModel = useMemo(() => buildDiffEntryHeaderModel(entry), [entry]);
  const parsedFile = useMemo<ParsedGitDiffFile | null>(() => {
    if (patchState.status !== "loaded" || patchState.patch === undefined) {
      return null;
    }
    return parseGitDiffFiles(patchState.patch)[0] ?? null;
  }, [patchState.patch, patchState.status]);
  const [svgDisplay, setSvgDisplay] = useState<{
    path: string;
    previousPath: string | null;
    patch: string | undefined;
    mode: GitDiffCardSvgDisplayMode;
  } | null>(null);
  const svgDisplayMode: GitDiffCardSvgDisplayMode =
    svgDisplay !== null &&
    svgDisplay.path === entry.path &&
    svgDisplay.previousPath === entry.previousPath &&
    svgDisplay.patch === patchState.patch
      ? svgDisplay.mode
      : "preview";
  const toggleSvgDisplayMode = () => {
    setSvgDisplay({
      path: entry.path,
      previousPath: entry.previousPath,
      patch: patchState.patch,
      mode: svgDisplayMode === "preview" ? "raw" : "preview",
    });
  };
  const changedLines = entry.additions + entry.deletions;
  const isBodyHidden = isCollapsed;
  const binaryImagePreviewPlan = useMemo(
    () => buildBinaryImagePreviewPlan(entry),
    [entry],
  );
  const shouldDirectlyPreviewBinaryImage =
    binaryImagePreviewPlan !== null && onRequestFileContents !== undefined;
  const binaryImagePreviewState = useBinaryImagePreview({
    enabled: !isBodyHidden && shouldDirectlyPreviewBinaryImage,
    onRequestFileContents,
    plan: binaryImagePreviewPlan,
  });
  const binaryImageSizeStat = useMemo<DiffImageSizeStat | null>(() => {
    if (binaryImagePreviewState.status !== "ready") {
      return null;
    }
    return getGitDiffCardImageSizeStat(
      binaryImagePreviewState.preview,
      entry.changeKind,
    );
  }, [binaryImagePreviewState, entry.changeKind]);
  const supportsSvgRawToggle =
    !isBodyHidden &&
    parsedFile !== null &&
    parsedFile.type !== "rename-pure" &&
    onRequestFileContents !== undefined &&
    isSvgGitDiffFile(parsedFile);

  const { ref: stickySentinelRef, isIntersecting } = useIntersectionObserver({
    initialIsIntersecting: true,
    threshold: 1,
  });
  const isHeaderStuck = !isIntersecting;

  return (
    <section
      aria-label={headerModel.label}
      className="overflow-clip rounded-lg border border-border bg-background"
    >
        <div ref={stickySentinelRef} className="h-0" />
        <div
          className={cn(
            gitDiffCardHeaderWrapperClass({
              stickyHeader: true,
              isBodyHidden,
              isStuck: isHeaderStuck,
              showStuckHeaderEdge: false,
            }),
            "-mt-px border-t border-border",
            isViewed && "bg-muted/50",
          )}
        >
          <GitDiffCardHeader
            model={headerModel}
            previousPath={entry.previousPath}
            filePathRoot={filePathRoot}
            onOpenFileInEditor={onOpenFileInEditor}
            onOpenFilePreview={onOpenFilePreview}
            isCollapsed={isCollapsed}
            onToggleCollapsed={onToggleCollapsed}
            hasChanges
            statSlot={
              shouldDirectlyPreviewBinaryImage ? (
                binaryImageSizeStat !== null ? (
                  <GitDiffCardImageSizeStat stat={binaryImageSizeStat} />
                ) : (
                  <span />
                )
              ) : undefined
            }
            actionSlot={
              <>
                {supportsSvgRawToggle ? (
                  <GitDiffCardRawToggle
                    fileLabel={headerModel.label}
                    isRaw={svgDisplayMode === "raw"}
                    onToggle={toggleSvgDisplayMode}
                  />
                ) : null}
                {headerExtras}
                {onViewedChange === undefined ? null : (
                <label className="ml-1 flex shrink-0 cursor-pointer items-center gap-1.5 border-l border-border pl-3 max-md:pointer-coarse:ml-auto max-md:pointer-coarse:min-h-9 max-md:pointer-coarse:border-l-0 max-md:pointer-coarse:pr-1 whitespace-nowrap text-xs leading-none text-muted-foreground has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
                  <Checkbox
                    checked={isViewed}
                    className="max-md:pointer-coarse:size-5 data-[state=checked]:border-muted-foreground data-[state=checked]:bg-muted data-[state=checked]:text-foreground"
                    disabled={isViewedDisabled}
                    onCheckedChange={(checked) =>
                      onViewedChange(checked === true)
                    }
                    aria-label={ru ? `Просмотрено ${headerModel.label}` : `Viewed ${headerModel.label}`}
                  />
                  <span>{ru ? "Просмотрено" : "Viewed"}</span>
                </label>
                )}
              </>
            }
          />
        </div>
        {isBodyHidden ? null : (
          <DiffFileCardBody
            entry={entry}
            changedLines={changedLines}
            presentation={presentation}
            ignoreWhitespace={ignoreWhitespace}
            parsedFile={parsedFile}
            patchState={patchState}
            svgDisplayMode={svgDisplayMode}
            onLoadPatch={onLoadPatch}
            onRetry={onRetry}
            onOpenFilePreview={onOpenFilePreview}
            onRequestFileContents={onRequestFileContents}
            lineComments={lineComments}
            binaryImagePreviewState={
              shouldDirectlyPreviewBinaryImage
                ? binaryImagePreviewState
                : undefined
            }
          />
        )}
    </section>
  );
}, areDiffFileCardPropsEqual);

interface DiffFileCardBodyProps {
  entry: DiffFileEntry;
  changedLines: number;
  presentation: DiffPresentation;
  ignoreWhitespace: boolean;
  parsedFile: ParsedGitDiffFile | null;
  patchState: DiffPatchState;
  svgDisplayMode: GitDiffCardSvgDisplayMode;
  onLoadPatch: () => void;
  onRetry: () => void;
  onOpenFilePreview?: (path: string) => void;
  onRequestFileContents?: RequestDiffFileContents;
  lineComments?: ExperimentalDiffLineComments;
  binaryImagePreviewState?: BinaryImagePreviewState;
}

const DIFF_FILE_CARD_NOTICE_CLASS =
  "flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-3 text-xs text-muted-foreground";

function DiffFileCardLoadDiffNotice({
  changedLines,
  entry,
  onLoadPatch,
}: {
  changedLines: number;
  entry: DiffFileEntry;
  onLoadPatch: () => void;
}) {
  const ru = useDiffLanguage() === "ru";
  return (
    <div className={DIFF_FILE_CARD_NOTICE_CLASS}>
      <span>
        {entry.binary
          ? ru ? "Двоичный файл." : "Binary file."
          : ru ? `Изменено строк — ${changedLines.toLocaleString("ru-RU")}.` : `${changedLines.toLocaleString()} changed lines.`}
      </span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 text-xs underline underline-offset-4 hover:underline max-md:pointer-coarse:min-h-9"
        onClick={onLoadPatch}
      >
        {ru ? "Загрузить изменения" : "Load diff"}
      </Button>
    </div>
  );
}

function DiffFileCardBody({
  entry,
  changedLines,
  presentation,
  ignoreWhitespace,
  parsedFile,
  patchState,
  svgDisplayMode,
  onLoadPatch,
  onRetry,
  onOpenFilePreview,
  onRequestFileContents,
  lineComments,
  binaryImagePreviewState,
}: DiffFileCardBodyProps) {
  const ru = useDiffLanguage() === "ru";
  if (binaryImagePreviewState !== undefined) {
    if (
      binaryImagePreviewState.status === "idle" ||
      binaryImagePreviewState.status === "loading"
    ) {
      return <DiffLoadingSkeleton />;
    }
    if (binaryImagePreviewState.status === "ready") {
      return (
        <GitDiffCardImagePreviewBody
          preview={binaryImagePreviewState.preview}
          fileDiffLabel={formatDiffEntryLabel(entry)}
        />
      );
    }
    if (patchState.status === "idle") {
      return (
        <DiffFileCardLoadDiffNotice
          entry={entry}
          changedLines={changedLines}
          onLoadPatch={onLoadPatch}
        />
      );
    }
  }

  if (patchState.status === "error") {
    return (
      <div className={DIFF_FILE_CARD_NOTICE_CLASS}>
        <span className="text-destructive-text">
          {patchState.error ?? (ru ? "Не удалось загрузить изменения файла." : "Failed to load this file's diff.")}
        </span>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs underline underline-offset-4 hover:underline max-md:pointer-coarse:min-h-9"
          onClick={onRetry}
        >
          {ru ? "Повторить" : "Retry"}
        </Button>
      </div>
    );
  }

  if (entry.loadMode === "too_large") {
    return (
      <div className={DIFF_FILE_CARD_NOTICE_CLASS}>
        <span>
          {changedLines > 0
            ? ru ? `Файл слишком большой для просмотра. Изменено строк — ${changedLines.toLocaleString("ru-RU")}.` : `Too large to display (${changedLines.toLocaleString()} changed lines).`
            : ru ? "Файл слишком большой для просмотра." : "Too large to display."}
        </span>
        {onOpenFilePreview ? (
          <FilePathLink
            path={entry.path}
            displayName={ru ? "Открыть файл" : "Open file"}
            onClick={() => onOpenFilePreview(entry.path)}
            className="text-xs underline underline-offset-4"
          />
        ) : null}
      </div>
    );
  }

  if (entry.loadMode === "on_demand" && patchState.status === "idle") {
    return (
      <DiffFileCardLoadDiffNotice
        entry={entry}
        changedLines={changedLines}
        onLoadPatch={onLoadPatch}
      />
    );
  }

  if (parsedFile === null) {
    if (
      ignoreWhitespace &&
      patchState.status === "loaded" &&
      patchState.patch === "" &&
      !entry.binary
    ) {
      return (
        <div className={DIFF_FILE_CARD_NOTICE_CLASS}>
          {ru ? "Изменились только пробелы." : "Only whitespace changes."}
        </div>
      );
    }
    if (patchState.status === "loaded") {
      return (
        <div className={DIFF_FILE_CARD_NOTICE_CLASS}>
          <span>{ru ? "Не удалось отобразить изменения файла." : "No renderable diff for this file."}</span>
          {onOpenFilePreview ? (
            <FilePathLink
              path={entry.path}
              displayName={ru ? "Открыть файл" : "Open file"}
              onClick={() => onOpenFilePreview(entry.path)}
              className="text-xs underline underline-offset-4"
            />
          ) : null}
        </div>
      );
    }

    return (
      <div style={{ minHeight: estimateCardBodyHeight(entry) }}>
        <DiffLoadingSkeleton />
      </div>
    );
  }

  return (
    <DiffFileCardRenderedBody
      entry={entry}
      parsedFile={parsedFile}
      patchText={patchState.truncated ? undefined : patchState.patch}
      presentation={presentation}
      svgDisplayMode={svgDisplayMode}
      truncated={patchState.truncated ?? false}
      onOpenFilePreview={onOpenFilePreview}
      onRequestFileContents={onRequestFileContents}
      lineComments={lineComments}
    />
  );
}

interface DiffFileCardRenderedBodyProps {
  entry: DiffFileEntry;
  parsedFile: ParsedGitDiffFile;
  patchText?: string;
  presentation: DiffPresentation;
  svgDisplayMode: GitDiffCardSvgDisplayMode;
  truncated: boolean;
  onOpenFilePreview?: (path: string) => void;
  onRequestFileContents?: RequestDiffFileContents;
  lineComments?: ExperimentalDiffLineComments;
}

function DiffFileCardRenderedBody({
  entry,
  parsedFile,
  patchText,
  presentation,
  svgDisplayMode,
  truncated,
  onOpenFilePreview,
  onRequestFileContents,
  lineComments: ownLineComments,
}: DiffFileCardRenderedBodyProps) {
  const ru = useDiffLanguage() === "ru";
  const providedLineComments = useDiffFileLineComments(entry.path);
  const lineComments = ownLineComments ?? providedLineComments;
  const bodyState = useGitDiffCardBody({
    fileDiff: parsedFile,
    changeKind: entry.changeKind,
    onRequestFileContents,
    patchText,
  });
  return (
    <>
      <GitDiffCardBody
        state={bodyState}
        presentation={presentation}
        svgDisplayMode={svgDisplayMode}
        reservesCollapseGutter
        defersOffscreenRendering={false}
        lineComments={lineComments}
      />
      {truncated ? (
        <div className={DIFF_FILE_CARD_NOTICE_CLASS}>
          <span>{ru ? "Изменения показаны не полностью." : "This diff was truncated for display."}</span>
          {onOpenFilePreview ? (
            <FilePathLink
              path={entry.path}
              displayName={ru ? "Показать все изменения" : "Show full diff"}
              onClick={() => onOpenFilePreview(entry.path)}
              className="text-xs underline underline-offset-4"
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
