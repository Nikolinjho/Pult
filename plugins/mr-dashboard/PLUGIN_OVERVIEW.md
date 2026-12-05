See the merge requests of every application you work on in one place: what needs your review, which pipelines failed, and which review comments are still open.

## What you get

- An MR dashboard page in the navigation with a count of merge requests that need you now: review requested, or your own with a failed pipeline, conflicts or unresolved threads from others. Its tooltip breaks the count down by reason; merge requests in Older don't count.
- Merge requests grouped by application under sticky headers, with state, pipeline, approvals (`✓ N`, or `N/M` when approvals are required) and unresolved discussions. Every GitLab project with one of your merge requests is an application; hide the ones you don't need.
- Filter by application from a searchable checkbox list, and sort or group from the same menu as the thread list: latest activity, creation or what needs you first, with or without grouping by application. Merge requests idle for more than 30 days (configurable) fold into Older at the end of each application.
- Merge request details in a resizable pane: the pipeline as a keyboard-navigable tree of stages, job groups and jobs, with parallel and matrix jobs in one row and deploy/verify stages collapsed (choose the hidden stages in Settings), a clean job log tail, approvals, unresolved discussions with file and line, and an Activity history of comments, pushed commits, approvals and status changes.
- Descriptions and comments rendered like on GitLab: tables, task lists, highlighted code, collapsible `<details>`, images (uploads load through Pult with the source's token), emoji, suggested changes, and links for `@user`, `!12`, `#3` and commit SHAs. Long bodies fold behind Show more; scripts and unsafe HTML are removed.
- The merge request of a thread's branch on its row (`!iid` in its state color, a red cross when it needs you, a yellow dot while its pipeline runs), above its composer with a Watch toggle, and in its Info tab.
- Actions from Pult: retry a job, approve, reply to a discussion and resolve it.
- Run manual jobs with optional variables, cancel running jobs, and retry failed jobs, cancel or start the pipeline. Manual jobs in deploy-like stages (deploy, production and release by default) ask for confirmation naming the environment and branch first.
- A review guide in the merge request's Guide view: the default agent orders the diff into reading steps with what to read and why, cached per commit and marked stale after new pushes. Comment on a line straight to GitLab or ask the thread's agent about it.
- A Changes view with every changed file and a Viewed checkbox. Viewed files fold away, progress shows in the detail and on the row, and a push that changes a viewed file clears its mark and flags it Changed since viewed.
- Click a review comment to see it inline in the diff of the thread on that branch, then reply, resolve or hand it to the agent with Fix with agent. Click a job to read its log and ask the agent to fix it.
- Watch a merge request: a new failed pipeline, a comment from someone else, conflicts or a merge wake the agent in its thread with the facts, a log excerpt and links.
- Type `!` in any composer to attach a merge request with its pipeline, approvals and open discussions.
- Live updates: a background sync every 2, 5 or 15 minutes, running pipelines every 30 seconds, and views refresh only when something changed.

## How it works

Add a GitLab source in Settings → MR dashboard with its address and a personal access token, either stored by Pult or read from a macOS Keychain item on the machine running Pult. Every project with one of your merge requests becomes an application automatically, and so does a Pult project whose remote points at that host (which links its merge requests to its threads); add other project paths by hand. Requests go from the machine running the Pult server, so a VPN may be needed for a self-managed host. A host it can't reach shows as such and keeps the last synced data.

The token needs `read_api`; approving, replying, resolving, line comments and running, canceling or retrying jobs and pipelines need `api`. Viewed marks are kept in Pult, per GitLab user. The review guide runs the default agent in a hidden helper thread with the diff as its prompt; diffs over 150,000 characters are too large for a guide.

## For agents

`pult mr list [--sort …] [--app a,b] [--recent]`, `pult mr show <ref>`, `pult mr jobs <ref> [--all]`, `pult mr activity <ref> [--comments|--history]`, `pult mr needs-me`, `pult mr log <ref> <job>`, `pult mr watch|unwatch <ref>`, `pult mr thread [<thread-id>]`, `pult mr approve|retry|reply|resolve`, `pult mr guide <ref> [--regenerate]`, `pult mr viewed <ref> [--file <path> --set|--unset]`, `pult mr run <ref> <job> [--var K=V]... [--yes]`, `pult mr cancel <ref> [<job>]`, `pult mr pipeline retry|cancel|run <ref>`, `pult mr linked-thread <ref>`, `pult mr ask <ref>`, `pult mr sync` and `pult mr sources`. A `<ref>` is `!123` with `--app`, `group/project!123` or the merge request URL. Every command takes `--json`, and `--help` prints its options and exits 0.
