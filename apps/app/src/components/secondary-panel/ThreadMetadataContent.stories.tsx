import { useState } from "react";
import {
  withThreadStorageSource,
  type ThreadStorageFileRef,
} from "./info/thread-storage-tree";
import {
  ThreadMetadataContent,
  type ThreadMetadataContentProps,
} from "./ThreadMetadataContent";
import { useThreadStorageBrowser } from "./useThreadStorageBrowser";
import {
  PanelStage,
  baseProps,
  makeThread,
} from "./ThreadMetadataContent.fixtures";
import { StoryCard, StoryRow } from "../../../.ladle/story-card";

export default {
  title: "right-panel/Info",
};

function render(overrides: Partial<ThreadMetadataContentProps>) {
  return (
    <PanelStage>
      <ThreadMetadataContent {...baseProps} {...overrides} />
    </PanelStage>
  );
}

const STORAGE_FILES = withThreadStorageSource(
  [
    "Attachments/screenshot-before.png",
    "Attachments/screenshot-after.png",
    "notes/plan.md",
    "qa-log.txt",
  ].map((path) => ({ path, name: path.slice(path.lastIndexOf("/") + 1) })),
  "storage",
);

function WorkInProgressPanel() {
  const [selectedFile, setSelectedFile] = useState<ThreadStorageFileRef | null>(
    null,
  );
  const controller = useThreadStorageBrowser({
    files: STORAGE_FILES,
    onSelectFile: setSelectedFile,
    selectedFile,
    threadId: "thr_story",
  });
  return render({
    storage: { controller, filesError: null },
  });
}

export function Overview() {
  return (
    <StoryCard>
      <StoryRow
        label="standard"
        hint="canonical state — parent + env + worktree path + branch + merge base + clean git status"
      >
        {render({})}
      </StoryRow>
      <StoryRow
        label="work in progress"
        hint="commits ahead of the merge base, uncommitted changes, and thread storage"
      >
        <WorkInProgressPanel />
      </StoryRow>
      <StoryRow
        label="standard, child thread"
        hint="thread.parentThreadId set — selector renders the link form"
      >
        {render({
          thread: makeThread({ parentThreadId: "thr_codex_parent" }),
          parentThreadProjectId: null,
          parentThreadDisplayName: "Codex Parent",
          canAssignToParent: false,
          canTakeOverThread: true,
        })}
      </StoryRow>
      <StoryRow
        label="standard, archived"
        hint="thread.archivedAt set — Archived row + unarchive button render"
      >
        {render({
          thread: makeThread({ archivedAt: 1_700_000_000_000 }),
        })}
      </StoryRow>
      <StoryRow
        label="parent thread"
        hint="parent thread with no environment — environment/branch/merge-base hidden"
      >
        {render({
          thread: makeThread({
            title: "Codex Parent",
            titleFallback: "Codex Parent",
            environmentId: null,
          }),
          environment: null,
        })}
      </StoryRow>
    </StoryCard>
  );
}
