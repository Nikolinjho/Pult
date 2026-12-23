import { DiffLoadingSkeleton } from "@pult/shared-ui/diff-loading-skeleton";
import { isNonImeKey } from "@pult/shared-ui/lib/ime-keyboard";
import { useCallback, useMemo, useRef, type CSSProperties } from "react";
import type {
  DiffLineAnnotation,
  FileDiffOptions,
  SelectedLineRange,
} from "@pierre/diffs";
import type {
  ExperimentalDiffLineCommentAnchor,
  ExperimentalDiffLineComments,
} from "@pult/plugin-sdk";
import { FileDiff as DiffView } from "@pierre/diffs/react";
import { PierreDiffQuote } from "@/components/git-diff/PierreDiffQuote.js";
import { usePierreLineSelectionActions } from "@/components/git-diff/PierreLineSelectionActions.js";
import { PierreWorkerPoolBoundary } from "@/lib/pierre-worker-pool-boundary";
import { useRequirePierreWorkerPool } from "@/lib/pierre-worker-pool-gate";
import { usePierreStrictModeRecoveryOptions } from "@/lib/pierre-strict-mode-recovery";
import {
  buildFileDiffPatchText,
  buildDiffDomSelectionText,
  buildDiffLineCommentRequest,
  buildDiffLineSelectionText,
} from "@pult/shared-ui/git-diff/patch-text";
import { enrichGitDiffFileForContext } from "@pult/shared-ui/git-diff/parsing";
import { useResolvedCodeThemePair } from "@/lib/code-theme";
import {
  useCodeFontMetrics,
  type CodeFontMetrics,
} from "@/lib/appearance/appearance-preferences";
import {
  pluralLabel,
  useLanguage,
  useTranslate,
  type Translate,
} from "@/lib/i18n";
import { usePreferredTheme } from "@/hooks/useTheme";
import { cn } from "@pult/shared-ui/lib/utils";
import type { PultDiffProps } from "./code-rendering";

function diffViewStyle(metrics: CodeFontMetrics): CSSProperties {
  return {
    "--diffs-font-size": `${metrics.fontSizePx}px`,
    "--diffs-line-height": `${metrics.lineHeightPx}px`,
  } as CSSProperties;
}

const DIFF_LAYOUT_CSS = `
[data-code]{scrollbar-gutter:auto}
[data-separator][data-expand-index] [data-separator-wrapper] {
  grid-template: auto / max-content minmax(0,1fr);
}
[data-separator][data-expand-index] [data-separator-wrapper][data-separator-multi-button] {
  grid-template: auto / max-content max-content minmax(0,1fr);
}
[data-separator][data-expand-index] [data-separator-wrapper] > [data-expand-button],
[data-separator][data-expand-index] [data-separator-wrapper] > [data-separator-content] {
  grid-area:auto;
}
[data-expand-button][data-context-label] {padding-inline:0.6ch}
[data-expand-button][data-context-label] [data-icon] {display:none}
[data-expand-button][data-context-label]::after {content:attr(data-context-label);white-space:nowrap}
[data-expand-button]:focus-visible {outline:2px solid currentColor;outline-offset:-2px}
`;

const DEFAULT_DIFF_EXPANSION_LINE_COUNT = 30;

const UNMODIFIED_LINES_TEXT = /^(\d+) unmodified lines?$/u;

function translateHunkSeparators(node: HTMLElement) {
  for (const label of node.shadowRoot?.querySelectorAll(
    "[data-unmodified-lines]",
  ) ?? []) {
    const count = UNMODIFIED_LINES_TEXT.exec(label.textContent ?? "")?.[1];
    if (count === undefined) continue;
    label.textContent = pluralLabel("ru", Number(count), {
      en: ["{count} unmodified line", "{count} unmodified lines"],
      ru: [
        "{count} строка без изменений",
        "{count} строки без изменений",
        "{count} строк без изменений",
      ],
    });
  }
}

function labelContextButtons(node: HTMLElement, t: Translate) {
  const buttons = node.shadowRoot?.querySelectorAll<HTMLElement>(
    "[data-expand-index] [data-expand-button]:not([data-expand-all-button]):not([data-context-label])",
  );
  for (const button of buttons ?? []) {
    const above = button.hasAttribute("data-expand-down");
    const below = button.hasAttribute("data-expand-up");
    button.dataset.contextLabel = above
      ? t("↑ Above")
      : below
        ? t("↓ Below")
        : t("↕ Show");
    button.setAttribute(
      "aria-label",
      above
        ? t("Show lines above")
        : below
          ? t("Show lines below")
          : t("Show hidden lines"),
    );
    button.tabIndex = 0;
    button.onkeydown = (event) => {
      if (!isNonImeKey(event, "Enter") && event.key !== " ") return;
      event.preventDefault();
      button.click();
    };
  }
}

type LineCommentAnnotation =
  DiffLineAnnotation<ExperimentalDiffLineCommentAnchor>;

function toLineCommentAnnotations(
  lineComments: ExperimentalDiffLineComments | undefined,
): LineCommentAnnotation[] | undefined {
  return lineComments?.anchors.map((anchor) => ({
    side: anchor.side === "old" ? "deletions" : "additions",
    lineNumber: anchor.line,
    metadata: anchor,
  }));
}

function PultDiff({
  file,
  patchText,
  fullFileContents,
  view,
  overflow,
  showLineNumbers,
  className,
  onSelectionAddToChat,
  lineComments,
}: PultDiffProps) {
  const codeFontMetrics = useCodeFontMetrics();
  const viewStyle = useMemo(
    () => diffViewStyle(codeFontMetrics),
    [codeFontMetrics],
  );
  const oldPath = fullFileContents?.old.path;
  const oldContent = fullFileContents?.old.content;
  const newPath = fullFileContents?.new.path;
  const newContent = fullFileContents?.new.content;
  const resolvedFile = useMemo(() => {
    if (
      oldPath === undefined ||
      oldContent === undefined ||
      newPath === undefined ||
      newContent === undefined
    ) {
      return file;
    }
    return enrichGitDiffFileForContext({
      fileDiff: file,
      oldFile: { name: oldPath, contents: oldContent },
      newFile: { name: newPath, contents: newContent },
      patchText: patchText ?? buildFileDiffPatchText(file),
    });
  }, [file, newContent, newPath, oldContent, oldPath, patchText]);
  const expansionLineCount =
    resolvedFile !== file && resolvedFile.isPartial === false
      ? DEFAULT_DIFF_EXPANSION_LINE_COUNT
      : undefined;
  const containerRef = useRef<HTMLDivElement>(null);
  const codeTheme = useResolvedCodeThemePair();
  const themeType = usePreferredTheme();
  const buildSelectionText = useCallback(
    (range: SelectedLineRange) =>
      buildDiffLineSelectionText({
        displayStyle: view,
        fileDiff: resolvedFile,
        range,
      }),
    [resolvedFile, view],
  );
  const buildFallbackSelectionText = useCallback(
    ({
      containerElement,
    }: {
      containerElement: HTMLElement | null;
      range: SelectedLineRange;
    }) =>
      buildDiffDomSelectionText({ containerElement, fileDiff: resolvedFile }),
    [resolvedFile],
  );
  const language = useLanguage();
  const t = useTranslate();
  const requestLineComment = lineComments?.onRequest;
  const handleCommentRequest = useMemo(
    () =>
      requestLineComment === undefined
        ? undefined
        : (range: SelectedLineRange) => {
            const request = buildDiffLineCommentRequest({
              displayStyle: view,
              fileDiff: resolvedFile,
              range,
            });
            if (request !== null) {
              requestLineComment(request);
            }
          },
    [requestLineComment, resolvedFile, view],
  );
  const lineAnnotations = useMemo(
    () => toLineCommentAnnotations(lineComments),
    [lineComments],
  );
  const renderLineComment = lineComments?.render;
  const renderAnnotation = useMemo(
    () =>
      renderLineComment === undefined
        ? undefined
        : (annotation: LineCommentAnnotation) =>
            renderLineComment(annotation.metadata),
    [renderLineComment],
  );
  const hasLineActions =
    onSelectionAddToChat !== undefined || handleCommentRequest !== undefined;
  const lineSelectionActions = usePierreLineSelectionActions({
    buildFallbackSelectionText,
    buildSelectionText,
    containerRef,
    enabled: hasLineActions,
    onSelectionAddToChat,
    onCommentRequest: handleCommentRequest,
  });
  const baseOptions = useMemo<
    FileDiffOptions<ExperimentalDiffLineCommentAnchor>
  >(
    () => ({
      diffStyle: view,
      overflow,
      disableLineNumbers: !showLineNumbers,
      disableFileHeader: true,
      ...(expansionLineCount === undefined ? {} : { expansionLineCount }),
      onPostRender: (node: HTMLElement) => {
        if (language === "ru") translateHunkSeparators(node);
        if (expansionLineCount !== undefined) labelContextButtons(node, t);
      },
      themeType,
      theme: codeTheme,
      enableGutterUtility: hasLineActions,
      enableLineSelection: hasLineActions,
      lineHoverHighlight: hasLineActions ? "number" : "disabled",
      onGutterUtilityClick: hasLineActions
        ? lineSelectionActions.onGutterUtilityClick
        : undefined,
      onLineSelectionChange: lineSelectionActions.onLineSelectionChange,
      onLineSelectionEnd: lineSelectionActions.onLineSelectionEnd,
      onLineSelectionStart: lineSelectionActions.onLineSelectionStart,
      unsafeCSS: DIFF_LAYOUT_CSS,
    }),
    [
      codeTheme,
      expansionLineCount,
      hasLineActions,
      language,
      lineSelectionActions.onGutterUtilityClick,
      lineSelectionActions.onLineSelectionChange,
      lineSelectionActions.onLineSelectionEnd,
      lineSelectionActions.onLineSelectionStart,
      overflow,
      showLineNumbers,
      t,
      themeType,
      view,
    ],
  );
  const options = usePierreStrictModeRecoveryOptions(baseOptions);
  const isWorkerPoolReady = useRequirePierreWorkerPool();
  if (!isWorkerPoolReady) {
    return <DiffLoadingSkeleton />;
  }
  return (
    <div
      ref={containerRef}
      className={cn("overflow-x-auto", className)}
      onPointerDownCapture={lineSelectionActions.onPointerDownCapture}
      onPointerMoveCapture={lineSelectionActions.onPointerMoveCapture}
      onPointerUpCapture={lineSelectionActions.onPointerUpCapture}
    >
      <div className="relative w-full max-w-full" style={viewStyle}>
        <PierreWorkerPoolBoundary>
          <DiffView
            fileDiff={resolvedFile}
            options={options}
            selectedLines={lineSelectionActions.selectedRange}
            lineAnnotations={lineAnnotations}
            renderAnnotation={renderAnnotation}
          />
        </PierreWorkerPoolBoundary>
        {lineComments?.anchors.map((anchor) =>
          anchor.experimental_quote ? (
            <PierreDiffQuote
              key={anchor.id}
              file={resolvedFile}
              anchor={anchor}
            />
          ) : null,
        )}
      </div>
      {lineSelectionActions.menu}
    </div>
  );
}

export default PultDiff;
