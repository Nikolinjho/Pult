import { useDiffLanguage } from "./diff-language";
import { useMemo, type ReactNode } from "react";
import { DiffStatsTally } from "../ui/diff-stats-tally";
import { FilePathLink } from "../ui/file-path-link";
import { Icon } from "../ui/icon";
import { OpenInEditorButton } from "../ui/open-in-editor-button";
import { TruncateStart } from "../ui/truncate-start";
import { resolveAbsoluteFilePath } from "../../lib/absolute-file-path";
import { formatByteSize } from "../../lib/format-byte-size";
import { cn } from "../../lib/utils";
import { COARSE_POINTER_INLINE_ICON_BUTTON_CLASS } from "../ui/coarse-pointer-sizing";
import { GitDiffCopyButton } from "./renderers";
import type { DiffImageSizeStat } from "./GitDiffCardBody";
import type { GitDiffFileChangeKind } from "./git-diff-parsing";

export interface GitDiffCardHeaderModel {
  label: string;
  path: string;
  openablePath: string | null;
  changeKind: GitDiffFileChangeKind;
  insertions: number;
  deletions: number;
}

interface GitDiffCardHeaderProps {
  model: GitDiffCardHeaderModel;
  previousPath: string | null;
  filePathRoot?: string | null;
  onOpenFileInEditor?: (path: string) => void;
  onOpenFilePreview?: (path: string) => void;
  isCollapsed?: boolean;
  onToggleCollapsed?: () => void;
  hasChanges: boolean;
  statSlot?: ReactNode;
  actionSlot?: ReactNode;
}

interface GitDiffCardImageSizeStatProps {
  stat: DiffImageSizeStat;
}

export function GitDiffCardImageSizeStat({
  stat,
}: GitDiffCardImageSizeStatProps) {
  return (
    <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs tabular-nums">
      {stat.addedBytes !== null ? (
        <span className="text-diff-added">{`+${formatByteSize(stat.addedBytes)}`}</span>
      ) : null}
      {stat.removedBytes !== null ? (
        <span className="text-diff-removed">{`-${formatByteSize(stat.removedBytes)}`}</span>
      ) : null}
    </span>
  );
}

interface GitDiffCardRawToggleProps {
  fileLabel: string;
  isRaw: boolean;
  onToggle: () => void;
}

export function GitDiffCardRawToggle({
  fileLabel,
  isRaw,
  onToggle,
}: GitDiffCardRawToggleProps) {
  const ru = useDiffLanguage() === "ru";
  const label = isRaw
    ? ru
      ? `Показать изображение ${fileLabel}`
      : `Show image preview for ${fileLabel}`
    : ru
      ? `Показать изменения кода SVG для ${fileLabel}`
      : `Show raw SVG diff for ${fileLabel}`;
  return (
    <button
      type="button"
      className={cn(
        "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring aria-pressed:bg-state-active aria-pressed:text-foreground",
        COARSE_POINTER_INLINE_ICON_BUTTON_CLASS,
      )}
      onClick={onToggle}
      aria-label={label}
      aria-pressed={isRaw}
    >
      <Icon name="Code" aria-hidden className="size-3.5" />
    </button>
  );
}

function resolveRenameInfo(
  model: GitDiffCardHeaderModel,
  previousPath: string | null,
): { from: string; to: string } | null {
  if (model.changeKind !== "renamed" && model.changeKind !== "copied") {
    return null;
  }
  if (previousPath && previousPath !== model.path) {
    return { from: previousPath, to: model.path };
  }
  return null;
}

export function GitDiffCardHeader({
  model,
  previousPath,
  filePathRoot,
  onOpenFileInEditor,
  onOpenFilePreview,
  isCollapsed,
  onToggleCollapsed,
  hasChanges,
  statSlot,
  actionSlot,
}: GitDiffCardHeaderProps) {
  const ru = useDiffLanguage() === "ru";
  const isAddedFile = model.changeKind === "added";
  const isDeletedFile = model.changeKind === "deleted";
  const headerInsertions = isDeletedFile ? 0 : model.insertions;
  const headerDeletions = isAddedFile ? 0 : model.deletions;
  const hideEmptyHeaderStats = isAddedFile || isDeletedFile;
  const renameInfo = useMemo(
    () => resolveRenameInfo(model, previousPath),
    [model, previousPath],
  );
  const openablePath = model.openablePath;
  const copyablePath = openablePath
    ? resolveAbsoluteFilePath({ path: openablePath, rootPath: filePathRoot })
    : null;
  const canOpenFile = Boolean(openablePath);
  const supportsCollapse =
    isCollapsed !== undefined && onToggleCollapsed !== undefined;

  return (
    <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 max-md:pointer-coarse:justify-start max-md:pointer-coarse:gap-x-1 max-md:pointer-coarse:gap-y-0">
      <span className="flex min-w-0 grow basis-48 items-center max-md:pointer-coarse:contents">
        {supportsCollapse ? (
          <button
            type="button"
            className={cn(
              "inline-flex w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring max-md:pointer-coarse:size-9 max-md:pointer-coarse:self-start",
              hasChanges
                ? "hover:text-foreground"
                : "cursor-not-allowed opacity-40",
            )}
            onClick={hasChanges ? onToggleCollapsed : undefined}
            disabled={!hasChanges}
            aria-label={
              hasChanges
                ? `${isCollapsed ? (ru ? "Развернуть" : "Expand") : ru ? "Свернуть" : "Collapse"} ${model.label}`
                : ru
                  ? `В ${model.label} нет изменений`
                  : `${model.label} has no changes to expand`
            }
            aria-expanded={hasChanges ? !isCollapsed : undefined}
          >
            <Icon
              name="ChevronRight"
              className={cn(
                "size-3.5 shrink-0 transition-transform duration-150",
                hasChanges && !isCollapsed && "rotate-90",
              )}
            />
          </button>
        ) : null}
        <span className="flex min-w-0 items-center gap-1.5 pl-[1ch] max-md:pointer-coarse:contents">
          <span className="flex min-w-0 items-center gap-1.5 max-md:pointer-coarse:grow max-md:pointer-coarse:basis-[calc(100%-2.75rem)] max-md:pointer-coarse:flex-wrap max-md:pointer-coarse:gap-y-0">
            {renameInfo ? (
              <TruncateStart
                className="min-w-0 font-mono text-xs leading-5 text-muted-foreground max-md:pointer-coarse:w-auto max-md:pointer-coarse:whitespace-normal max-md:pointer-coarse:break-words max-md:pointer-coarse:text-left max-md:pointer-coarse:[direction:ltr]"
                title={renameInfo.from}
              >
                {renameInfo.from}
              </TruncateStart>
            ) : null}
            {renameInfo ? (
              <Icon
                name="ArrowRight"
                aria-hidden="true"
                className="size-3 shrink-0 text-subtle-foreground"
              />
            ) : null}
            <FilePathLink
              path={openablePath ?? model.path}
              displayName={renameInfo ? renameInfo.to : model.label}
              onClick={
                canOpenFile &&
                !isDeletedFile &&
                openablePath &&
                onOpenFilePreview
                  ? () => onOpenFilePreview(openablePath)
                  : undefined
              }
              className="font-mono font-medium text-foreground"
              wrapOnCoarsePointer
            />
          </span>
          {copyablePath ? (
            <GitDiffCopyButton
              text={copyablePath}
              label={
                ru
                  ? `Скопировать путь к ${model.label}`
                  : `Copy path for ${model.label}`
              }
              className={cn(
                "rounded-md hover:bg-state-hover",
                COARSE_POINTER_INLINE_ICON_BUTTON_CLASS,
              )}
            />
          ) : null}
          {canOpenFile &&
          !isDeletedFile &&
          openablePath &&
          onOpenFileInEditor ? (
            <OpenInEditorButton
              onClick={() => onOpenFileInEditor(openablePath)}
              className={COARSE_POINTER_INLINE_ICON_BUTTON_CLASS}
              label={
                ru
                  ? `Открыть ${model.label} в редакторе`
                  : `Open ${model.label} in editor`
              }
            />
          ) : null}
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2 max-md:pointer-coarse:contents">
        {openablePath && onOpenFilePreview && !isDeletedFile ? (
          <button
            type="button"
            className="shrink-0 rounded px-1.5 py-0.5 text-xs font-medium text-foreground hover:bg-state-hover focus-visible:outline-2 focus-visible:outline-ring max-md:pointer-coarse:hidden"
            aria-label={
              ru
                ? `Открыть файл ${model.path} в workspace`
                : `Open file ${model.path} in workspace`
            }
            onClick={() => onOpenFilePreview(openablePath)}
          >
            {ru ? "Открыть файл" : "Open file"}
          </button>
        ) : null}
        {statSlot ?? (
          <DiffStatsTally
            insertions={headerInsertions}
            deletions={headerDeletions}
            hideZero={hideEmptyHeaderStats}
            className="text-xs"
          />
        )}
        {actionSlot}
      </span>
    </div>
  );
}

const GIT_DIFF_CARD_HEADER_WRAPPER_BASE_CLASS =
  "rounded-lg bg-background py-1.5 pl-2 pr-3 text-xs font-medium text-foreground";

interface GitDiffCardHeaderWrapperClassArgs {
  stickyHeader: boolean;
  isBodyHidden: boolean;
  isStuck: boolean;
  showStuckHeaderEdge?: boolean;
}

export function gitDiffCardHeaderWrapperClass({
  stickyHeader,
  isBodyHidden,
  isStuck,
  showStuckHeaderEdge = true,
}: GitDiffCardHeaderWrapperClassArgs): string {
  return cn(
    GIT_DIFF_CARD_HEADER_WRAPPER_BASE_CLASS,
    stickyHeader && "sticky z-30",
    stickyHeader && "top-0",
    !isBodyHidden && "rounded-b-none",
    isStuck && "rounded-t-none",
    isStuck && showStuckHeaderEdge && "shadow-[inset_0_1px_0_var(--border)]",
  );
}
