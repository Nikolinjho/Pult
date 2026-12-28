import { useState, type ReactNode } from "react";
import {
  withThreadStorageSource,
  type ThreadStorageFile,
  type ThreadStorageFileRef,
} from "./info/thread-storage-tree";
import { DetailCard } from "@/components/ui/detail-card.js";
import { ThreadStorageSection } from "./info/ThreadStorageSection";
import { useThreadStorageBrowser } from "./useThreadStorageBrowser";
import { StoryCard, StoryRow } from "../../../.ladle/story-card";

export default {
  title: "right-panel/Thread storage",
};

function PanelStage({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-[360px] w-full max-w-[460px] min-w-0 flex-col overflow-hidden rounded-md border border-border bg-background px-4 py-3">
      <DetailCard className="h-full min-h-0 flex-1 rounded-none border-0 bg-transparent px-0 py-0">
        {children}
      </DetailCard>
    </div>
  );
}

function makeFiles(...paths: string[]) {
  return paths.map((path) => ({
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
  }));
}

const FILES = withThreadStorageSource(
  makeFiles(
    "notes/current-work.md",
    "notes/archive/2026-09.md",
    "plans/kickoff.md",
    "qa/screenshots/after/info-panel.png",
    "qa/screenshots/after/info-panel-dark.png",
    "reports/status.md",
    "handoff.md",
  ),
  "storage",
);

const PERSONAL_WORKSPACE_FILES: ThreadStorageFile[] = [
  ...withThreadStorageSource(
    makeFiles("Attachments/sample-a.png", "Attachments/sample-b.png"),
    "storage",
  ),
  ...withThreadStorageSource(
    makeFiles(
      "comparison.html",
      "comparison.jpg",
      "details.jpg",
      "gallery.html",
      "option-1.jpg",
      "option-2.jpg",
      "option-3.jpg",
    ),
    "workspace",
  ),
];

function InteractiveRow({
  files,
  filesError,
}: {
  files: readonly ThreadStorageFile[];
  filesError?: Error | null;
}) {
  const [selectedFile, setSelectedFile] = useState<ThreadStorageFileRef | null>(
    null,
  );
  const controller = useThreadStorageBrowser({
    files,
    onSelectFile: setSelectedFile,
    selectedFile,
    threadId: "thr_story",
  });
  return (
    <ThreadStorageSection
      controller={controller}
      filesError={filesError ?? null}
    />
  );
}

export function Overview() {
  return (
    <StoryCard>
      <StoryRow
        label="default"
        hint="Folders collapse by default; click a folder to expand it and a file to select it"
      >
        <PanelStage>
          <InteractiveRow files={FILES} />
        </PanelStage>
      </StoryRow>
      <StoryRow
        label="personal workspace"
        hint="Prompt attachments start open and files saved by the agent follow them"
      >
        <PanelStage>
          <InteractiveRow files={PERSONAL_WORKSPACE_FILES} />
        </PanelStage>
      </StoryRow>
      <StoryRow
        label="partial error"
        hint="One of the two file lists failed; the loaded files stay"
      >
        <PanelStage>
          <InteractiveRow
            files={PERSONAL_WORKSPACE_FILES.slice(0, 2)}
            filesError={new Error("Failed to load file list.")}
          />
        </PanelStage>
      </StoryRow>
      <StoryRow label="error" hint="File-list request failed">
        <PanelStage>
          <InteractiveRow
            files={[]}
            filesError={new Error("Failed to load file list.")}
          />
        </PanelStage>
      </StoryRow>
      <StoryRow label="empty" hint="Thread has no storage files yet">
        <PanelStage>
          <InteractiveRow files={[]} />
        </PanelStage>
      </StoryRow>
    </StoryCard>
  );
}
