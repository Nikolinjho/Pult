import { useMemo, useState } from "react";
import { getRenderablePatchText } from "@pult/client-core";
import type { TimelineFileChange } from "@pult/server-contract";
import { DiffLanguageContext } from "@pult/shared-ui/git-diff/diff-language";
import { DiffFileCard } from "@pult/shared-ui/git-diff/file-card";
import type { DiffFilesViewEntry } from "@pult/shared-ui/git-diff/files-view-types";
import type { GitDiffFileChangeKind } from "@pult/shared-ui/git-diff/parsing";
import { cn } from "@pult/shared-ui/lib/utils";
import { CoreGitDiffRendererProvider } from "@/components/git-diff/CoreGitDiffRendererProvider";
import { getDetailScrollMaxHeightClass } from "@/components/ui/detail-scroll-size.js";
import { useCodeOverflowDefault } from "@/lib/appearance/appearance-preferences";
import { useLanguage } from "@/lib/i18n";
import {
  APPROVAL_FILE_CHANGES_CLASS,
  ApprovalFileChangeKind,
  ApprovalFileChangeRow,
  ApprovalFileChangesTotal,
} from "./ApprovalFileChangeSummary";

const INITIALLY_OPEN_FILE_COUNT = 3;
const INITIALLY_OPEN_LINE_LIMIT = 400;

export interface ApprovalFileChangesProps {
  changes: readonly TimelineFileChange[];
}

interface ApprovalFileCardProps {
  change: TimelineFileChange;
  initiallyOpen: boolean;
}

function changeKind(change: TimelineFileChange): GitDiffFileChangeKind {
  if (change.movePath !== null) return "renamed";
  if (change.kind === "add") return "added";
  if (change.kind === "delete") return "deleted";
  return "modified";
}

function noop(): void {}

function ApprovalFileCard({ change, initiallyOpen }: ApprovalFileCardProps) {
  const overflow = useCodeOverflowDefault();
  const [isCollapsed, setIsCollapsed] = useState(!initiallyOpen);
  const renderable = useMemo(() => getRenderablePatchText(change), [change]);
  const entry = useMemo<DiffFilesViewEntry>(
    () => ({
      path: change.movePath ?? change.path,
      previousPath: change.movePath === null ? null : change.path,
      changeKind: changeKind(change),
      additions: change.diffStats.added,
      deletions: change.diffStats.removed,
      binary: false,
      loadMode: "auto",
      revision: "",
    }),
    [change],
  );
  const presentation = useMemo(
    () => ({
      view: "unified" as const,
      overflow,
      showLineNumbers: renderable?.disableLineNumbers === false,
    }),
    [overflow, renderable],
  );
  if (renderable === null) return <ApprovalFileChangeRow change={change} />;
  return (
    <DiffFileCard
      entry={entry}
      presentation={presentation}
      ignoreWhitespace={false}
      isViewed={false}
      headerExtras={<ApprovalFileChangeKind change={change} />}
      isCollapsed={isCollapsed}
      onToggleCollapsed={() => setIsCollapsed((value) => !value)}
      patchState={{ status: "loaded", patch: renderable.patch }}
      onLoadPatch={noop}
      onRetry={noop}
    />
  );
}

export function ApprovalFileChanges({ changes }: ApprovalFileChangesProps) {
  const language = useLanguage();
  return (
    <DiffLanguageContext.Provider value={language}>
      <CoreGitDiffRendererProvider>
        <div
          data-testid="approval-file-changes"
          className={APPROVAL_FILE_CHANGES_CLASS}
        >
          <ApprovalFileChangesTotal changes={changes} />
          <div
            className={cn(
              getDetailScrollMaxHeightClass("base"),
              "overflow-y-auto overscroll-contain [&>*]:rounded-none [&>*]:border-x-0 [&>*]:border-b-0",
              changes.length === 1
                ? "[&>*]:border-t-0 [&>section>*]:border-t-0"
                : "[&>section:first-child]:border-t-0",
            )}
          >
            {changes.map((change, index) => (
              <ApprovalFileCard
                key={`${change.path}:${index}`}
                change={change}
                initiallyOpen={
                  index < INITIALLY_OPEN_FILE_COUNT &&
                  change.diffStats.added + change.diffStats.removed <=
                    INITIALLY_OPEN_LINE_LIMIT
                }
              />
            ))}
          </div>
        </div>
      </CoreGitDiffRendererProvider>
    </DiffLanguageContext.Provider>
  );
}
