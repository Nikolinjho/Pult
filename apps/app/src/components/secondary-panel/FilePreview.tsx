import { fillTemplate, useTranslate } from "@/lib/i18n";
import { useCodeOverflowDefault } from "@/lib/appearance/appearance-preferences";
import { SourceLoadingSkeleton } from "@/components/code/code-loading-skeletons";
import {
  type CSSProperties,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { FilePreviewScrollPositionContext } from "./filePreviewScrollPositionContext";
import { FilePreviewRenderPreviewContext } from "./filePreviewRenderPreviewContext";
import { Button } from "@pult/shared-ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@pult/shared-ui/dropdown-menu";
import { useIsCompactViewport } from "@pult/shared-ui/hooks/use-compact-viewport";
import type { LiveFileManager } from "@/hooks/useLiveFileOpenTargets";
import { useElementWidth } from "@/hooks/useElementWidth";
import { useCompilerSafeVirtualizer } from "@/hooks/useCompilerSafeVirtualizer";
import { SourceCodeHost } from "@/components/code/SourceCodeHost";
import {
  COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS,
  COARSE_POINTER_TEXT_SM_CLASS,
} from "@pult/shared-ui/coarse-pointer-sizing";
import { EmptyStatePanel } from "@pult/shared-ui/empty-state";
import { CopyButton } from "@/components/ui/copy-button.js";
import { Icon } from "@pult/shared-ui/icon";
import { OpenInEditorButton } from "@pult/shared-ui/open-in-editor-button";
import {
  useAppCommandHandler,
  useAppCommandShortcut,
} from "@/components/commands/AppCommandProvider";
import { BrowserFindBar } from "./BrowserFindBar";
import { findFileMatchLines } from "./findFileMatchLines";
import { AppCommandShortcutHint } from "@/components/commands/AppCommandShortcutHint";
import type { MarkdownLinkRouting } from "@/components/ui/markdown-link-routing.js";
import { MarkdownPreview } from "@/components/ui/markdown-preview.js";
import { ImageLightbox } from "@/components/ui/image-lightbox.js";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pult/shared-ui/tooltip";
import { copyToClipboardWithToast } from "@/lib/clipboard";
import { formatByteSize } from "@pult/shared-ui/lib/format-byte-size";
import { saveFile } from "@/lib/save-file";
import { openUrlInExternalBrowser } from "@/lib/url-open-routing";
import type {
  FilePreviewLineRange,
  UnsupportedFilePreviewReason,
} from "@pult/client-core";
import {
  LINE_WRAP_LABEL,
  type CodeOverflowMode,
  type CodeOverflowModeChangeHandler,
} from "@/lib/code-overflow-mode";
import { cn } from "@pult/shared-ui/lib/utils";
import { SecondaryPanelSelectionActions } from "./SecondaryPanelSelectionActions.js";
import {
  FILE_PREVIEW_WRAPPER_STYLE,
  FilePreviewHeaderFrame,
  FilePreviewPath,
} from "./FilePreviewChrome.js";
import { useImageTabLightbox } from "./ImageTabLightboxContext.js";

export interface FilePreviewFile {
  cacheKey?: string;
  name: string;
  contents: string;
}

export interface UnsupportedFilePreviewFile {
  mimeType: string;
  name: string;
  reason: UnsupportedFilePreviewReason;
  sizeBytes: number;
  url: string;
}

type IframePreviewSandbox = "allow-scripts";

interface IframeFilePreviewTarget {
  sandbox: IframePreviewSandbox;
  title: string;
  url: string;
}

export type FilePreviewState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "not-found" }
  | { kind: "error"; message?: string }
  | { kind: "unsupported"; file: UnsupportedFilePreviewFile }
  | { kind: "image"; url: string }
  | { kind: "video"; url: string }
  | {
      kind: "html";
      openInRaw?: boolean;
      file: FilePreviewFile;
      iframe: IframeFilePreviewTarget;
      lineRange: FilePreviewLineRange | null;
    }
  | {
      kind: "ready";
      file: FilePreviewFile;
      lineRange: FilePreviewLineRange | null;
      textPreviewKind: TextFilePreviewKind | null;
    };

interface FilePreviewDownload {
  url: string;
  fileName: string;
}

interface FilePreviewProps {
  download?: FilePreviewDownload | null;
  state: FilePreviewState;
  path: string;
  copyPath?: string | null;
  headerMode?: FilePreviewHeaderMode;
  onSelectionAddToChat?: (text: string) => void;
  fileManager?: LiveFileManager | null;
  onOpenInEditor?: (path: string) => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  markdownLinkRouting?: MarkdownLinkRouting;
  statusLabel?: string | null;
}

interface FilePreviewBodyProps {
  findLine: number | null;
  iframePreview: ReactNode;
  state: FilePreviewState;
  path: string;
  lineOverflowMode: CodeOverflowMode;
  viewMode: FilePreviewViewMode;
  markdownLinkRouting?: MarkdownLinkRouting;
  onSelectionAddToChat?: (text: string) => void;
}

interface HtmlFilePreviewBodyProps {
  findLine: number | null;
  iframePreview: ReactNode;
  lineOverflowMode: CodeOverflowMode;
  onSelectionAddToChat?: (text: string) => void;
  state: Extract<FilePreviewState, { kind: "html" }>;
  viewMode: FilePreviewViewMode;
}

interface FilePreviewHeaderProps {
  onOpenFind: (() => void) | null;
  download: FilePreviewDownload | null;
  previewIcon: ReactNode;
  path: string;
  copyPath: string | null;
  rawContents: string | null;
  externalUrl: string | null;
  fileManager: LiveFileManager | null;
  onOpenInEditor?: (path: string) => void;
  onRefresh?: () => void;
  isRefreshing: boolean;
  statusLabel: string | null;
  toggleKind: FilePreviewToggleKind | null;
  showLineOverflowToggle: boolean;
  lineOverflowMode: CodeOverflowMode;
  onLineOverflowModeChange: CodeOverflowModeChangeHandler;
  viewMode: FilePreviewViewMode;
  onViewModeChange: (mode: FilePreviewViewMode) => void;
}

interface FilePreviewLineWrapButtonProps {
  showLineOverflowToggle: boolean;
  lineOverflowMode: CodeOverflowMode;
  onLineOverflowModeChange: CodeOverflowModeChangeHandler;
}

interface MarkdownFilePreviewProps {
  file: FilePreviewFile;
  onSelectionAddToChat?: (text: string) => void;
  markdownLinkRouting?: MarkdownLinkRouting;
}

interface CsvFilePreviewProps {
  file: FilePreviewFile;
  onSelectionAddToChat?: (text: string) => void;
}

interface FilePreviewImageProps {
  url: string;
  alt: string;
}

interface FilePreviewVideoProps {
  url: string;
  title: string;
}

interface UnsupportedFilePreviewProps {
  file: UnsupportedFilePreviewFile;
}

interface FilePreviewMessageProps {
  message: string;
  role?: "alert";
}

interface FilePreviewCodeProps {
  file: FilePreviewFile;
  findLine: number | null;
  lineOverflowMode: CodeOverflowMode;
  lineRange: FilePreviewLineRange | null;
  onSelectionAddToChat?: (text: string) => void;
  path: string;
}

interface CsvPreviewData {
  columnCount: number;
  rows: string[][];
  truncatedColumns: boolean;
  truncatedRows: boolean;
}

type FilePreviewViewMode = "preview" | "source";
export type TextFilePreviewKind = "csv" | "markdown";
type FilePreviewToggleKind = "csv" | "html" | "markdown";
type FilePreviewHeaderMode = "file" | "none";
type IframeLoadState = "loading" | "loaded" | "error";

const CSV_PREVIEW_MAX_COLUMNS = 100;
const CSV_PREVIEW_MAX_ROWS = 500;
const CSV_PREVIEW_ROW_HEIGHT_PX = 29;
const CSV_PREVIEW_OVERSCAN_ROWS = 8;

const HTML_FILE_PREVIEW_IFRAME_STYLE = {
  width: "100%",
  height: "100%",
  border: 0,
} as CSSProperties;
const IFRAME_LOADING_INDICATOR_DELAY_MS = 160;
const FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS =
  "h-5 w-5 rounded-sm p-0 [&_[data-icon-root]]:size-3 max-md:pointer-coarse:h-9 max-md:pointer-coarse:w-9 max-md:pointer-coarse:[&_[data-icon-root]]:size-5";
const FILE_PREVIEW_VIEW_MODE_BUTTON_CLASS =
  "h-6 rounded-sm px-2 text-muted-foreground max-md:pointer-coarse:h-9";

function getFilePreviewExternalUrl(state: FilePreviewState): string | null {
  if (state.kind === "html") {
    return state.iframe.url;
  }
  return null;
}

function toAbsolutePreviewUrl(url: string): string {
  if (typeof window === "undefined") {
    return url;
  }
  return new URL(url, window.location.href).toString();
}

function getFilePreviewToggleKind(
  state: FilePreviewState,
): FilePreviewToggleKind | null {
  if (state.kind === "html") {
    return "html";
  }
  if (state.kind === "ready") {
    return state.textPreviewKind;
  }
  return null;
}

function getToggleAriaLabel(kind: FilePreviewToggleKind): string {
  switch (kind) {
    case "csv":
      return "CSV view mode";
    case "html":
      return "HTML view mode";
    case "markdown":
      return "Markdown view mode";
  }
}

const TOGGLE_WITH_PATH_MIN_WIDTH_PX = 350;

function getFileContentsCopyLabel(kind: FilePreviewToggleKind | null): string {
  if (kind === "csv") {
    return "Copy CSV";
  }
  if (kind === "markdown") {
    return "Copy markdown";
  }
  if (kind === "html") {
    return "Copy HTML source";
  }
  return "Copy file contents";
}

function getFilePreviewLineRange(
  state: FilePreviewState,
): FilePreviewLineRange | null {
  if (state.kind === "html" || state.kind === "ready") {
    return state.lineRange;
  }
  return null;
}

function getRawFilePreviewContents(state: FilePreviewState): string | null {
  if (state.kind === "html" || state.kind === "ready") {
    return state.file.contents;
  }
  return null;
}

function usesCodeViewLayout(
  state: FilePreviewState,
  viewMode: FilePreviewViewMode,
): boolean {
  if (state.kind === "html") {
    return viewMode === "source";
  }

  if (state.kind !== "ready") {
    return false;
  }

  return state.textPreviewKind === null || viewMode === "source";
}

interface ParsedCsvRows {
  rows: string[][];
  truncatedRows: boolean;
}

function parseCsvRows(contents: string, maxRows: number): ParsedCsvRows {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quotedField = false;
  let endedWithLineBreak = false;

  for (let index = 0; index < contents.length; index += 1) {
    const character = contents[index];
    endedWithLineBreak = false;

    if (inQuotes) {
      if (character === '"') {
        if (contents[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      inQuotes = true;
      quotedField = true;
      continue;
    }

    if (character === ",") {
      row.push(field);
      field = "";
      quotedField = false;
      continue;
    }

    if (character === "\n" || character === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      quotedField = false;
      endedWithLineBreak = true;
      if (character === "\r" && contents[index + 1] === "\n") {
        index += 1;
      }
      if (rows.length >= maxRows) {
        return { rows, truncatedRows: index + 1 < contents.length };
      }
      continue;
    }

    field += character;
  }

  if (
    field.length > 0 ||
    row.length > 0 ||
    quotedField ||
    !endedWithLineBreak
  ) {
    row.push(field);
    rows.push(row);
  }

  return { rows, truncatedRows: false };
}

export function buildCsvPreviewData(contents: string): CsvPreviewData {
  const { rows, truncatedRows } = parseCsvRows(
    contents,
    CSV_PREVIEW_MAX_ROWS + 1,
  );
  const columnCount = rows.reduce(
    (maximum, row) => Math.max(maximum, row.length),
    0,
  );

  return {
    columnCount: Math.min(columnCount, CSV_PREVIEW_MAX_COLUMNS),
    rows,
    truncatedColumns: columnCount > CSV_PREVIEW_MAX_COLUMNS,
    truncatedRows,
  };
}

export function getCsvTruncationNote(
  preview: CsvPreviewData,
  dataRowCount: number,
): string | null {
  const limits: string[] = [];
  if (preview.truncatedRows) {
    limits.push(`${dataRowCount.toLocaleString()} rows`);
  }
  if (preview.truncatedColumns) {
    limits.push(`${preview.columnCount.toLocaleString()} columns`);
  }
  if (limits.length === 0) {
    return null;
  }
  return `Showing the first ${limits.join(" and ")}.`;
}

export function FilePreview({
  download = null,
  state,
  path,
  copyPath = null,
  headerMode = "file",
  onSelectionAddToChat,
  fileManager = null,
  onOpenInEditor,
  onRefresh,
  isRefreshing = false,
  markdownLinkRouting,
  statusLabel = null,
}: FilePreviewProps) {
  const iframeTarget = state.kind === "html" ? state.iframe : null;
  const iframeKey = JSON.stringify([
    state.kind,
    iframeTarget?.url,
    state.kind === "html" ? state.file.cacheKey : null,
  ]);
  const [iframeLoad, setIframeLoad] = useState<{
    key: string;
    status: IframeLoadState;
    hasRendered: boolean;
  }>({
    key: iframeKey,
    status: "loading",
    hasRendered: false,
  });
  const iframeMatches = iframeLoad.key === iframeKey;
  const iframeLoadState = iframeMatches ? iframeLoad.status : "loading";
  const toggleKind = getFilePreviewToggleKind(state);
  const filePreviewLineRange = getFilePreviewLineRange(state);
  const rawContents = getRawFilePreviewContents(state);
  const supportsFileFind = rawContents !== null && rawContents.length > 0;
  const previewRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const findShortcut = useAppCommandShortcut("file.find");
  const [findState, setFindState] = useState({
    path,
    open: false,
    query: "",
    position: 0,
  });
  const findOpen =
    findState.path === path && findState.open && supportsFileFind;
  const findQuery = findState.path === path ? findState.query : "";
  const findMatches = useMemo(
    () =>
      findOpen && rawContents !== null
        ? findFileMatchLines(rawContents, findQuery)
        : [],
    [findOpen, rawContents, findQuery],
  );
  const findPosition = Math.min(
    findState.position,
    Math.max(0, findMatches.length - 1),
  );
  const findLine = findMatches[findPosition] ?? null;
  const externalUrl = getFilePreviewExternalUrl(state);
  const openHtmlInRaw = state.kind === "html" && state.openInRaw === true;
  const initialViewMode: FilePreviewViewMode =
    openHtmlInRaw ||
    (filePreviewLineRange !== null &&
      (toggleKind === null || filePreviewLineRange.revealInSource === true))
      ? "source"
      : "preview";
  const [selectedViewMode, setViewMode] =
    useState<FilePreviewViewMode>(initialViewMode);
  const lineOverflowDefault = useCodeOverflowDefault();
  const [chosenLineOverflowMode, setLineOverflowMode] =
    useState<CodeOverflowMode | null>(null);
  const lineOverflowMode = chosenLineOverflowMode ?? lineOverflowDefault;
  const [viewModeSource, setViewModeSource] = useState({
    lineRange: filePreviewLineRange,
    path,
    toggleKind,
    initialViewMode,
  });
  const resetsViewMode =
    viewModeSource.lineRange !== filePreviewLineRange ||
    viewModeSource.path !== path ||
    viewModeSource.toggleKind !== toggleKind ||
    viewModeSource.initialViewMode !== initialViewMode;
  if (resetsViewMode) {
    setViewModeSource({
      lineRange: filePreviewLineRange,
      path,
      toggleKind,
      initialViewMode,
    });
    setViewMode(initialViewMode);
  }

  function openFind() {
    setViewMode("source");
    if (findOpen) {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    } else setFindState({ path, open: true, query: findQuery, position: 0 });
  }

  function closeFind(restoreFocus = true) {
    setFindState({ path, open: false, query: findQuery, position: 0 });
    if (restoreFocus) previewRef.current?.focus();
  }

  function moveFind(offset: number) {
    const count = findMatches.length;
    if (count === 0) return;
    setFindState((current) => ({
      ...current,
      position:
        (Math.min(current.position, count - 1) + offset + count) % count,
    }));
  }

  useLayoutEffect(() => {
    if (findOpen) {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }
  }, [findOpen]);

  useAppCommandHandler(
    "file.find",
    () => {
      openFind();
      return true;
    },
    100,
    supportsFileFind,
    ({ target }) => {
      const focused = target ?? document.activeElement;
      return (
        focused instanceof Node &&
        previewRef.current?.contains(focused) === true
      );
    },
  );

  const viewMode = resetsViewMode ? initialViewMode : selectedViewMode;
  const renderPreview = useContext(FilePreviewRenderPreviewContext);
  const bodyViewMode: FilePreviewViewMode =
    toggleKind === null ? "preview" : viewMode;
  const customPreviewFile =
    renderPreview !== null &&
    toggleKind !== null &&
    rawContents !== null &&
    download !== null &&
    bodyViewMode === "preview"
      ? { content: rawContents, url: toAbsolutePreviewUrl(download.url) }
      : null;
  const usesCustomPreviewLayout = customPreviewFile !== null;
  const usesIframeLayout =
    state.kind === "html" && viewMode === "preview" && !usesCustomPreviewLayout;
  if (!iframeMatches) {
    setIframeLoad({
      key: iframeKey,
      status: "loading",
      hasRendered: usesIframeLayout,
    });
  } else if (usesIframeLayout && !iframeLoad.hasRendered) {
    setIframeLoad({ ...iframeLoad, hasRendered: true });
  }
  const showIframe =
    !openHtmlInRaw ||
    usesIframeLayout ||
    (iframeMatches && iframeLoad.hasRendered);
  const iframePreview =
    !showIframe || iframeTarget === null ? null : (
      <IframeFilePreview
        key={iframeKey}
        {...iframeTarget}
        loadState={iframeLoadState}
        onLoadStateChange={(status) =>
          setIframeLoad((current) =>
            current.key === iframeKey ? { ...current, status } : current,
          )
        }
      />
    );
  const usesCodeLayout = usesCodeViewLayout(state, bodyViewMode);
  const showLineOverflowToggle = usesCodeLayout;
  const usesMarkdownPreviewLayout =
    state.kind === "ready" &&
    state.textPreviewKind === "markdown" &&
    bodyViewMode === "preview" &&
    !usesCustomPreviewLayout;
  const usesCsvPreviewLayout =
    state.kind === "ready" &&
    state.textPreviewKind === "csv" &&
    bodyViewMode === "preview" &&
    !usesCustomPreviewLayout;
  const usesFullHeightLayout =
    usesIframeLayout ||
    usesCsvPreviewLayout ||
    usesCodeLayout ||
    usesMarkdownPreviewLayout ||
    usesCustomPreviewLayout;

  return (
    <div
      ref={previewRef}
      data-app-file-preview={supportsFileFind ? "" : undefined}
      tabIndex={supportsFileFind ? -1 : undefined}
      className={
        usesFullHeightLayout
          ? cn(
              "@container/page flex h-full min-h-0 flex-col",
              usesMarkdownPreviewLayout && "overflow-y-auto",
            )
          : "@container/page min-h-full"
      }
      data-file-preview-scroll-container={
        usesMarkdownPreviewLayout ? "" : undefined
      }
      style={FILE_PREVIEW_WRAPPER_STYLE}
    >
      {headerMode === "file" ? (
        <FilePreviewHeader
          onOpenFind={supportsFileFind ? openFind : null}
          download={download}
          previewIcon={
            <FilePreviewIcon
              key={path}
              loading={
                isRefreshing ||
                (usesIframeLayout && iframeLoadState === "loading")
              }
            />
          }
          path={path}
          copyPath={copyPath}
          rawContents={rawContents}
          externalUrl={externalUrl}
          fileManager={fileManager}
          onOpenInEditor={onOpenInEditor}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          statusLabel={statusLabel}
          toggleKind={toggleKind}
          showLineOverflowToggle={showLineOverflowToggle}
          lineOverflowMode={lineOverflowMode}
          onLineOverflowModeChange={setLineOverflowMode}
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            if (mode === "preview" && findOpen) closeFind(false);
            setViewMode(mode);
          }}
        />
      ) : null}
      {findOpen ? (
        <BrowserFindBar
          scope="file"
          inputRef={findInputRef}
          query={findQuery}
          matches={
            findQuery.length === 0
              ? null
              : {
                  activeMatchOrdinal:
                    findMatches.length === 0 ? 0 : findPosition + 1,
                  matches: findMatches.length,
                }
          }
          onQueryChange={(query) =>
            setFindState({ path, open: true, query, position: 0 })
          }
          onFindNext={() => moveFind(1)}
          onFindPrevious={() => moveFind(-1)}
          onClose={() => closeFind()}
          shortcut={findShortcut}
        />
      ) : null}
      {openHtmlInRaw && bodyViewMode === "source" ? (
        <p className="shrink-0 border-b border-border px-4 py-2 text-sm text-muted-foreground">
          HTML files larger than 5 MiB open in Raw. Select Preview to render
          this file.
        </p>
      ) : null}
      {renderPreview !== null && customPreviewFile !== null ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          {renderPreview(customPreviewFile)}
        </div>
      ) : (
        <FilePreviewBody
          findLine={findLine}
          iframePreview={iframePreview}
          state={state}
          path={path}
          lineOverflowMode={lineOverflowMode}
          viewMode={bodyViewMode}
          markdownLinkRouting={markdownLinkRouting}
          onSelectionAddToChat={onSelectionAddToChat}
        />
      )}
    </div>
  );
}

function FilePreviewBody({
  findLine,
  iframePreview,
  state,
  path,
  lineOverflowMode,
  viewMode,
  markdownLinkRouting,
  onSelectionAddToChat,
}: FilePreviewBodyProps) {
  if (state.kind === "loading") {
    return <SourceLoadingSkeleton />;
  }
  if (state.kind === "empty") {
    return <FilePreviewMessage message="Empty file." />;
  }
  if (state.kind === "not-found") {
    return <FilePreviewMessage message="File not found." role="alert" />;
  }
  if (state.kind === "error") {
    return (
      <FilePreviewMessage
        message={state.message ?? "Failed to load file"}
        role="alert"
      />
    );
  }
  if (state.kind === "unsupported") {
    return <UnsupportedFilePreview file={state.file} />;
  }
  if (state.kind === "image") {
    return <FilePreviewImage url={state.url} alt={path} />;
  }
  if (state.kind === "video") {
    return <FilePreviewVideo url={state.url} title={path} />;
  }
  if (state.kind === "html") {
    return (
      <HtmlFilePreviewBody
        findLine={findLine}
        iframePreview={iframePreview}
        lineOverflowMode={lineOverflowMode}
        onSelectionAddToChat={onSelectionAddToChat}
        state={state}
        viewMode={viewMode}
      />
    );
  }
  if (state.textPreviewKind === "csv" && viewMode === "preview") {
    return (
      <CsvFilePreview
        file={state.file}
        onSelectionAddToChat={onSelectionAddToChat}
      />
    );
  }
  if (state.textPreviewKind === "markdown" && viewMode === "preview") {
    return (
      <MarkdownFilePreview
        file={state.file}
        markdownLinkRouting={markdownLinkRouting}
        onSelectionAddToChat={onSelectionAddToChat}
      />
    );
  }
  return (
    <FilePreviewCode
      file={state.file}
      findLine={findLine}
      lineOverflowMode={lineOverflowMode}
      lineRange={state.lineRange ?? null}
      onSelectionAddToChat={onSelectionAddToChat}
      path={path}
    />
  );
}

function FilePreviewHeader({
  onOpenFind,
  download,
  previewIcon,
  path,
  copyPath,
  rawContents,
  externalUrl,
  fileManager,
  onOpenInEditor,
  onRefresh,
  isRefreshing,
  statusLabel,
  toggleKind,
  showLineOverflowToggle,
  lineOverflowMode,
  onLineOverflowModeChange,
  viewMode,
  onViewModeChange,
}: FilePreviewHeaderProps) {
  const t = useTranslate();
  const openShortcut = useAppCommandShortcut("workspace.openPreferred");
  const { ref: headerRef, width } = useElementWidth();
  const isCompactViewport = useIsCompactViewport();
  const isNarrow = width > 0 ? width < 560 : isCompactViewport;
  const hidesPath =
    toggleKind !== null && width > 0 && width < TOGGLE_WITH_PATH_MIN_WIDTH_PX;
  const showHeaderControls = showLineOverflowToggle || toggleKind !== null;
  const copyFileContentsLabel = t(getFileContentsCopyLabel(toggleKind));
  const showInFileManagerLabel =
    fileManager === null
      ? null
      : fillTemplate(t("Show in {name}"), { name: fileManager.name });

  return (
    <FilePreviewHeaderFrame headerRef={headerRef}>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {previewIcon}
        {hidesPath ? null : (
          <FilePreviewPath
            path={isNarrow ? (path.split(/[\\/]/u).at(-1) ?? path) : path}
            copyPath={copyPath ?? path}
          />
        )}
        {statusLabel === null ? null : (
          <span
            className={cn(
              "shrink-0 leading-5 text-muted-foreground",
              COARSE_POINTER_TEXT_SM_CLASS,
            )}
          >
            ({statusLabel})
          </span>
        )}
        <TooltipProvider delayDuration={300}>
          {!isNarrow ? (
            <>
              {onRefresh ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className={cn(
                        FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS,
                        "shrink-0 text-muted-foreground hover:bg-state-hover hover:text-foreground",
                      )}
                      onClick={onRefresh}
                      disabled={isRefreshing}
                      aria-label={
                        isRefreshing ? "Refreshing file" : "Refresh file"
                      }
                    >
                      <Icon name="RotateCcw" aria-hidden />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {isRefreshing ? "Refreshing file" : "Refresh file"}
                  </TooltipContent>
                </Tooltip>
              ) : null}
              {download !== null ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className={FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS}
                      onClick={() => void saveFile(download)}
                      aria-label="Download"
                    >
                      <Icon name="Download" aria-hidden />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Download</TooltipContent>
                </Tooltip>
              ) : null}
              {rawContents === null ? null : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <CopyButton
                      text={rawContents}
                      label={copyFileContentsLabel}
                      className={cn(
                        FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS,
                        "shrink-0 rounded-md hover:bg-state-hover hover:text-foreground",
                      )}
                    />
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {copyFileContentsLabel}
                  </TooltipContent>
                </Tooltip>
              )}
            </>
          ) : null}
          {externalUrl === null ? null : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS,
                    "shrink-0 text-muted-foreground hover:bg-state-hover hover:text-foreground",
                  )}
                  onClick={() => {
                    openUrlInExternalBrowser(toAbsolutePreviewUrl(externalUrl));
                  }}
                  aria-label="Open in external browser"
                >
                  <Icon name="Globe" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Open in external browser
              </TooltipContent>
            </Tooltip>
          )}
          {fileManager === null || showInFileManagerLabel === null ? null : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS,
                    "shrink-0 text-muted-foreground hover:bg-state-hover hover:text-foreground",
                  )}
                  onClick={() => fileManager.showFile(path)}
                  aria-label={showInFileManagerLabel}
                >
                  <Icon name="Folder" aria-hidden />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {showInFileManagerLabel}
              </TooltipContent>
            </Tooltip>
          )}
          {!isNarrow && onOpenInEditor ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <OpenInEditorButton
                    onClick={() => onOpenInEditor(path)}
                    className={FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS}
                    label={
                      openShortcut
                        ? `Open in editor (${openShortcut.label})`
                        : "Open in editor"
                    }
                    aria-keyshortcuts={openShortcut?.ariaKeyshortcuts}
                  />
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {openShortcut
                    ? `Open in editor (${openShortcut.label})`
                    : "Open in editor"}
                </TooltipContent>
              </Tooltip>
              <AppCommandShortcutHint shortcut={openShortcut} />
            </>
          ) : null}
        </TooltipProvider>
      </div>
      {onOpenFind !== null && !isNarrow ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("Find in file")}
          onClick={onOpenFind}
        >
          <Icon name="Search" aria-hidden />
        </Button>
      ) : null}
      {showHeaderControls || isNarrow ? (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <FilePreviewLineWrapButton
            showLineOverflowToggle={showLineOverflowToggle && !isNarrow}
            lineOverflowMode={lineOverflowMode}
            onLineOverflowModeChange={onLineOverflowModeChange}
          />
          {toggleKind !== null ? (
            <div
              className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border p-0.5"
              role="group"
              aria-label={t(getToggleAriaLabel(toggleKind))}
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cn(
                  FILE_PREVIEW_VIEW_MODE_BUTTON_CLASS,
                  COARSE_POINTER_TEXT_SM_CLASS,
                )}
                onClick={() => onViewModeChange("preview")}
                aria-pressed={viewMode === "preview"}
              >
                {t("Preview")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cn(
                  FILE_PREVIEW_VIEW_MODE_BUTTON_CLASS,
                  COARSE_POINTER_TEXT_SM_CLASS,
                )}
                onClick={() => onViewModeChange("source")}
                aria-pressed={viewMode === "source"}
              >
                {t("Raw")}
              </Button>
            </div>
          ) : null}
          {isNarrow ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS,
                    "shrink-0 max-md:pointer-coarse:size-10",
                  )}
                  aria-label={t("File actions")}
                >
                  <Icon name="MoreHorizontal" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                mobileTitle={t("File actions")}
                className="max-md:pointer-coarse:[&_[role=menuitem]]:min-h-11 max-md:pointer-coarse:[&_[role=menuitem]]:text-sm max-md:pointer-coarse:[&_[role=menuitemcheckbox]]:min-h-11 max-md:pointer-coarse:[&_[role=menuitemcheckbox]]:text-sm"
              >
                <DropdownMenuLabel className="max-w-80 break-all font-mono">
                  {path}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {onOpenFind !== null ? (
                  <DropdownMenuItem onSelect={onOpenFind}>
                    <Icon name="Search" aria-hidden /> {t("Find in file")}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  onSelect={() => {
                    void copyToClipboardWithToast(copyPath ?? path, {
                      successMessage: t("File path copied"),
                      errorMessage: t("Failed to copy file path"),
                    });
                  }}
                >
                  <Icon name="Copy" aria-hidden /> {t("Copy file path")}
                </DropdownMenuItem>
                {rawContents !== null ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      void copyToClipboardWithToast(rawContents, {
                        successMessage: "Copied to clipboard",
                        errorMessage: "Failed to copy file contents",
                      });
                    }}
                  >
                    <Icon name="Copy" aria-hidden /> {copyFileContentsLabel}
                  </DropdownMenuItem>
                ) : null}
                {download !== null ? (
                  <DropdownMenuItem onSelect={() => void saveFile(download)}>
                    <Icon name="Download" aria-hidden /> {t("Download")}
                  </DropdownMenuItem>
                ) : null}
                {onRefresh ? (
                  <DropdownMenuItem
                    disabled={isRefreshing}
                    onSelect={onRefresh}
                  >
                    <Icon name="RotateCcw" aria-hidden />{" "}
                    {isRefreshing ? t("Refreshing file") : t("Refresh file")}
                  </DropdownMenuItem>
                ) : null}
                {onOpenInEditor ? (
                  <DropdownMenuItem onSelect={() => onOpenInEditor(path)}>
                    <Icon name="ExternalLink" aria-hidden />{" "}
                    {t("Open in editor")}
                  </DropdownMenuItem>
                ) : null}
                {showLineOverflowToggle ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuCheckboxItem
                      className="gap-2 [&>[data-icon-root]]:size-4 [&>[data-icon-root]]:shrink-0"
                      checked={lineOverflowMode === "wrap"}
                      onCheckedChange={(checked) =>
                        onLineOverflowModeChange(checked ? "wrap" : "scroll")
                      }
                    >
                      <Icon name="TextWrap" aria-hidden />
                      {t(LINE_WRAP_LABEL)}
                    </DropdownMenuCheckboxItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
    </FilePreviewHeaderFrame>
  );
}

function FilePreviewLineWrapButton({
  showLineOverflowToggle,
  lineOverflowMode,
  onLineOverflowModeChange,
}: FilePreviewLineWrapButtonProps) {
  if (!showLineOverflowToggle) {
    return null;
  }

  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              FILE_PREVIEW_HEADER_ICON_BUTTON_CLASS,
              "text-muted-foreground",
            )}
            aria-label={LINE_WRAP_LABEL}
            aria-pressed={lineOverflowMode === "wrap"}
            onClick={() => {
              onLineOverflowModeChange(
                lineOverflowMode === "wrap" ? "scroll" : "wrap",
              );
            }}
          >
            <Icon name="TextWrap" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{LINE_WRAP_LABEL}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function HtmlFilePreviewBody({
  findLine,
  iframePreview,
  lineOverflowMode,
  onSelectionAddToChat,
  state,
  viewMode,
}: HtmlFilePreviewBodyProps) {
  const isPreviewVisible = viewMode === "preview";
  return (
    <>
      <div
        className={isPreviewVisible ? "contents" : "hidden"}
        aria-hidden={isPreviewVisible ? undefined : true}
      >
        {iframePreview}
      </div>
      <div
        className={isPreviewVisible ? "hidden" : "contents"}
        aria-hidden={isPreviewVisible ? true : undefined}
      >
        <FilePreviewCode
          file={state.file}
          findLine={findLine}
          lineOverflowMode={lineOverflowMode}
          lineRange={state.lineRange}
          onSelectionAddToChat={onSelectionAddToChat}
          path={state.file.name}
        />
      </div>
    </>
  );
}

function MarkdownFilePreview({
  file,
  onSelectionAddToChat,
  markdownLinkRouting,
}: MarkdownFilePreviewProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollPosition = useContext(FilePreviewScrollPositionContext);
  useLayoutEffect(() => {
    const container = contentRef.current?.closest<HTMLElement>(
      "[data-file-preview-scroll-container]",
    );
    if (!container || !scrollPosition) return;
    container.scrollTop = scrollPosition.scrollTop;
    const savePosition = () => {
      scrollPosition.scrollTop = container.scrollTop;
    };
    container.addEventListener("scroll", savePosition);
    return () => container.removeEventListener("scroll", savePosition);
  }, [scrollPosition, file.name, file.contents]);
  return (
    <SecondaryPanelSelectionActions
      markdown
      onSelectionAddToChat={onSelectionAddToChat}
    >
      <div ref={contentRef} className="flex-auto bg-background px-4 py-4">
        <MarkdownPreview
          allowHtml
          content={file.contents}
          linkRouting={markdownLinkRouting}
        />
      </div>
    </SecondaryPanelSelectionActions>
  );
}

function CsvFilePreview({ file, onSelectionAddToChat }: CsvFilePreviewProps) {
  const isCompactViewport = useIsCompactViewport();
  const preview = useMemo(
    () => buildCsvPreviewData(file.contents),
    [file.contents],
  );
  const headerRow = preview.rows[0] ?? [];
  const bodyRows = preview.rows.slice(1);
  const columns = Array.from({ length: preview.columnCount }, (_, index) => ({
    index,
    label: headerRow[index] ?? "",
  }));
  const columnWidth = isCompactViewport ? 10 : 18;
  const tableWidth = `max(100%, ${3 + columns.length * columnWidth}rem)`;
  const truncationNote = getCsvTruncationNote(preview, bodyRows.length);

  const scrollRef = useRef<HTMLDivElement>(null);
  const {
    virtualItems: virtualRows,
    totalSize: totalRowsHeight,
    measureElement: measureRowElement,
  } = useCompilerSafeVirtualizer({
    count: bodyRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => CSV_PREVIEW_ROW_HEIGHT_PX,
    overscan: CSV_PREVIEW_OVERSCAN_ROWS,
  });
  const firstVirtualRow = virtualRows[0];
  const lastVirtualRow = virtualRows[virtualRows.length - 1];
  const spacerTopHeight = firstVirtualRow?.start ?? 0;
  const spacerBottomHeight =
    lastVirtualRow === undefined
      ? totalRowsHeight
      : totalRowsHeight - lastVirtualRow.end;

  return (
    <SecondaryPanelSelectionActions onSelectionAddToChat={onSelectionAddToChat}>
      <div className="flex min-h-0 flex-auto flex-col bg-surface-raised px-4 py-4">
        <div
          ref={scrollRef}
          className="persistent-scrollbar min-h-0 overflow-auto overscroll-contain rounded-md border border-border bg-background"
        >
          <table
            className="min-w-full table-fixed border-separate border-spacing-0 font-mono text-xs leading-5"
            aria-label={`${file.name} CSV preview`}
            style={{ width: tableWidth }}
          >
            <colgroup>
              <col className="w-12" />
              {columns.map((column) => (
                <col
                  key={column.index}
                  style={{ width: `${columnWidth}rem` }}
                />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 top-0 z-30 w-12 min-w-12 border-b border-r border-border bg-surface-recessed-solid px-2 py-1 text-right font-medium text-muted-foreground"
                >
                  #
                </th>
                {columns.map((column) => (
                  <th
                    key={column.index}
                    scope="col"
                    className="sticky top-0 z-20 border-b border-r border-border bg-surface-recessed-solid px-2 py-1 text-left font-medium text-foreground"
                    title={column.label}
                  >
                    <span className="block max-w-full truncate">
                      {column.label || `Column ${column.index + 1}`}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {spacerTopHeight > 0 ? (
                <tr aria-hidden style={{ height: spacerTopHeight }}>
                  <td colSpan={columns.length + 1} className="p-0" />
                </tr>
              ) : null}
              {virtualRows.map((virtualRow) => {
                const rowIndex = virtualRow.index;
                const row = bodyRows[rowIndex] ?? [];
                return (
                  <tr
                    key={virtualRow.key}
                    data-index={rowIndex}
                    ref={measureRowElement}
                  >
                    <th
                      scope="row"
                      className="sticky left-0 z-10 w-12 min-w-12 border-b border-r border-border bg-surface-recessed-solid px-2 py-1 text-right font-medium text-muted-foreground"
                    >
                      {rowIndex + 2}
                    </th>
                    {columns.map((column) => {
                      const cell = row[column.index] ?? "";
                      return (
                        <td
                          key={column.index}
                          className="overflow-hidden border-b border-r border-border px-2 py-1 align-top text-foreground"
                          title={cell}
                        >
                          <span className="block max-w-full truncate max-md:break-words max-md:whitespace-normal">
                            {cell}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {spacerBottomHeight > 0 ? (
                <tr aria-hidden style={{ height: spacerBottomHeight }}>
                  <td colSpan={columns.length + 1} className="p-0" />
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {truncationNote === null ? null : (
          <p className="mt-2 shrink-0 text-xs leading-5 text-muted-foreground">
            {truncationNote}
          </p>
        )}
      </div>
    </SecondaryPanelSelectionActions>
  );
}

function FilePreviewImage({ url, alt }: FilePreviewImageProps) {
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const imageTabLightbox = useImageTabLightbox();

  useLayoutEffect(() => {
    if (imageTabLightbox?.isOpen) {
      imageTabLightbox.update({ alt, src: url });
    }
  }, [alt, imageTabLightbox, url]);

  return (
    <div className="pt-4">
      <button
        type="button"
        className="block w-full cursor-zoom-in"
        aria-label={`Open ${alt} in full screen preview`}
        onClick={() => {
          if (imageTabLightbox) {
            imageTabLightbox.open({ alt, src: url });
            return;
          }
          setIsLightboxOpen(true);
        }}
      >
        <img src={url} alt={alt} className="mx-auto block h-auto max-w-full" />
      </button>
      {imageTabLightbox === null ? (
        <ImageLightbox
          title={alt}
          imageSrc={isLightboxOpen ? url : null}
          imageAlt={alt}
          onClose={() => setIsLightboxOpen(false)}
        />
      ) : null}
    </div>
  );
}

function FilePreviewVideo({ url, title }: FilePreviewVideoProps) {
  return (
    <div className="pt-4">
      <video
        src={url}
        title={title}
        className="block max-h-[34rem] w-full bg-black"
        controls
        preload="metadata"
      />
    </div>
  );
}

function FilePreviewIcon({ loading }: { loading: boolean }) {
  const [showLoading, setShowLoading] = useState(false);
  if (!loading && showLoading) {
    setShowLoading(false);
  }
  useEffect(() => {
    if (!loading) return;
    const timeout = window.setTimeout(
      () => setShowLoading(true),
      IFRAME_LOADING_INDICATOR_DELAY_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [loading]);
  const spinning = loading && showLoading;
  return (
    <span
      className={cn(
        "flex items-center justify-center text-subtle-foreground",
        COARSE_POINTER_COMPACT_ICON_SIZE_SHRINK_CLASS,
      )}
    >
      <Icon
        name={spinning ? "Spinner" : "File"}
        className={cn(
          "size-full",
          spinning && "animate-spin motion-reduce:animate-none",
        )}
        aria-hidden
      />
      {spinning ? (
        <span role="status" className="sr-only">
          Loading preview…
        </span>
      ) : null}
    </span>
  );
}

function IframeFilePreview({
  sandbox,
  title,
  url,
  loadState,
  onLoadStateChange,
}: IframeFilePreviewTarget & {
  loadState: IframeLoadState;
  onLoadStateChange: (state: IframeLoadState) => void;
}) {
  if (loadState === "error") {
    return (
      <div className="min-h-0 flex-1 overflow-hidden">
        <FilePreviewMessage
          message="Failed to load HTML preview."
          role="alert"
        />
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <iframe
        title={title}
        src={url}
        sandbox={sandbox}
        style={HTML_FILE_PREVIEW_IFRAME_STYLE}
        onLoad={() => onLoadStateChange("loaded")}
        onError={() => onLoadStateChange("error")}
      />
    </div>
  );
}

function UnsupportedFilePreview({ file }: UnsupportedFilePreviewProps) {
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-12 text-center">
      <div className="flex size-12 items-center justify-center rounded-lg bg-surface-raised text-muted-foreground">
        <Icon name="File" className="size-6" aria-hidden />
      </div>
      <div className="flex max-w-full min-w-0 flex-col gap-1">
        <p className="truncate text-sm font-medium text-foreground">
          {file.name}
        </p>
        <p className="text-xs text-muted-foreground">
          {`${file.mimeType} · ${formatByteSize(file.sizeBytes)}`}
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        {file.reason === "too-large"
          ? "This file is too large to preview."
          : "This file type can't be previewed."}
      </p>
      <Button asChild variant="outline" size="sm">
        <a
          href={file.url}
          download={file.name}
          onClick={(event) => {
            event.preventDefault();
            void saveFile({ url: file.url, fileName: file.name });
          }}
        >
          <Icon name="Download" aria-hidden />
          Download
        </a>
      </Button>
    </div>
  );
}

function FilePreviewMessage({ message, role }: FilePreviewMessageProps) {
  return (
    <EmptyStatePanel role={role} className="mx-4 mt-4 rounded-lg">
      {message}
    </EmptyStatePanel>
  );
}

function FilePreviewCode({
  file,
  findLine,
  lineOverflowMode,
  lineRange,
  onSelectionAddToChat,
  path,
}: FilePreviewCodeProps) {
  const highlightedLines = useMemo(
    () =>
      findLine !== null
        ? { start: findLine, end: findLine }
        : lineRange === null
          ? null
          : { start: lineRange.startLineNumber, end: lineRange.endLineNumber },
    [findLine, lineRange],
  );
  return (
    <SourceCodeHost
      content={file.contents}
      path={path}
      cacheKey={file.cacheKey ?? file.name}
      overflow={lineOverflowMode}
      highlightedLines={highlightedLines}
      scrollToHighlightedLines
      onSelectionAddToChat={onSelectionAddToChat}
    />
  );
}
