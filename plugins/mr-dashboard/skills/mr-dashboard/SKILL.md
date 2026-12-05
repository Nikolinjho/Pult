---
name: mr-dashboard
description: "List and inspect GitLab merge requests of the user's applications from the Pult CLI: pipelines, job logs, approvals, unresolved discussions; retry, approve, reply, watch a merge request for its thread, mention one with !; configure sources and applications."
---

# MR dashboard

The plugin syncs merge requests from configured sources (GitLab only for now)
into a local cache: MRs the signed-in user authored (open, plus merged in the
last 7 days), MRs where review was requested from them, and MRs assigned to
them. An application is a Pult project whose remote is on a source host, or an
extra project path added by hand. MRs of other projects are grouped as Other.

## Reading

```sh
pult mr list [--app <application>] [--rel all|mine|review|assigned] [--json]
pult mr show <ref> [--app <application>] [--source <id>] [--json]
pult mr jobs <ref> [--json]
pult mr log <ref> <job-id-or-name> [--json]
pult mr sync [--json]
pult mr sources [--json]
pult mr apps [--json]
```

- `<ref>` is `!123` with `--app` (application id, name or project path),
  `group/project!123`, or the merge request URL. With several sources,
  `group/project!123` may need `--source <id>`.
- `list` reads the cache only, at most 200 rows, newest first; `needs you`
  marks review requested, or an authored MR with a failed pipeline, conflicts
  or unresolved discussions. `sync` refreshes the cache now.
- `show` and `jobs` read live from the source. `log` prints at most the last
  64 KB of a job log; by name it picks the latest job with that name in the
  head pipeline.
- `--json` prints `{"ok":true,…}`; failures print `{"ok":false,"error":{…}}`.

## Thread merge request

```sh
pult mr thread [<thread-id>] [--json]
```

Prints the merge request of a thread's branch, the one its row badge, composer
segment and Info row show: the thread environment's branch matched against
cached merge requests of its application, open ones first. Defaults to the
thread running the command. `--json` adds `environmentId` and `watch`.

## Watching

```sh
pult mr watch <ref> [--thread <thread-id>] [--json]
pult mr unwatch <ref> [--json]
```

Watching sends one message to the linked thread, which wakes its agent, when
the merge request gets a new failed pipeline (failed jobs, the end of the first
failed job's log, links), a new comment from someone else, conflicts, or is
merged. Each pipeline id and comment id is reported once, also after a
restart; events from before the watch started are not reported.

- Without `--thread`, updates go to the newest thread whose environment is on
  the merge request's source branch in that application.
- An application with `--watch-default on` watches its merge requests that
  have such a thread. `unwatch` turns it off for one merge request.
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
pult mr display [--thread-rows on|off] [--open-comments pult-diff|source-site] [--refresh 2|5|15]
```

- `--thread-rows` shows or hides the `!iid` badge on thread rows: state color,
  a red cross when your merge request has a failed pipeline, conflicts or
  unresolved discussions, a yellow dot while its pipeline runs. Rows show it
  only while Organize → Rows → Metadata is on.

- Never pass a token as an argument. A stored token lives in a 0600 file in the
  plugin's data directory; a Keychain item is read on the machine running the
  Pult server with `security find-generic-password -s <service> [-a <account>] -w`.
- The token needs `read_api`; approve, reply, resolve and retry need `api`.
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
