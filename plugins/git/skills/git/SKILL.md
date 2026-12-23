---
name: git
description: "Read git status, changed files, diffs and branches of an environment or of a repository a thread works in, or mark files Viewed, from the Pult CLI; read git status from another plugin."
---

# Git

The plugin runs git in the environment's workspace on its machine. The Diff
tab, the composer's changed-files segment and the Info tab read from it.

```sh
pult git status <environment-id> [--merge-base-branch <branch>] [--json]
pult git branches <environment-id> [--query <text>] [--limit <n>] [--json]
pult git diff <environment-id> --target <target> [--json]
pult git files <environment-id> --target <target> [--ignore-whitespace] [--json]
pult git file <environment-id> --target <target> --path <path> --side old|new [--json]
pult git patch <environment-id> --target <target> --path <path>... [--json]
pult git viewed list|mark|unmark|clear <environment-id> --target <target> ...
pult git repos <thread-id> [--json]
pult git diff --thread <thread-id> [--repo <path>] --target <target>
pult git diff --thread <thread-id> --target mr [--mr <ref>] [--repo <path>] [--json]
```

## Repositories a thread works in

When a thread's environment is not a git repository (a personal workspace, for
example) but includes repositories explicitly selected in the composer or with
completed file changes, the Diff tab, the Info tab's git rows and the composer's changed-files
segment show one of those repositories, with a picker at the top of the Diff
tab when there are several (most recently touched first, remembered per
thread on that device).

- `pult git repos <thread-id>` lists explicitly selected project checkouts and
  worktrees (`pult thread workspace-folders`) and repositories where the thread
  recorded completed file changes, plus the git environments of the thread's
  descendant threads (children, grandchildren), which the Diff tab picker
  groups under Child threads. Each path resolves to its repository's top
  level, linked worktrees included; the environment's own repository is left
  out unless it is a git repository and the thread has descendants. Columns: project or folder name, path,
  `checkout` or `worktree`, repository id; a descendant's environment adds
  `child`, the owning threads' titles and its branch. `--json` returns each
  entry's `origin` (`thread`, or `child` with the owning threads) and
  `branchName`.
- Every workspace command takes `--thread <thread-id>` instead of an
  environment id: it reads the thread's environment when that is a git
  repository, otherwise its most recently touched repository, or the one that
  contains `--repo <path>`, descendants' environments included. When the path
  exists on several hosts, the command fails with `repository_ambiguous`
  naming each id: pass the id from `repos` instead. A repository id from
  `repos` also works in place of an environment id, and as `environmentId` in
  the RPC methods. Without `--repo`, `--thread` never reads a descendant's
  environment, only the thread's own environment or its most recently touched
  own repository; for a child pass `--repo <path>` or the id from
  `pult git repos`.
- Viewed marks and the merge base of a thread's repository are stored per
  thread and repository. The repository views refresh while the thread runs
  and when its turn ends; the Commit action stays environment-only. Without a
  stored merge base, the repository is compared with its default branch.
- Review comments made in a thread's repository name files by absolute path
  (`/work/ledger/src/alpha.ts:12`).

## Commits in the Diff selector

The Diff selector lists All, Committed, Uncommitted and the merge request
first, then the branch's commits that the merge base does not have. Commits are
grouped by the local day they were authored, newest day first, with the time on
each row. `pult git status <environment-id> --merge-base-branch <branch> --json`
prints the same commits with `authoredAt` in milliseconds.

## A thread's merge requests

When the MR dashboard plugin finds merge requests for a thread (`pult mr
thread`), the Diff tab offers a Merge request view next to All, Committed,
Uncommitted and the commits. It shows the selected merge request's diff from
GitLab with the same Viewed marks as the MR dashboard's Changes view. The
picker at the top of the Diff tab lists each repository with its merge
requests under it: picking a merge request picks its repository, and a
repository with one merge request picks it. The composer segment, the Diff tab
and the Info tab share this selection, remembered per thread on that device.
The MR number beside the Diff selector opens the selected merge request in
GitLab using Pult's browser preference, even when viewing local changes.

- `pult git diff --thread <thread-id> --target mr` prints a merge request's
  URL and diff. `--mr` takes `!iid`, `group/project!iid`, its URL or its key.
  Without it, the command picks the MR for `--repo` or the thread's first
  MR if no repository was specified. `--json` returns
  `{mergeRequest, diff: {headSha, complete, files}}`. The URL is
  `mergeRequest.webUrl`, also available on the SDK's
  `InternalDoNotUseThreadMergeRequest`.
- The Diff tab reads merge requests through an internal plugin RPC contract
  (`mergeRequestDiffProviders` lists the plugins that answer it).

- `pult git branches` lists the refs already in the repository and starts a
  background fetch of `origin`, or of the only remote when there is no
  `origin` (at most once every 30 seconds per repository), so newly fetched
  remote branches show up on a later call. Branches on other remotes refresh
  only when you fetch them yourself. The
  branch pickers start the same fetch when they open, through the
  `fetchRemoteBranches` RPC; the `branches` RPC itself never fetches.
- `<target>` is `uncommitted`, `branch_committed`, `all` or `commit`.
  Branch targets take `--merge-base-branch`; `commit` takes `--sha`. `file`
  takes `--merge-base-ref <sha>` for branch targets instead.
- `status` includes ahead/behind counts only with `--merge-base-branch`. Each
  file list holds at most 200 entries (tracked changes first); `fileCount` is
  the total. When squash-merge detection hits its limits (1,000 commits,
  1 second), `mergeBase.squashMergeCheckComplete` is false and the counts may
  include commits that were already squash-merged.
- `--ignore-whitespace` counts and diffs with `git -w`: whitespace-only files
  stay listed with +0 -0 and get an empty patch.
- `files --json` reports each file's revision: old and new git modes and blob
  ids (`<oldMode>:<oldBlob>:<newMode>:<newBlob>`). Any content or mode edit,
  including whitespace, changes it; staging does not.
- Viewed is stored per environment and diff target. A file shows as Viewed
  only while its current revision equals the stored one, so new edits
  un-view it. `viewed mark` records the current revision unless you pass
  `--revision`; `viewed list --path` takes up to 500 paths. Mutations print
  `{ "ok": true }` with `--json`.
- The old `pult environment status|diff|diff-files|diff-file|diff-patch|branches|diff-viewed`
  commands still run and print the `pult git` command that replaced them. So do
  the deprecated `pult thread show --work-status|--git-diff` flags.

## Changed-files navigator size

The file list in the Diff tab sits above the diff in a narrow pane and beside
it from 540px. Drag its edge (or focus it and press the arrow keys) to resize
it; double-click the edge to reset. The size is shared with the MR dashboard's
Changes view and synced as the UI preference `diffView.fileNavigatorSize`:

```sh
pult settings ui get diffView.fileNavigatorSize
pult settings ui set diffView.fileNavigatorSize '{"stackedHeight":360,"sideWidth":null}'
pult settings ui reset diffView.fileNavigatorSize
```

`stackedHeight` and `sideWidth` are pixels (48 to 4000) or null for the
default: 18rem high, or 45% of the view up to 27rem wide. The view keeps the
navigator between 6rem and 70% of its height, or 10rem and 60% of its width.

## Review comments from the Diff tab

In the Diff tab, press `+` beside a line or drag `+` across a range in a
local or merge request diff. On touch, tap a line number and choose Comment.
**Send** posts the inline comment to the current thread with its path and
quoted lines. Enter sends on desktop and Shift+Enter starts a new line.
**Save draft** keeps the comment on this device for batch delivery with
**Send to thread** or **Send to new thread**. Messages to the current thread
queue behind a running turn.

The message is ordinary thread text. Use
`pult thread send <thread-id> --mode queue --message-file <file>` from the
CLI or `sdk.threads.send` with `mode: "queue-if-active"` in the SDK. It has one
numbered block per comment, sorted by path and line.

````text
Review comments on the diff (2):

1. src/alpha.ts:12
```diff
+const total = sum(items);
```
Rename this to subtotal.

2. src/beta.ts:40-42 (old)
```diff
-if (ready) {
-  start();
-}
```
Why was this guard removed?
````

- The location is `path:line` or `path:start-end`, numbered in the new file;
  `(old)` marks lines numbered in the old file (a comment on removed lines).
- A merge request comment includes its URL immediately below the location.
- The fenced `diff` block quotes the commented lines with their `+`, `-` or
  space prefix. The fence grows when a line contains backticks.
- The text after the fence, up to the next numbered block, is the comment.

`showGitChanges` (default true) shows the composer's changed-files segment;
turn it off with `pult plugin config pult--git set showGitChanges false`.
`showCommitButton` (default false) shows the thread header's Commit action;
turn it on with `pult plugin config pult--git set showCommitButton true`.

Other plugins read the same data through RPC. `status` is a keyed read: pass
environment ids and get one row per id, refreshed after the workspace's files
or refs change.

```ts
experimental_useRpcKeyedQuery({
  pluginId: "pult--git",
  contract: gitRpcContract,
  method: "status",
  keys: [environmentId],
});
```

`pult plugin rpc inspect pult--git` prints the input and output schemas.

A short branch name resolves to `origin/<branch>` when the local branch only trails it, and to the local branch otherwise. Pass `refs/heads/<branch>` to always use the local branch. If no merge base with HEAD resolves, diff reads report an error instead of an empty diff.

## Default-branch commit guard

Agent shells run git through a Pult wrapper. A `git commit`, `git merge` or
`git push` that targets the project's default branch follows the project's
Commits to the default branch setting (`pult project settings <project-id>`):
it may wait for the user's answer in a thread card, move the work to a new
branch (the wrapper prints `pult: created branch <name>`), or fail with
`pult: ...` when the user cancels. On cancel the changes stay in the working
tree; do not retry the same command, ask the user or work on a branch.
