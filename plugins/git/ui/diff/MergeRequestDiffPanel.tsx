import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import type {
  InternalDoNotUseMergeRequestDiff as MergeRequestDiff,
  InternalDoNotUseMergeRequestDiffFile as MergeRequestDiffFile,
  InternalDoNotUseThreadMergeRequest as ThreadMergeRequest,
} from "@pult/plugin-sdk";
import { Button } from "@pult/shared-ui/button";
import { EmptyStatePanel } from "@pult/shared-ui/empty-state";
import {
  createDiffStateStore,
  useDiffState,
} from "@pult/shared-ui/git-diff/files-store";
import { filterDiffFilesByPath } from "@pult/shared-ui/git-diff/file-filters";
import { buildFilePatch } from "@pult/shared-ui/git-diff/file-patch";
import {
  DiffFilesView,
  useDiffLanguage,
} from "@pult/shared-ui/git-diff/files-view";
import type {
  DiffFilesViewEntry,
  DiffPatchState,
  DiffPatchStates,
} from "@pult/shared-ui/git-diff/files-view-types";
import type { DiffPresentation } from "@pult/shared-ui/git-diff/renderers";
import { Skeleton } from "@pult/shared-ui/skeleton";
import {
  useMergeRequestDiff,
  useSetMergeRequestViewed,
} from "../merge-requests.js";
import { DiffReviewProvider } from "./review/diff-review-context.js";

interface MergeRequestFileEntry extends DiffFilesViewEntry {
  file: MergeRequestDiffFile;
}

const fileFilters = createDiffStateStore("");
const EMPTY_OVERRIDES: ReadonlyMap<string, boolean> = new Map();
const IGNORE_PATCH_REQUEST = () => {};

function fileEntry(file: MergeRequestDiffFile): MergeRequestFileEntry {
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

function errorText(error: unknown, ru: boolean): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : ru
      ? "Что-то пошло не так"
      : "Something went wrong";
}

export function MergeRequestDiffFiles({
  diffIdentity,
  diff,
  presentation,
  pending,
  onMark,
}: {
  diffIdentity: string;
  diff: MergeRequestDiff;
  presentation: DiffPresentation;
  pending: boolean;
  onMark: (paths: string[], viewed: boolean) => void;
}) {
  const ru = useDiffLanguage() === "ru";
  const [fileFilter, setFileFilter] = useDiffState(fileFilters, diffIdentity);
  const [optimistic, setOptimistic] = useState<{
    source: MergeRequestDiff;
    viewed: ReadonlyMap<string, boolean>;
  }>({ source: diff, viewed: EMPTY_OVERRIDES });
  const overrides =
    optimistic.source === diff ? optimistic.viewed : EMPTY_OVERRIDES;
  const files = useMemo(
    () =>
      diff.files.map((file) => {
        const viewed = overrides.get(file.path) ?? file.viewed;
        return fileEntry({
          ...file,
          viewed,
          changedSinceViewed: viewed ? false : file.changedSinceViewed,
        });
      }),
    [diff.files, overrides],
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
          current.source === diff ? current.viewed : EMPTY_OVERRIDES,
        );
        for (const path of paths) next.set(path, viewed);
        return { source: diff, viewed: next };
      });
      onMark(paths, viewed);
    },
    [diff, onMark],
  );
  const markOne = useCallback(
    (entry: MergeRequestFileEntry, viewed: boolean) =>
      mark([entry.path], viewed),
    [mark],
  );
  const unviewed = files
    .filter((entry) => !entry.file.viewed)
    .map((entry) => entry.path);
  if (diff.files.length === 0) {
    return (
      <EmptyStatePanel className="m-4 rounded-lg" role="status">
        {ru ? "Нет изменённых файлов." : "No changed files."}
      </EmptyStatePanel>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <span className="text-xs text-muted-foreground">
          {diff.complete
            ? ru
              ? "Изменения из GitLab"
              : "Changes from GitLab"
            : ru
              ? "Показаны только первые файлы с изменениями."
              : "Only the first files of this diff are shown."}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto"
          disabled={pending || unviewed.length === 0}
          onClick={() => mark(unviewed, true)}
        >
          {ru ? "Отметить все как просмотренные" : "Mark all viewed"}
        </Button>
      </div>
      <DiffFilesView
        key={diffIdentity}
        files={files}
        visibleFiles={visibleFiles}
        diffIdentity={diffIdentity}
        fileFilter={fileFilter}
        onFileFilterChange={setFileFilter}
        viewedRevisionByPath={viewedRevisionByPath}
        isViewedLoaded={!pending}
        onViewedChange={markOne}
        patches={patches}
        presentation={presentation}
        ignoreWhitespace={false}
        isPlaceholder={false}
        renderFileHeaderExtras={(entry) =>
          entry.file.changedSinceViewed ? (
            <span className="inline-flex items-center rounded-full border border-border px-1.5 text-xs leading-5 text-warning-text">
              {ru ? "Изменён после просмотра" : "Changed since viewed"}
            </span>
          ) : null
        }
      />
    </div>
  );
}

export function MergeRequestDiffPanel({
  threadId,
  providerId,
  mergeRequest,
  presentation,
  isLive,
}: {
  threadId: string;
  providerId: string;
  mergeRequest: ThreadMergeRequest;
  presentation: DiffPresentation;
  isLive: boolean;
}) {
  const ru = useDiffLanguage() === "ru";
  const diff = useMergeRequestDiff(providerId, mergeRequest.key, isLive);
  const setViewed = useSetMergeRequestViewed(providerId);
  const mark = useCallback(
    (paths: string[], viewed: boolean) => {
      setViewed
        .mutate({ key: mergeRequest.key, paths, viewed })
        .catch((error: unknown) =>
          toast.error(
            ru
              ? "Не удалось сохранить отметку о просмотре"
              : "Couldn't save Viewed",
            {
              description: errorText(error, ru),
            },
          ),
        );
    },
    [mergeRequest.key, setViewed, ru],
  );
  if (diff.data === undefined) {
    if (diff.error !== null) {
      return (
        <EmptyStatePanel className="m-4 rounded-lg" role="status">
          <div className="flex flex-col items-center gap-3 text-center">
            <span>{errorText(diff.error, ru)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void diff.refetch()}
            >
              {ru ? "Повторить" : "Retry"}
            </Button>
          </div>
        </EmptyStatePanel>
      );
    }
    return (
      <div className="space-y-2 p-4" aria-busy="true">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  return (
    <DiffReviewProvider
      threadId={threadId}
      mergeRequestUrl={mergeRequest.webUrl}
    >
      <MergeRequestDiffFiles
        diffIdentity={JSON.stringify([
          threadId,
          mergeRequest.key,
          diff.data.headSha,
        ])}
        diff={diff.data}
        presentation={presentation}
        pending={setViewed.isPending}
        onMark={mark}
      />
    </DiffReviewProvider>
  );
}
