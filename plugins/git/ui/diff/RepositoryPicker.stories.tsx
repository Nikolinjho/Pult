import { useState } from "react";
import type { ThreadRepository } from "../../contract.js";
import { RepositoryPicker } from "./RepositoryPicker.js";

export default {
  title: "plugins/Git/Repository picker",
};

function repository(
  path: string,
  overrides: Partial<ThreadRepository> = {},
): ThreadRepository {
  return {
    id: `repo:${path}`,
    path,
    name: path.split("/").at(-1) ?? path,
    projectId: "proj_orbit",
    projectName: "Orbit",
    hostId: "host_local",
    environmentId: "env_orbit",
    isWorktree: false,
    lastTouchedAt: 10,
    branchName: null,
    origin: { kind: "thread" },
    ...overrides,
  };
}

const ORBIT = repository("/work/orbit");

const ATLAS_CHILD = repository("/work/worktrees/atlas-search", {
  projectId: "proj_atlas",
  projectName: "Atlas",
  environmentId: "env_atlas_search",
  isWorktree: true,
  branchName: "feature/search",
  origin: {
    kind: "child",
    threads: [{ id: "thr_atlas_search", title: "Add search to Atlas" }],
  },
});

const NOTES_CHILD = repository("/work/worktrees/notes-sync", {
  projectId: "proj_notes",
  projectName: "notes",
  environmentId: "env_notes_sync",
  isWorktree: true,
  branchName: "fix/sync-conflicts",
  origin: {
    kind: "child",
    threads: [
      { id: "thr_notes_sync", title: "Resolve sync conflicts" },
      { id: "thr_notes_review", title: "Review sync fix" },
    ],
  },
});

const ORBIT_CHILD = repository("/work/worktrees/orbit-docs", {
  environmentId: "env_orbit_docs",
  isWorktree: true,
  branchName: "docs/launch-guide",
  origin: {
    kind: "child",
    threads: [{ id: "thr_orbit_docs", title: null }],
  },
});

function Stage({
  initial,
  repositories,
}: {
  initial: ThreadRepository | null;
  repositories: readonly ThreadRepository[];
}) {
  const [selectedPath, setSelectedPath] = useState(initial?.path ?? null);
  const selected =
    repositories.find((entry) => entry.path === selectedPath) ?? null;
  return (
    <div
      className="max-w-full rounded-md border border-border bg-background pb-3"
      style={{ width: 420 }}
    >
      <RepositoryPicker
        repository={selected}
        repositories={repositories}
        onPick={setSelectedPath}
      />
      <div className="px-4 pt-3 text-xs text-muted-foreground">
        Selected: {selected?.path ?? "none"}
      </div>
    </div>
  );
}

export function ParentWithChildThreads() {
  return (
    <div className="p-6">
      <Stage
        initial={ORBIT}
        repositories={[ATLAS_CHILD, ORBIT, NOTES_CHILD, ORBIT_CHILD]}
      />
    </div>
  );
}

export function ChildEntrySelected() {
  return (
    <div className="p-6">
      <Stage
        initial={ATLAS_CHILD}
        repositories={[ORBIT, ATLAS_CHILD, NOTES_CHILD]}
      />
    </div>
  );
}

export function NonGitParentWithChildThreads() {
  return (
    <div className="p-6">
      <Stage initial={ATLAS_CHILD} repositories={[ATLAS_CHILD, NOTES_CHILD]} />
    </div>
  );
}

export function OnlyThisThread() {
  return (
    <div className="p-6">
      <Stage
        initial={ORBIT}
        repositories={[
          ORBIT,
          repository("/work/atlas", { projectName: "Atlas" }),
        ]}
      />
    </div>
  );
}
