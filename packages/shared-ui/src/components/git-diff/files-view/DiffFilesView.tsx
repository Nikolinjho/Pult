import { useDiffLanguage } from "../diff-language";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useVirtualizer, type VirtualItem } from "@tanstack/react-virtual";
import { experimental_useCanOpenFileExternally as useCanOpenFileExternally } from "@pult/plugin-sdk/app";
import type { ExperimentalLiveFileTarget } from "@pult/plugin-sdk";
import { cn } from "../../../lib/utils";
import { EmptyStatePanel } from "../../ui/empty-state";
import { useIsCompactViewport } from "../../ui/hooks/use-compact-viewport";
import { useMeasuredValue } from "../../ui/hooks/use-measured-value";
import { PaneResizeHandle } from "../../ui/pane-resize-handle";
import type { RequestDiffFileContents } from "../GitDiffCardBody";
import type { DiffPresentation } from "../renderers";
import { DiffFileCard } from "./DiffFileCard";
import { DiffFileNavigator } from "./DiffFileNavigator";
import {
  type DiffNavigatorView,
  diffNavigatorLayout,
  diffNavigatorLimits,
  readDiffNavigatorView,
  resolveDiffNavigatorSize,
  useStoredDiffNavigatorSize,
} from "./diff-navigator-size";
import {
  type DiffFileCardUiState,
  createDiffStateStore,
  useDiffState,
  estimateCardHeight,
  restoreDiffScrollOffset,
  readDiffFileCardState,
  resolveCardCollapsed,
  resolveDiffFileCardInitialState,
  useDiffFileCardStates,
  writeDiffFileCardStates,
} from "./diff-files-store";
import type {
  DiffFilesViewEntry,
  DiffPatchState,
  DiffPatchStates,
} from "./types";

const DIFF_FILES_OVERSCAN = 4;
const DIFF_FILES_GAP_PX = 8;
const selectedPaths = createDiffStateStore<string | null>(null);
const navigatorExpandedByDiff = createDiffStateStore(false);
interface DiffScrollPosition {
  key: VirtualItem["key"];
  offset: number;
  measurements: VirtualItem[];
}

const scrollPositions = createDiffStateStore<DiffScrollPosition | null>(null);
const DIFF_FILES_SCROLL_SLOT_CLASS =
  "min-h-0 flex-1 overflow-x-hidden overflow-y-auto";

export interface DiffFilesViewProps<T extends DiffFilesViewEntry> {
  files: readonly T[];
  visibleFiles: readonly T[];
  diffIdentity: string;
  fileFilter: string;
  onFileFilterChange: (value: string) => void;
  viewedRevisionByPath: ReadonlyMap<string, string>;
  isViewedLoaded: boolean;
  onViewedChange?: (entry: T, viewed: boolean) => void;
  patches: DiffPatchStates;
  onRequestedPathsChange?: (paths: readonly string[]) => void;
  presentation: DiffPresentation;
  ignoreWhitespace: boolean;
  isPlaceholder: boolean;
  filePathRoot?: string | null;
  scrollToPath?: string | null;
  onScrolledToPath?: () => void;
  openFileTarget?: (path: string) => ExperimentalLiveFileTarget;
  onOpenFileInEditor?: (path: string) => void;
  onOpenFilePreview?: (path: string) => void;
  onRequestFileContents?: RequestDiffFileContents;
  renderFileHeaderExtras?: (entry: T) => ReactNode;
}

const EMPTY_PATHS: readonly string[] = [];
const UNMEASURED_VIEW: DiffNavigatorView = { width: 0, height: 0, remPx: 16 };

export function DiffFilesView<T extends DiffFilesViewEntry>({
  files,
  visibleFiles,
  diffIdentity,
  fileFilter,
  onFileFilterChange,
  viewedRevisionByPath,
  isViewedLoaded,
  onViewedChange,
  patches,
  onRequestedPathsChange,
  presentation,
  ignoreWhitespace,
  isPlaceholder,
  filePathRoot,
  scrollToPath,
  onScrolledToPath,
  openFileTarget,
  onOpenFileInEditor,
  onOpenFilePreview,
  onRequestFileContents,
  renderFileHeaderExtras,
}: DiffFilesViewProps<T>) {
  const ru = useDiffLanguage() === "ru";
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const view = useMeasuredValue(
    viewRef,
    readDiffNavigatorView,
    UNMEASURED_VIEW,
  );
  const layout = diffNavigatorLayout(view);
  const isCompactViewport = useIsCompactViewport();
  const isNavigatorCollapsible = isCompactViewport && layout === "stacked";
  const [navigatorExpanded, setNavigatorExpanded] = useDiffState(
    navigatorExpandedByDiff,
    diffIdentity,
  );
  const isNavigatorOpen = !isNavigatorCollapsible || navigatorExpanded;
  const navigatorLimits = diffNavigatorLimits(layout, view);
  const { stored: storedNavigatorSize, setSize: setNavigatorSize } =
    useStoredDiffNavigatorSize();
  const [draggedNavigatorSize, setDraggedNavigatorSize] = useState<
    number | null
  >(null);
  const navigatorFitsContent =
    isNavigatorCollapsible &&
    draggedNavigatorSize === null &&
    storedNavigatorSize.stackedHeight === null;
  const navigatorSize =
    draggedNavigatorSize ??
    (navigatorFitsContent
      ? navigatorLimits.max
      : resolveDiffNavigatorSize(layout, storedNavigatorSize, view));
  const [selectedPath, setSelectedPath] = useDiffState(
    selectedPaths,
    diffIdentity,
  );
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  useEffect(() => {
    if (!isViewedLoaded) return;
    const updates: [string, DiffFileCardUiState][] = [];
    for (const entry of files) {
      const current =
        readDiffFileCardState(diffIdentity, entry.path) ??
        resolveDiffFileCardInitialState({ entry, fileCount: files.length });
      const viewedRevision =
        viewedRevisionByPath.get(entry.path) === entry.revision
          ? entry.revision
          : null;
      if (current.viewedRevision !== viewedRevision) {
        updates.push([
          entry.path,
          {
            collapsed:
              viewedRevision !== null
                ? true
                : current.viewedRevision !== entry.revision
                  ? false
                  : current.collapsed,
            viewedRevision,
          },
        ]);
      }
    }
    writeDiffFileCardStates(diffIdentity, updates);
  }, [diffIdentity, files, isViewedLoaded, viewedRevisionByPath]);

  const cardStates = useDiffFileCardStates(diffIdentity);
  const isCardCollapsed = (entry: T) =>
    resolveCardCollapsed(
      cardStates.get(entry.path) ?? null,
      entry,
      files.length,
    );

  const position = useMemo(
    () => scrollPositions.read(diffIdentity),
    [diffIdentity],
  );
  const measuredSizes = useMemo(
    () => new Map(position?.measurements.map((item) => [item.key, item.size])),
    [position],
  );
  const estimateSize = (index: number) => {
    const entry = visibleFiles[index];
    if (!entry) return 0;
    return (
      estimateCardHeight({ entry, collapsed: isCardCollapsed(entry) }) +
      DIFF_FILES_GAP_PX
    );
  };
  const getItemKey = (index: number) => {
    const entry = visibleFiles[index];
    if (!entry) return index;
    return `${isCardCollapsed(entry) ? "collapsed" : "expanded"}:${entry.path}`;
  };

  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: visibleFiles.length,
    getScrollElement: () => scrollRef.current,
    initialMeasurementsCache: position?.measurements,
    initialOffset: () =>
      restoreDiffScrollOffset(
        position,
        measuredSizes,
        visibleFiles.length,
        getItemKey,
        estimateSize,
        DIFF_FILES_GAP_PX,
      ),
    paddingStart: DIFF_FILES_GAP_PX,
    paddingEnd: DIFF_FILES_GAP_PX,
    estimateSize,
    getItemKey,
    overscan: DIFF_FILES_OVERSCAN,
  });

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    return () => {
      const top = scroller.scrollTop;
      const anchor =
        top > 0 ? virtualizer.getVirtualItemForOffset(top) : undefined;
      scrollPositions.write(
        diffIdentity,
        anchor
          ? {
              key: anchor.key,
              offset: top - anchor.start,
              measurements: virtualizer.takeSnapshot(),
            }
          : null,
      );
    };
  }, [diffIdentity, virtualizer]);

  const virtualItems = virtualizer.getVirtualItems();
  const { startIndex, endIndex } = virtualizer.range ?? {
    startIndex: 0,
    endIndex: -1,
  };
  const visible: string[] = [];
  const overscan: string[] = [];
  for (const item of virtualItems) {
    const entry = visibleFiles[item.index];
    if (!entry || entry.loadMode !== "auto") {
      continue;
    }
    if (item.index >= startIndex && item.index <= endIndex) {
      visible.push(entry.path);
    } else {
      overscan.push(entry.path);
    }
  }
  const requestKey = [...visible, ...overscan].join("\n");
  useEffect(() => {
    onRequestedPathsChange?.(
      requestKey === "" ? EMPTY_PATHS : requestKey.split("\n"),
    );
  }, [onRequestedPathsChange, requestKey]);

  useEffect(() => {
    const path = scrollToPath ?? pendingPath;
    if (!path || isPlaceholder) return;
    const index = visibleFiles.findIndex((file) => file.path === path);
    if (index < 0) return;
    virtualizer.scrollToIndex(index, { align: "start" });
    setSelectedPath(path);
    setPendingPath(null);
    if (scrollToPath) onScrolledToPath?.();
  }, [
    isPlaceholder,
    pendingPath,
    setSelectedPath,
    scrollToPath,
    visibleFiles,
    virtualizer,
    onScrolledToPath,
  ]);

  function selectFile(entry: T) {
    if (isPlaceholder) return;
    const current =
      readDiffFileCardState(diffIdentity, entry.path) ??
      resolveDiffFileCardInitialState({ entry, fileCount: files.length });
    if (current.collapsed) {
      writeDiffFileCardStates(diffIdentity, [
        [entry.path, { ...current, collapsed: false }],
      ]);
    }
    setPendingPath(entry.path);
    if (isNavigatorCollapsible) setNavigatorExpanded(false);
  }

  const selectedIndex = visibleFiles.findIndex(
    (file) => file.path === selectedPath,
  );
  const activePath =
    selectedIndex >= startIndex && selectedIndex <= endIndex
      ? selectedPath
      : (visibleFiles[startIndex]?.path ?? null);

  return (
    <div
      inert={isPlaceholder}
      aria-busy={isPlaceholder}
      className={cn(
        "flex min-h-0 min-w-0 flex-1",
        isPlaceholder && "opacity-60",
      )}
    >
      <div
        ref={viewRef}
        data-navigator-layout={layout}
        className={cn(
          "flex min-h-0 min-w-0 flex-1",
          layout === "side" ? "flex-row" : "flex-col",
        )}
      >
        <DiffFileNavigator
          diffIdentity={diffIdentity}
          layout={layout}
          size={navigatorSize}
          fitContent={navigatorFitsContent}
          files={visibleFiles}
          fileFilter={fileFilter}
          onFileFilterChange={onFileFilterChange}
          activePath={activePath}
          viewedRevisionByPath={viewedRevisionByPath}
          onSelect={selectFile}
          expanded={isNavigatorOpen}
          onExpandedChange={
            isNavigatorCollapsible ? setNavigatorExpanded : undefined
          }
        />
        {isNavigatorOpen ? (
          <PaneResizeHandle
            label={
              ru ? "Изменить размер списка файлов" : "Resize changed files"
            }
            axis={layout === "side" ? "x" : "y"}
            pane="before"
            size={navigatorSize}
            limits={navigatorLimits}
            onPreview={setDraggedNavigatorSize}
            onCommit={(size) => setNavigatorSize(layout, size)}
          />
        ) : null}
        <div
          ref={scrollRef}
          className={cn(DIFF_FILES_SCROLL_SLOT_CLASS, "min-w-0 px-3")}
        >
          {visibleFiles.length === 0 ? (
            <EmptyStatePanel className="mt-2 rounded-lg">
              {ru
                ? "Нет изменённых файлов, подходящих под фильтры."
                : "No changed files match the current filters."}
            </EmptyStatePanel>
          ) : null}
          <div
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualItems.map((item) => {
              const entry = visibleFiles[item.index];
              if (!entry) {
                return null;
              }
              const row: DiffFileRowProps<T> = {
                entry,
                diffIdentity,
                fileCount: files.length,
                collapsed: isCardCollapsed(entry),
                presentation,
                ignoreWhitespace,
                isViewed:
                  viewedRevisionByPath.get(entry.path) === entry.revision,
                isViewedDisabled: isPlaceholder || !isViewedLoaded,
                onViewedChange,
                headerExtras: renderFileHeaderExtras?.(entry),
                filePathRoot,
                patchState: patches.getPatchState(entry.path),
                loadPath: patches.loadPath,
                retry: patches.retry,
                onOpenFileInEditor,
                onOpenFilePreview,
                onRequestFileContents,
              };
              return (
                <div
                  key={entry.path}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute left-0 w-full"
                  style={{
                    top: item.start,
                    minHeight:
                      row.patchState.status === "idle" ||
                      row.patchState.status === "loading"
                        ? measuredSizes.get(item.key)
                        : undefined,
                    paddingBottom: DIFF_FILES_GAP_PX,
                  }}
                >
                  {openFileTarget === undefined ? (
                    <DiffFileRow {...row} />
                  ) : (
                    <OpenableDiffFileRow
                      {...row}
                      target={openFileTarget(entry.path)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface DiffFileRowProps<T extends DiffFilesViewEntry> {
  entry: T;
  diffIdentity: string;
  fileCount: number;
  collapsed: boolean;
  presentation: DiffPresentation;
  ignoreWhitespace: boolean;
  isViewed: boolean;
  isViewedDisabled: boolean;
  onViewedChange?: (entry: T, viewed: boolean) => void;
  headerExtras: ReactNode;
  filePathRoot?: string | null;
  patchState: DiffPatchState;
  loadPath: (path: string) => void;
  retry: (path: string) => void;
  onOpenFileInEditor?: (path: string) => void;
  onOpenFilePreview?: (path: string) => void;
  onRequestFileContents?: RequestDiffFileContents;
}

function OpenableDiffFileRow<T extends DiffFilesViewEntry>({
  target,
  onOpenFileInEditor,
  ...row
}: DiffFileRowProps<T> & { target: ExperimentalLiveFileTarget }) {
  const canOpenFileExternally = useCanOpenFileExternally(target);
  return (
    <DiffFileRow
      {...row}
      onOpenFileInEditor={
        canOpenFileExternally ? onOpenFileInEditor : undefined
      }
    />
  );
}

function DiffFileRow<T extends DiffFilesViewEntry>({
  entry,
  diffIdentity,
  fileCount,
  collapsed,
  presentation,
  ignoreWhitespace,
  isViewed,
  isViewedDisabled,
  onViewedChange,
  headerExtras,
  filePathRoot,
  patchState,
  loadPath,
  retry,
  onOpenFileInEditor,
  onOpenFilePreview,
  onRequestFileContents,
}: DiffFileRowProps<T>) {
  const handleToggleCollapsed = useCallback(() => {
    const current =
      readDiffFileCardState(diffIdentity, entry.path) ??
      resolveDiffFileCardInitialState({ entry, fileCount });
    writeDiffFileCardStates(diffIdentity, [
      [entry.path, { ...current, collapsed: !current.collapsed }],
    ]);
  }, [diffIdentity, entry, fileCount]);

  const handleLoadPatch = useCallback(() => {
    loadPath(entry.path);
  }, [entry.path, loadPath]);

  const handleRetry = useCallback(() => {
    retry(entry.path);
  }, [entry.path, retry]);

  const handleViewedChange = useMemo(
    () =>
      onViewedChange === undefined
        ? undefined
        : (viewed: boolean) => onViewedChange(entry, viewed),
    [entry, onViewedChange],
  );

  return (
    <DiffFileCard
      entry={entry}
      presentation={presentation}
      ignoreWhitespace={ignoreWhitespace}
      isViewed={isViewed}
      isViewedDisabled={isViewedDisabled}
      onViewedChange={handleViewedChange}
      headerExtras={headerExtras}
      filePathRoot={filePathRoot}
      isCollapsed={collapsed}
      onToggleCollapsed={handleToggleCollapsed}
      patchState={patchState}
      onLoadPatch={handleLoadPatch}
      onRetry={handleRetry}
      onOpenFileInEditor={onOpenFileInEditor}
      onOpenFilePreview={onOpenFilePreview}
      onRequestFileContents={onRequestFileContents}
    />
  );
}

export { DiffLanguageContext, useDiffLanguage } from "../diff-language";
