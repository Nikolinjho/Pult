See the merge requests of every application you work on in one place: what needs your review, which pipelines failed, and which review comments are still open.

## What you get

- An MR dashboard page in the navigation with a count of merge requests that need you now: review requested, or your own with a failed pipeline, conflicts or unresolved threads from others. Its tooltip breaks the count down by reason; merge requests in Older don't count.
- Merge requests grouped by application under sticky headers, with state, pipeline, approvals (`✓ N`, or `N/M` when approvals are required) and unresolved discussions. Every GitLab project with one of your merge requests is an application; hide the ones you don't need.
- Filter by application, and sort or group from the same menu as the thread list. Merge requests idle for more than 30 days (configurable) fold into Older.
- Merge request details in a resizable pane: the pipeline as a keyboard-navigable tree of stages, job groups and jobs, with parallel and matrix jobs in one row and hidden stages collapsed, a clean job log tail, approvals, unresolved discussions with file and line, and an Activity history of comments, pushed commits, approvals and status changes.
- Descriptions and comments rendered like on GitLab: tables, task lists, code, `<details>`, images through Pult, emoji, suggestions and links for `@user`, `!12`, `#3` and SHAs; unsafe HTML is removed.
- Every merge request of a thread: of its environment's branch, of the branches of repositories it works in (a personal thread working in two repositories gets both), and links or references the agent created or mentioned (`glab mr create` output, `…/merge_requests/N`, `group/project!N`). Open ones first, merged and closed dimmed after them.
- Above the composer: one chip per merge request (up to 3, then `+N`) with its state color, a red cross when it needs you or a yellow dot while its pipeline runs, and its repository; the selected one's title, Diff (opens the Diff tab's Merge request view), Open (the MR dashboard) and Watch. The Info tab lists them, and a click selects one; the composer, the Diff tab and Info share the selection.
- On the thread row: the first merge request's `!iid` badge, with `+N` when there are more.
- Actions from Pult: approve, reply, resolve; run manual jobs with variables, cancel jobs, retry or start pipelines. Deploy-like stages ask to confirm the environment and branch first.
- Guide: the default agent orders the diff into reading steps, cached per commit. Comment on a line in GitLab or ask the agent about it.
- Changes: every changed file with a Viewed checkbox and progress on the row; a push that changes a viewed file flags it again.
- Click a review comment to see it inline in the diff of the thread on that branch, then reply, resolve or hand it to the agent with Fix with agent. Click a job to read its log and ask the agent to fix it.
- Watch a merge request: a new failed pipeline, a comment from someone else, conflicts or a merge wake the agent in its thread with the facts, a log excerpt and links.
- Type `!` in any composer to attach a merge request with its pipeline and discussions.
- Live updates: a sync every 2, 5 or 15 minutes, running pipelines every 30 seconds.

## How it works

Add a GitLab source in Settings → MR dashboard with its address and a personal access token, either stored by Pult or read from a macOS Keychain item on the machine running Pult. Every project with one of your merge requests becomes an application automatically, and so does a Pult project whose remote points at that host (which links its merge requests to its threads); add other project paths by hand. Requests go from the Pult server's machine, so a VPN may be needed. A host it can't reach shows as such and keeps the last synced data.

The token needs `read_api`; every action needs `api`. The guide runs in a hidden helper thread.

## For agents

`pult mr list [--sort …] [--app a,b] [--recent]`, `pult mr show <ref>`, `pult mr jobs <ref> [--all]`, `pult mr activity <ref> [--comments|--history]`, `pult mr needs-me`, `pult mr log <ref> <job>`, `pult mr watch|unwatch <ref>`, `pult mr thread [<thread-id>]` (every merge request of a thread), `pult mr approve|retry|reply|resolve`, `pult mr guide|viewed <ref>`, `pult mr run|cancel <ref> <job>`, `pult mr pipeline retry|cancel|run <ref>`, `pult mr linked-thread <ref>`, `pult mr ask <ref>`, `pult mr sync` and `pult mr sources`. A `<ref>` is `!123` with `--app`, `group/project!123` or the merge request URL. Every command takes `--json`, and `--help` prints its options and exits 0.
