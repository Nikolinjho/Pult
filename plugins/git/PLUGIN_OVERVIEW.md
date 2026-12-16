See each thread's git status where you work: the Diff tab, the changed-files segment above the composer, and the branch, merge base, git status, commits and uncommitted files in the Info tab.

## What you get

- The Diff tab, with uncommitted, branch, all-changes and per-commit views, Viewed marks, whitespace and file filters, and Add to chat on selected lines. `Mod+D` toggles it.
- The Diff tab opens with a searchable folder tree. Select a file to expand its changes and scroll to its patch. Switch to a flat list, or use the two toolbar buttons to collapse and expand all file patches.
- Line comments on local diffs and merge request diffs in a thread. Press `+` beside a line or drag it across a range to open the editor. On touch, tap a line number and choose Comment. Send posts the comment with its quoted lines to the current thread. Enter sends on desktop and Shift+Enter starts a new line. Save draft keeps the comment on this device for batch delivery with Send to thread or Send to new thread. Messages queue while the agent is working.
- A changed-files segment above the composer with a merge-base picker.
- Branch, merge base, ahead/behind status, commits and uncommitted files in the Info tab.
- Lines added and removed (`+42 -7`) on sidebar thread rows when Diff size is on in Settings → Appearance → Interface → Thread rows.
- A card in the thread when an agent commits, merges or pushes to the project's default branch: create a branch and continue there, go ahead on the default branch, or cancel. Settings → Projects → Commits to the default branch chooses Ask, Always create a branch or Allow.
- Live updates: views refresh after the environment's files or refs change, at most once a second, and only rows someone is watching are re-read.
- Threads whose environment is not a git repository, such as a personal workspace, still get the Diff tab, the Info rows and the changed-files segment for the repositories the agent works in by absolute path. With several, a picker at the top of the Diff tab switches between them, most recently touched first.
- A parent thread also sees the git environments of its child threads, including those in other projects. The Diff tab picker lists them under Child threads with the owning thread titles, and `pult git repos <thread-id>` marks them `child` with the branch, so the parent can review a child's branch without opening the child.
- A Merge request view in the Diff tab when the MR dashboard finds merge requests for the thread: the selected merge request's diff from GitLab with the MR dashboard's Viewed marks. The picker lists each repository with its merge requests; the composer segment, the Diff tab and Info share the selection.

## How it works

The plugin runs git in the environment's workspace on its own machine. One status read serves the Diff tab, the composer and Info. Pult never wakes a sleeping machine for git status.

Use the CLI from any thread:

- `pult git status <environment-id>` prints the workspace status.
- `pult git files <environment-id> --target uncommitted` lists changed files.
- `pult git diff <environment-id> --target all` prints the diff.
- `pult git repos <thread-id>` lists the repositories a thread works in, including its descendant threads' environments, and `pult git diff --thread <thread-id> [--repo <path>] --target all` prints one of their diffs. A `--repo` path that exists on several hosts fails with `repository_ambiguous`: pass the repository id from `repos` instead.
- `pult git diff --thread <thread-id> --target mr [--mr <ref>]` prints the diff of one of the thread's merge requests.
- `pult git viewed mark <environment-id> --path <path>` marks a file Viewed.
- Review comments arrive as an ordinary thread message, so `pult thread send` delivers the same format from the CLI. The git skill describes it.

On this page, Show Git changes above the composer hides or shows the changed-files segment, and Show Commit button (off by default) adds Commit to the thread header.
