import {
  getEnvironment,
  listPublicProjectWorkspacesOnHost,
  listStoredEventRows,
} from "@pult/db";
import {
  areHostPathsEqual,
  isAbsoluteHostPath,
  isHostPathWithin,
  type PromptInput,
} from "@pult/domain";
import type { ThreadWorkspaceFolder } from "@pult/server-contract";
import type { AppDeps, WorkSessionDeps } from "../../types.js";
import { requirePublicThread } from "../lib/entity-lookup.js";
import { listProjectWorktrees } from "../projects/project-worktrees.js";
import { threadTargetHostId } from "./dispatch-attempt.js";
import { parseStoredEvent } from "./thread-data.js";
import { listThreadTouchedPaths } from "./thread-touched-paths.js";

const EVENT_PAGE_SIZE = 100;

export function matchWorkspaceFolders(
  folders: readonly ThreadWorkspaceFolder[],
  projectIds: ReadonlySet<string>,
  paths: readonly string[],
): ThreadWorkspaceFolder[] {
  const bySpecificity = [...folders].sort(
    (a, b) => b.path.length - a.path.length,
  );
  const selected = new Set(
    paths.flatMap((candidatePath) => {
      const match = bySpecificity.find(({ path }) =>
        isHostPathWithin({ rootPath: path, candidatePath }),
      );
      return match === undefined ? [] : [match.id];
    }),
  );
  return folders.filter(
    (folder) =>
      selected.has(folder.id) ||
      (folder.kind === "checkout" && projectIds.has(folder.projectId)),
  );
}

function* listWorkspaceInputs(
  deps: Pick<AppDeps, "db">,
  threadId: string,
  input: readonly PromptInput[],
) {
  yield* input;
  let afterSequence: number | undefined;
  while (true) {
    const rows = listStoredEventRows(deps.db, {
      threadId,
      afterSequence,
      types: ["client/turn/requested"],
      limit: EVENT_PAGE_SIZE,
    });
    for (const row of rows) {
      const event = parseStoredEvent(row);
      if (
        event.type !== "client/turn/requested" ||
        event.initiator !== "user"
      ) {
        continue;
      }
      yield* event.input;
    }
    if (rows.length < EVENT_PAGE_SIZE) return;
    afterSequence = rows.at(-1)?.sequence;
  }
}

function readSelectedFolders(input: Iterable<PromptInput>) {
  const projectIds = new Set<string>();
  const paths: string[] = [];
  for (const part of input) {
    if (part.type !== "text" || part.visibility === "agent-only") continue;
    for (const { resource } of part.mentions) {
      if (resource.kind === "project") projectIds.add(resource.projectId);
      if (
        resource.kind === "path" &&
        resource.source === "workspace" &&
        isAbsoluteHostPath(resource.path)
      ) {
        paths.push(resource.path);
      }
    }
  }
  return { projectIds, paths };
}

async function listWorkspaceFolderCandidates(
  deps: WorkSessionDeps,
  hostId: string,
): Promise<ThreadWorkspaceFolder[]> {
  const checkouts = listPublicProjectWorkspacesOnHost(deps.db, hostId);
  const worktreesByCheckout = await Promise.all(
    checkouts.map((checkout) =>
      listProjectWorktrees(deps, { hostId, sourcePath: checkout.path }),
    ),
  );
  return checkouts.flatMap((checkout, index) => [
    {
      ...checkout,
      id: checkout.path,
      kind: "checkout" as const,
      branchName: null,
    },
    ...(worktreesByCheckout[index] ?? []).map((worktree) => ({
      id: worktree.path,
      kind: "worktree" as const,
      projectId: checkout.projectId,
      name: checkout.name,
      path: worktree.path,
      hostId,
      branchName: worktree.branchName,
    })),
  ]);
}

export async function listThreadWorkspaceFolders(
  deps: WorkSessionDeps,
  threadId: string,
  input: readonly PromptInput[] = [],
): Promise<ThreadWorkspaceFolder[]> {
  const thread = requirePublicThread(deps.db, threadId);
  const hostId = threadTargetHostId(deps, thread);
  if (hostId === null) return [];

  const { projectIds, paths } = readSelectedFolders(
    listWorkspaceInputs(deps, threadId, input),
  );
  const changedPaths = listThreadTouchedPaths(deps, threadId, "changed");
  if (projectIds.size === 0 && paths.length === 0 && changedPaths.length === 0)
    return [];

  const workspacePath = thread.environmentId
    ? getEnvironment(deps.db, thread.environmentId)?.path
    : null;
  const folders = await listWorkspaceFolderCandidates(deps, hostId);
  return matchWorkspaceFolders(folders, projectIds, [
    ...paths,
    ...changedPaths.map(({ path }) => path),
  ]).filter(
    (folder) =>
      !workspacePath || !areHostPathsEqual(workspacePath, folder.path),
  );
}
