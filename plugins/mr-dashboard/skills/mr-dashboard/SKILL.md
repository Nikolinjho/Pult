---
name: mr-dashboard
description: "List and inspect GitLab merge requests of the user's applications from the Pult CLI: pipelines by stage, job logs, approvals, unresolved discussions, activity history; count what needs the user; retry, approve, reply, resolve, watch a merge request for its thread, mention one with !; read a review guide of the diff, mark changed files as viewed, run manual jobs, cancel jobs and retry, cancel or start pipelines; send a review comment or failed job to a thread's agent; configure sources and applications."
---

# MR dashboard

The plugin syncs merge requests from configured sources (GitLab only for now)
into a local cache: MRs the signed-in user authored (open, plus merged in the
last 7 days), MRs where review was requested from them, and MRs assigned to
them. Every GitLab project with a synced merge request is an application
(named after its project path, origin `from-merge-requests`), as is a Pult
project whose remote is on a source host (`pult-project`, which links it to
Pult threads) or a project path added by hand (`added`). There is no Other
group: each merge request belongs to its project's application. Hidden
applications (`pult mr app set <app> --show off`) leave the dashboard, the
needs-you count and `pult mr list`.

## Reading

```sh
pult mr list [--app <application>[,<application>…]] [--rel all|mine|review|assigned]
             [--sort updated|created|attention] [--recent] [--include-hidden-merged] [--json]
pult mr show <ref> [--app <application>] [--source <id>] [--json]
pult mr jobs <ref> [--all] [--json]
pult mr activity <ref> [--comments | --history] [--json]
pult mr needs-me [--json]
pult mr log <ref> <job-id-or-name> [--json]
pult mr sync [--json]
pult mr sources [--json]
pult mr apps [--json]
```

- `<ref>` is `!123` with `--app` (application id, name or project path),
  `group/project!123`, or the merge request URL. With several sources,
  `group/project!123` may need `--source <id>`.
- `list` reads the cache only, at most 200 rows. `--sort updated` (default)
  puts the latest activity first, `created` the newest merge requests,
  `attention` the ones that need you first. `--app` takes several applications
  separated by commas. `--recent` leaves out merge requests with no activity
  for longer than the "Collapse merge requests older than" display setting.
  The list follows Hide merged. Pass `--include-hidden-merged` to include
  merged requests for one invocation.
  `needs you` marks review requested, or an authored MR with a failed
  pipeline, conflicts or unresolved threads started by someone else. Approvals print as `✓ N`
  (approvals given), or `N/M` when the project requires M approvals.
  `sync` refreshes the cache now.
- `show`, `jobs` and `activity` read live from the source. `jobs` prints the
  head pipeline like GitLab: stages in pipeline order, each as
  `stage — status (N jobs)`, then its jobs as `id name status duration`.
  Parallel (`name 1/4`) and matrix (`name: [a, b]`) jobs are one line,
  `name ×N — status`, with the combined status (failed when any failed, then
  running, pending and so on); a failed group lists its jobs. Hidden pipeline
  stages print only their summary line unless they failed. `--all` lists every
  job. `--json` returns `stages`, each with `name`, `status`, `hidden`,
  `jobCount`, `allowedFailures` and `groups` of `jobs`.
- `activity` prints the merge request's history like GitLab's Activity, oldest
  first: comment threads (resolved and unresolved, with the discussion id and
  replies indented) and events from GitLab system notes (added commits with
  short SHAs and titles, approvals, draft and ready, merged, closed, reopened,
  title and description edits, reviewers, assignees, branch changes).
  `--comments` keeps only threads, `--history` only events. It reads at most
  the first 500 discussions and caches the result for 30 seconds, until the
  merge request changes or you act on it.
- Text output of `show` and `activity` is plain text: `show` prints the
  description (up to 2000 characters), and both reduce HTML from bots (tables,
  `<details>`, `<img>`, `<br>`) to readable text, keep link addresses in
  parentheses, print images as `[image: alt]`, GitLab suggestion blocks as
  `Suggested change:` with `+` lines, and emoji shortcodes as emoji. `--json`
  keeps the raw GitLab Markdown. Mention context (`!` in the composer) and
  watch messages keep Markdown, with simple HTML converted to Markdown and
  `/uploads/` links made absolute.
- `needs-me` prints the number on the dashboard's rail badge and its reasons,
  such as `3 merge requests need you: 1 to review · 2 failed pipelines`: open
  merge requests in shown applications where your review is requested, or
  yours with a failed pipeline, conflicts or unresolved threads started by
  someone else. Merge requests in Older are left out. `--json` returns
  `{count, review, failedPipelines, conflicts, unresolvedDiscussions}`.
- `log` prints at most the last 64 KB of a job log, without GitLab's per-line
  timestamps and stream flags, ANSI colors, section markers and progress
  overwrites; by name it picks the latest job with that name in the head
  pipeline.
- `--json` prints `{"ok":true,…}`; failures print `{"ok":false,"error":{…}}`.

## Thread merge requests

```sh
pult mr thread [<thread-id>] [--json]
```

Lists every merge request of a thread, the ones its composer segment, Info tab,
row badge and Diff tab show. Defaults to the thread running the command. They
come from:

- `environment`: the thread environment's branch in its application.
- `repository`: the current branch of a repository with completed file changes
  in the thread. Its remotes (origin first) identify the project of a configured
  source.
- `reference`: a merge request the user picked with `!` in the composer or
  linked by its URL in a message, or one created successfully in the thread
  with `glab mr create` or the `create_merge_request` tool. The URL must belong
  to a configured source. Links in agent replies, command output and messages
  from other threads are ignored, and so is a bare `!44` in the text. Uncached
  merge requests are read from GitLab.
- `source` identifies merge requests inherited by a fork or handoff with no
  matches of its own. Diff opens the inherited MR when the local diff is
  empty. Select All changes to stay on the local view.

Open and draft merge requests come first, then merged and closed ones, newest
first within each. Each line shows the merge request, its URL, where it was
found (`Found by: repository, reference in /work/api`) and its watch state.
`--json` returns `{threadId, environmentId, mergeRequests: [{mergeRequest,
origins, repositoryPath, watch}]}`. The first collection reads the thread's
events and later collections read new events. Collection reruns when a turn
starts and when it ends.

`pult git diff --thread <thread-id> --target mr [--mr <ref>]` prints a thread
merge request's diff from GitLab.

The composer shows the thread's merge requests in a horizontally scrollable
row, with its actions on the right.

## Acting on a merge request

```sh
pult mr approve <ref> [--json]
pult mr retry <ref> <job-id-or-name> [--json]
pult mr reply <ref> <discussion-id> --body-stdin [--json]   # or --body <text>
pult mr resolve <ref> <discussion-id> [--reopen] [--json]
pult mr linked-thread <ref> [--json]
pult mr ask <ref> [--discussion <id> | --job <id-or-name>] [--thread <thread-id>] [--json]
```

- Discussion ids come from `pult mr show`. A retried job gets a new id; its
  result prints it.
- `linked-thread` prints the newest unarchived thread of the application's Pult
  project whose environment is on the merge request's source branch, and the
  project id. This is the thread the dashboard's Open thread and click-through
  use.
- `ask` sends a task to that thread's agent (or `--thread`): `--discussion`
  sends the comment with its file, line and note link, `--job` a failure
  excerpt of the job log (failed lines with context, at most 40 lines). With no
  matching thread it starts one in the application's project, on its default
  environment, with the checkout command for the source branch. Without
  `--discussion` or `--job` it starts a thread that works on (or, for a review
  request only, reviews) the merge request, and sends nothing when a thread is
  already on the branch. A project path that is not a Pult project cannot start
  a thread.

## Review guide and changed files

```sh
pult mr guide <ref> [--generate|--regenerate] [--json]   # prints only; generates on request
pult mr viewed <ref> [--json]
pult mr viewed <ref> --file <path> [--file <path>]... --set|--unset [--json]
```

- `guide` prints the review guide: numbered reading steps, each with a title,
  why it comes at this point, and its files with hunk headers. The default
  agent writes it in a hidden helper thread (personal workspace, archived when
  done); it is cached per head commit. Without a guide the command generates
  one and waits up to 10 minutes. A guide made for an older commit prints with
  a `!` warning; `--regenerate` replaces it. Diffs over 150,000 characters fail
  with `mr_guide_too_large`; a bad agent answer fails with `mr_guide_failed`.
  `--json` returns the guide state with every hunk's patch.
- `viewed` lists changed files (from GitLab's diffs API, at most 1000) as
  `[x]` viewed or `[ ]` not yet, with `+added -removed`, the status and
  `changed since viewed`. Marks belong to your GitLab user, are kept in Pult
  with a fingerprint of the file's diff, and stop counting when a push changes
  that file. `--set`/`--unset` with `--file` change them; the dashboard row
  and the detail header show the same `N of M viewed`.

### Line comments in Changes and Guide

Select a line number or range and choose Comment. Post to GitLab opens a
discussion on the last line. Ask agent sends the range to the linked thread.
Start thread creates a separate thread in the matching Pult project. Neither
agent action posts to GitLab.

Use `pult plugin rpc call pult--mr-dashboard <method> --input-file <file> --json`
or `pult.sdk.plugins.callRpc({ pluginId: "pult--mr-dashboard", method, input, outputSchema: mrDashboardRpcContract[method].output })`.
Read `changes` with `{"key":"sample:shop/store!1"}` to get paths, patch and head SHA.
Choose one method with a JSON input file. Publish only when asked.

- `commentOnLine` starts a GitLab discussion. Use both paths from the diff,
  side `old` for removed lines, and the head SHA to reject an outdated diff.
  `{"key":"sample:shop/store!1","path":"src/time.ts","oldPath":"src/time.ts","headSha":"abc123","side":"new","line":2,"body":"Why this delay?"}`
- `askAgent` asks the thread named by `threadId`. For a separate thread pass
  `null` and set `request.newThread` to true. For a range include `startLine`.
  `{"key":"sample:shop/store!1","threadId":null,"request":{"kind":"line","newThread":true,"path":"src/time.ts","side":"new","line":2,"excerpt":"+const delay = 200;","question":"Why this delay?"}}`

## Jobs and pipelines

```sh
pult mr run <ref> <job-id-or-name> [--var KEY=value]... [--yes] [--json]
pult mr cancel <ref> [<job-id-or-name>] [--json]
pult mr pipeline retry|cancel|run <ref> [--json]
```

- `run` plays a manual job of the head pipeline, with CI/CD variables. A job
  in a stage from `--confirm-stages` (default `deploy, production, release`,
  matched as a whole stage name or one of its words) needs `--yes`; without it
  the command names the environment and branch and fails with
  `mr_confirmation_required`. The environment is GitLab's, else the part of the
  job name after `:`, else the stage.
- `cancel` with a job cancels that running, pending or created job; without
  one it cancels the head pipeline.
- `pipeline retry` retries the failed and canceled jobs, `pipeline cancel`
  stops the running ones, `pipeline run` starts a new merge request pipeline.
- All of these need a token with `api` scope; GitLab's permission errors
  (protected environments, roles) are printed as they are.

## Dashboard

The MR dashboard panel groups merge requests by application under sticky
headers (name, project path, count, a red count of the ones that need you),
next to the All / Mine / To review / Assigned filter, an application filter (a
popover with search and a checkbox per application) and the list's `…` menu,
the same Organize and Sort by menu as the thread list (Organize → By
application; Sort by → Updated, Created, Needs attention first; without
grouping each row shows its application). The menu's Hide merged checkbox
removes merged requests from the list and saves the display setting. Merge
requests with no activity for longer than the "Collapse merge requests older
than" setting (default 30 days, 0 turns it off) go into a folded Older (N) row
at the end of each group. The pipeline groups jobs by stage
like GitLab, with parallel and matrix jobs in one expandable `name ×N` row;
hidden stages stay as collapsed sections, and failed stages and groups start
expanded. The detail pane renders GitLab Markdown like thread messages, one
size smaller: a collapsible Description, unresolved discussions, Activity
comments and replies, and the inline discussion in the diff. Tables, task
lists, code with highlighting, `<details>`, images and emoji show as on
GitLab; `@user`, `!12`, `#3`, `group/project!12` and commit SHAs link to the
site; scripts, event handlers and iframes are removed. Images uploaded to
GitLab load through the plugin server with the source's token (images only,
up to 10 MB, cached for an hour), so the token never reaches the page. Bodies
longer than 12 lines fold behind Show more. Below it, Activity shows comments and history events with a `…`
menu for Sort by (Oldest first, Newest first) and Filter (All activity,
Comments only, History only). The rail badge counts what `pult mr needs-me`
counts. Drag
the left edge of the detail pane to resize it; double-click it to reset.

Per-user view state lives in UI preferences (`pult settings ui get <key>`):

- `pluginPanels.collapsedGroups`: folded application groups as
  `pult--mr-dashboard/<application-id>`, and opened Older rows as
  `pult--mr-dashboard/open:older:<application-id>` (`open:older` without
  grouping).
- `pluginPanels.listViews`: entry `pult--mr-dashboard/merge-requests`, for
  example `{"sort":"attention","groupBy":null,"filter":["<application-id>"]}`
  (`groupBy` `application` or null, `filter` null for all applications), and
  entry `pult--mr-dashboard/activity`, for example
  `{"sort":"newest","groupBy":null,"filter":["comments"]}` (`sort` `oldest` or
  `newest`, `filter` null, `["comments"]` or `["history"]`).
- `diffView.fileNavigatorSize`: the changed-files navigator size in Changes,
  shared with a thread's Diff tab, as `{"stackedHeight":H,"sideWidth":W}` in
  pixels or null for the default.
- `pluginPanels.paneWidths`: entry `pult--mr-dashboard/detail`, the detail
  pane width in pixels (320 to 900; missing means 384). A discussion click
  opens the linked thread environment's diff against the target branch at the
  comment's line, unless `pult mr display --open-comments source-site` is set,
  the discussion has no file position, or no thread is on the branch; then it
  opens the note on the site. A job click opens its log tail.

## Watching

```sh
pult mr watch <ref> [--thread <thread-id>] [--json]
pult mr unwatch <ref> [--json]
```

Watching sends one message to the linked thread, which wakes its agent, when
the merge request gets a new failed pipeline (failed jobs outside hidden
pipeline stages, or the hidden-stage jobs when only they failed, the end of the
first failed job's log, links), a new comment from someone else, conflicts,
becomes ready to merge, or is merged. Each pipeline id and comment id is
reported once, also after a restart; events from before the watch started are
not reported to an existing thread.

- A merge request you authored or are assigned to is ready to merge when it is
  not a draft, its pipeline succeeded or it has none, it has no conflicts and no
  unresolved threads, and it has at least one approval and all approvals that
  GitLab requires. The update comes once, and again only after the merge request
  stopped being ready, for example after a push. Tell the user that it is ready.
  Do not merge it. This update alone does not start a thread.
- Without `--thread`, updates go to the newest thread whose environment is on
  the merge request's source branch in that application.
- An application with `--watch-default on` watches its merge requests that
  have such a thread. `unwatch` turns it off for one merge request.
- Turn Watch on for one merge request, and Pult can start its thread. This does
  not need `--watch-start-thread` and also works for a merge request in Older.
  The merge request must be yours, and its application must be a Pult project.
  If the merge request has no live thread but already has a failed pipeline or
  conflicts, Pult starts the thread at once. Otherwise, Pult starts it at the
  next failed pipeline or conflicts. If Pult already started a thread that is
  not archived, Watch links that thread again.
- With `--watch-start-thread on` as well, the application also watches the
  merge requests you authored that have no thread. A new failed pipeline or
  new conflicts start a thread in the application's Pult project, in a new
  worktree whose branch starts at `origin/<source branch>`, with the update as
  its prompt. The agent pushes with `git push origin HEAD:<source branch>`.
  Later updates go to that thread. Its title starts with the reason, such as
  `Fix pipeline · !12 <title>` or `Fix conflicts · !12 <title>`. The prompt
  tells the agent to choose a fix itself and report the choice. If the pipeline
  requires an automated code review of the current commits, the agent runs it
  and publishes the result in the merge request if it has no blockers and no
  critical findings. The agent asks you only when both sides of a conflict
  changed the same logic and the code does not show which is right, when it did
  not find the cause after two attempts, or when a second review still has such
  findings. The prompt also tells the agent to archive the thread with
  `pult thread archive --self` after a fix that needed no question. You archive a thread that had a question. When the
  linked thread is archived or deleted, also one you linked yourself, the next
  failed pipeline or conflicts go to a live thread on the source branch, or
  start a new thread when there is none. From the third thread in a row for
  one merge request, the prompt tells the agent to leave the branch as it is,
  report the cause and wait for you; a successful pipeline resets the count.
  When the merge request is merged or closed, Pult archives the thread it
  started instead of sending the update, after the running turn ends if the
  agent is busy; the worktree follows the usual teardown after archive. Pult
  never archives threads you linked yourself. Merge requests in Older without
  an explicit Watch, merge requests you only review, and comments alone do not
  start a thread.
- `show` prints the watch state; `--json` adds `watch`.
- `sync` returns after the updates it found are sent.
- The composer segment's Watch toggle turns watching on or off for the thread
  it belongs to.

## Mentions

Typing `!` in a composer suggests merge requests by number, title or
application. The picked one attaches its title, description, state, pipeline,
approvals and unresolved discussions when the message is sent.

## Configuration

Settings → MR dashboard edits the same values:

```sh
pult mr source add <host> --token-stdin            # token read from stdin
pult mr source add <host> --keychain-service <service> [--keychain-account <account>]
pult mr source check <source-id>
pult mr source remove <source-id>
pult mr app add <group/project> [--source <id>]
pult mr app remove <application>
pult mr app set <application> [--show on|off] [--watch-default on|off]
                              [--watch-start-thread on|off]
pult mr display [--thread-rows on|off] [--open-comments pult-diff|source-site] [--refresh 2|5|15]
                [--hidden-stages "deploy, verify"] [--collapse-older <days>] [--hide-merged on|off]
                [--confirm-stages "deploy, production, release"]
```

- `--watch-start-thread` needs `--watch-default on` and an application that
  is a Pult project; `--watch-default off` turns it off. `pult mr apps` prints
  both as `watch-default=` and `watch-start-thread=`.
- `--hidden-stages` takes comma-separated stage names, case-insensitive
  (default `deploy, verify`; `""` hides none). The panel folds their jobs,
  `pult mr jobs` leaves them out unless `--all`, watch messages and `!`
  mentions leave their failures out unless only they failed the pipeline.
- `--collapse-older` is the "Collapse merge requests older than" setting in
  days, 0 to 3650 (default 30, 0 turns it off).
- `--hide-merged` saves the Hide merged setting (default off) for the
  dashboard and `pult mr list`.
- `--confirm-stages` is the "Confirm runs in stages" setting: comma-separated
  stages whose manual jobs ask for confirmation before they run (default
  `deploy, production, release`; `""` asks for none).

- `--thread-rows` shows or hides the `!iid` badge on thread rows: state color,
  a red cross when your merge request has a failed pipeline, conflicts or
  unresolved discussions, a yellow dot while its pipeline runs, and `+N` when
  the thread has more merge requests. Rows show it
  only while Organize → Rows → Metadata is on.

- Never pass a token as an argument. A stored token lives in a 0600 file in the
  plugin's data directory; a Keychain item is read on the machine running the
  Pult server with `security find-generic-password -s <service> [-a <account>] -w`.
- The token needs `read_api`; approve, reply, resolve, retry, line comments
  and running or canceling jobs and pipelines need `api`.
  A missing scope fails with GitLab's message.
- Requests come from the Pult server's machine. An unreachable host (VPN off)
  is reported as `unreachable` and the cache keeps the last data.
- Sync runs at start, then every refresh interval (2, 5 or 15 minutes,
  default 2); MRs with running or pending pipelines refresh every 30 seconds.

## From another plugin

`pult.sdk.plugins.callRpc({ pluginId: "pult--mr-dashboard", method, input })`
reaches the RPC contract exported from `pult-plugin-pult--mr-dashboard/contract`,
for example `environmentMergeRequests` (`{ keys: [environmentId] }`) or
`mergeRequestForBranch` (`{ projectId, branch }`).
