import { useCallback, useMemo, useState } from "react";
import { gitFileTarget } from "../file-target.js";
import type { DiffPresentation } from "@pult/shared-ui/git-diff/renderers";
import type { RequestDiffFileContents } from "@pult/shared-ui/git-diff/card-body";
import {
  type DiffFileFilters,
  filterDiffFiles,
} from "@pult/shared-ui/git-diff/file-filters";
import { DiffFilesView } from "@pult/shared-ui/git-diff/files-view";
import type {
  DiffFileEntry,
  DiffPatchEntry,
  WorkspaceDiffTarget,
} from "../../contract.js";
import {
  useDiffPatchStates,
  useDiffViewedRevisions,
  useSetDiffFileViewed,
} from "./diff-data.js";

const NO_REQUESTED_PATHS: readonly string[] = [];

interface DiffFilesPanelProps {
  environmentId: string;
  target: WorkspaceDiffTarget;
  diffIdentity: string;
  files: readonly DiffFileEntry[];
  fileFilter: string;
  onFileFilterChange: (value: string) => void;
  filters: DiffFileFilters;
  initialPatches: readonly DiffPatchEntry[];
  presentation: DiffPresentation;
  ignoreWhitespace: boolean;
  isPlaceholder: boolean;
  isLive: boolean;
  filePathRoot?: string | null;
  scrollToPath?: string | null;
  onScrolledToPath?: () => void;
  onOpenFileInEditor?: (path: string) => void;
  onOpenFilePreview?: (path: string) => void;
  onRequestFileContents?: RequestDiffFileContents;
}

export function DiffFilesPanel({
  environmentId,
  target,
  diffIdentity,
  files,
  fileFilter,
  onFileFilterChange,
  filters,
  initialPatches,
  presentation,
  ignoreWhitespace,
  isPlaceholder,
  isLive,
  filePathRoot,
  scrollToPath,
  onScrolledToPath,
  onOpenFileInEditor,
  onOpenFilePreview,
  onRequestFileContents,
}: DiffFilesPanelProps) {
  const [requestedPaths, setRequestedPaths] =
    useState<readonly string[]>(NO_REQUESTED_PATHS);
  const paths = useMemo(() => files.map((file) => file.path), [files]);
  const { viewedRevisionByPath, isLoaded: isViewedLoaded } =
    useDiffViewedRevisions({ environmentId, target, paths, enabled: isLive });
  const setViewed = useSetDiffFileViewed({ environmentId, target, paths });
  const visibleFiles = useMemo(
    () => filterDiffFiles(files, fileFilter, filters, viewedRevisionByPath),
    [files, fileFilter, filters, viewedRevisionByPath],
  );
  const patches = useDiffPatchStates({
    environmentId,
    target,
    ignoreWhitespace,
    files,
    initialPatches,
    requestedPaths,
    enabled: isLive,
  });
  const openFileTarget = useCallback(
    (path: string) => gitFileTarget(environmentId, path),
    [environmentId],
  );

  return (
    <DiffFilesView
      files={files}
      visibleFiles={visibleFiles}
      diffIdentity={diffIdentity}
      fileFilter={fileFilter}
      onFileFilterChange={onFileFilterChange}
      viewedRevisionByPath={viewedRevisionByPath}
      isViewedLoaded={isViewedLoaded}
      onViewedChange={setViewed}
      patches={patches}
      onRequestedPathsChange={setRequestedPaths}
      presentation={presentation}
      ignoreWhitespace={ignoreWhitespace}
      isPlaceholder={isPlaceholder}
      filePathRoot={filePathRoot}
      scrollToPath={scrollToPath}
      onScrolledToPath={onScrolledToPath}
      openFileTarget={openFileTarget}
      onOpenFileInEditor={onOpenFileInEditor}
      onOpenFilePreview={onOpenFilePreview}
      onRequestFileContents={onRequestFileContents}
    />
  );
}
