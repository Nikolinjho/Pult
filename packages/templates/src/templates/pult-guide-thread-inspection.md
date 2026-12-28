---
kind: instruction
title: Pult Guide — Thread inspection
summary: Command reference for listing, inspecting, waiting on, and opening threads.
intent: Document how agents find threads and read their state.
editingNotes: Keep flags accurate against the CLI implementation. Run the json-flag-enforcement and command-output tests after changes.
---
Thread inspection

Read-only commands take a thread ID or --self where supported.

Listing:

  pult thread list                           List threads
    --project <id>                         Filter by project
    --environment <id>                     Filter by environment
    --machine <id-or-name>                 Filter by the machine the environment is on (alias --host)
    --parent-thread <id>                   Filter by parent thread
    --thread <id>                          Only this thread; unknown or deleted IDs are left out (repeatable, up to 200)
    --archived                             Show only archived threads
    --include-archived                     Include archived threads
    --section <id>                         Filter by section
    --unsectioned                          Show only threads outside sections
    --include-hidden                       Include hidden threads
    --limit <n> / --offset <n>             Page through the threads (default 200)

  Like `pult thread count`, the list leaves out archived threads unless you
  pass --archived, --include-archived, or --thread IDs. The table prints ID,
  Title, Project, and Status. Title uses the thread title, then the fallback
  title from the first prompt, then "-". Long titles are cut at 60
  characters. Project shows the project name; the personal project shows
  "-". Use --json for the full thread records.

  The list prints one page: 200 threads unless --limit says otherwise.
  When a page is full, the table is followed by a note on stderr
  naming the --offset of the next page; --json prints only the page
  (SDK: `threads.list({ limit, offset })`, where `limit` is required).

  pult thread search <query> [--limit <1-50>]
                                             Search threads and messages
    --semantic                             Also search by meaning (history search)
    --project <id>                         With --semantic: only this project (repeatable)
    --agent <provider>                     With --semantic: only this agent provider (repeatable)
    --since <when>                         With --semantic: since 30m, 12h, 7d, 2w, or 2026-11-01
    --no-archived                          With --semantic: leave out archived threads
  pult thread search-index                   Show how much history the index covers

  `--semantic` finds threads whose messages mean the same thing even when the
  words differ ("where did we fix the pinned header" finds "the topbar got
  stuck"). It ranks one result per thread by a 0-100% match that mixes meaning
  (75%) with keyword hits (25%) and names the message to open (sourceSeq).
  The date is local to the client. Message matches use the original message
  date and title matches use the last thread update. In JSON, `messageAt`
  is the message time in epoch milliseconds, or null for a title. Look for
  it on each match in `threads.search` and each result in
  `threads.experimental_semanticSearch`.
  It needs an embedding service in Settings → AI services → History search
  (`pult settings ai-services set history-search <value>`); without one it
  prints keyword matches and says why. Pult indexes user and assistant
  messages in the background, newest edits included; tool output is not
  indexed. `search-index` shows progress per project
  (SDK: `threads.experimental_semanticSearch(...)`,
  `threads.experimental_semanticIndexStatus()`).
  pult thread history <id>                   List prompt history

  pult thread count                          Count threads without listing them
    --status <status>                      Count threads in this status: pending, idle, starting, active, stopping, error
    --host <id>                            Count threads whose environment is on this machine
    --provider <id>                        Count threads running on this provider
    --project <id>                         Count threads in this project
    --parent <id|none>                     Count one thread's children, or 'none' for threads with no parent
    --by <dimension>                       Group the count by host, provider, or project

  Counting happens in the database, so use it instead of listing threads and
  counting rows: `pult thread list` pages a bounded window and would miscount
  (SDK: `threads.count({ status, hostId, providerId, projectId, parentThreadId, groupBy })`).
  Archived, deleted, and hidden threads are excluded. Without --by the command
  prints one number; with --by it prints a count per group (threads with no
  host/provider/project group under "-") followed by the total.

Sections:

  pult thread section list
  pult thread section create <name>
  pult thread section rename <section> <name>
  pult thread section delete <section> [--yes]
  pult thread section move <section> <threadId...>

  Sections are the named folders of the sidebar's chronological list, shared
  by every project. `pult thread folder` is the same command group. <section>
  is a section id or its exact name. `move` puts each thread in the section
  in turn; `pult thread update <id> --clear-section` takes one out, and
  deleting a section moves its threads back to Threads.

Inspecting:

  pult thread workspace-folders [id]         List selected or changed checkouts and worktrees (--self, --json)
  pult thread context [id]                   Show recorded context usage and available breakdown (--self, --json)
  pult thread commands [id]                  List the slash commands the thread's agent has advertised (--self, --json)
  pult thread options [id]                   List the session options the agent reports, with current values (--self, --json)
    --set <option=value>                   Choose a value, applied on the thread's next turn (repeatable)
    --clear <option>                       Drop a choice that has not been applied yet (repeatable)
  pult thread show [id]                      Show thread details and pull request status
    --self                                 Target current thread

  Shows pull request status for the attached environment branch when available.
  An archived thread's status line names the archive time, as in `Status: idle
  (archived 11/6/2026, 4:18:02 PM)`; status alone is the run state, so check
  `thread.archivedAt` in `--json`.
  Read the thread's git status and diff with `pult git status|diff
  <environment-id>`; `--json` prints the environment ID as `environment.id`.
  The deprecated `--work-status`, `--git-diff`, `--diff-target`, `--diff-sha`
  and `--diff-merge-base` flags still run and print the `pult git` command that
  replaces them.

  `thread workspace-folders` lists extra folders included in the agent's
  project context and searched by Quick open file.
  Folders come from projects and paths explicitly selected in the composer's
  mention picker, or from completed file changes in the thread. Candidates are
  the registered checkouts on the thread's machine and their git worktrees,
  including ones created with plain `git worktree add`. Each line prints name, path, kind
  (`checkout` or `worktree`), and branch for worktrees.
  Matching is refreshed before each message and while the agent works.
  Newly discovered folders are added to the session's workspace access with
  their root `AGENTS.md` and `.pult/AGENTS.md` instructions. Each project's
  instructions apply to its own files. A system message delivers newly found
  context during an active turn; repeated mentions do not resend it.
  The thread keeps its main working directory and project assignment.
  `pult git repos <id>` lists every git repository the thread works in,
  including ones outside registered projects where the thread changed files,
  and `pult git diff --thread <id> [--repo <path>]` reads their diffs.

  `thread context` reads the latest stored context measurement without starting
  a provider request; `--json` prints `{ usage: ... }` (`null` when unavailable).
  Claude Code includes an estimated breakdown when available; other providers
  report totals. Without a breakdown the CLI prints `No context breakdown yet.
  Not every provider reports it.` Each category
  line carries its share of the measured window. When the totals have moved on,
  `usage.snapshot` keeps the last breakdown of the same provider session: the CLI
  prints its capture time and marks it as older. A clear or compaction drops it.
  If `usage.snapshot` matches `usedTokens` and `modelContextWindow` and includes
  a valid threshold, the CLI shows the threshold and the estimated tokens left
  until auto-compaction.
  The SDK method `threads.context` and `--json` return the same data.
  In `usage.snapshot`, subtract `usedTokens` from `autoCompactAtTokens` when
  the threshold is available. Use zero for a negative result.
  When the provider reports the session's cumulative cost,
  `usage.cost` is `{ amount, currency }`. After the first successful compaction,
  `usage.compactions` is `{ count, lastCompactedAt }` and the CLI prints the same
  numbers. It counts from the last context clear and leaves out subagents. With the `compactExpiredCache`
  experiment on, `usage.compactionOfferAt` is when the provider's prompt cache
  for this context expires (Claude Code and Pi report cache lifetimes); after
  it, `pult thread tell --compact-first` avoids re-reading the context uncached.

  `thread commands` lists the slash commands advertised for the current
  session; ACP agents and Claude Code report these live, so the list is empty
  until the agent sends one. `pult project commands` also lists Claude Code's
  commands before a thread starts. `thread options --set` takes `true` or `false` for an on/off
  option; `pult provider models <provider>` lists the options a model declares.

  pult thread log [id]                       Show thread event log
    --self                                 Target current thread
    --format <format>                      Output format: json, minimal, verbose
    --limit <count>                        Max entries: events for json (oldest first, default 100);
                                           user-message turns for minimal/verbose (newest first, default 20, max 100)
    --after-seq <seq>                      Paginate after sequence number (json only)
    --all                                  Print the whole thread, paging through every entry
    --message <seq>                        Print one message
    --context <count>                      With --message, also print this many messages around it (max 20)

  To compare calls in a group, use `pult thread log [id] --format verbose`.
  The log shows each interval in milliseconds from the first timed call.
  The elapsed time includes gaps and counts overlaps once.
  Only calls with both timestamps and a positive duration have intervals.
  The log identifies the longest completed call with an interval.
  For the timestamps, use `threads.timeline({ threadId, includeNestedRows: "true" })`
  in the SDK. Check `startedAt` and `completedAt` on each call.

  Human formats end with a notice when older history was omitted; --json warns
  on stderr when more events exist beyond the printed page. Human-format --all
  walks a consistent history snapshot and joins paginated group contents.
  Appends stay outside that walk; rerun the command if a history edit invalidates it.

  pult thread output [id]                    Get the final output of a thread
    --self                                 Target current thread

  pult thread wait <id>                      Wait for a thread status or event (defaults to --status idle)
    --status <status>                      Wait for this status
    --event <type>                         Wait for this event type
    --timeout <duration>                   Seconds, or a duration with a unit: 90s, 20m, 4h (default: 1200s / 20 min)
    --poll-interval <duration>             Milliseconds, or a duration with a unit

  Exit codes: 2 on timeout, 3 on invalid arguments, 4 when waiting for idle on
  a thread in error with nothing queued to recover it. A failed thread whose
  retry is queued to send by itself is still waited on.

  To follow a child thread, block on `pult thread wait <id>` rather than polling.
  `pult thread show`, `pult thread list --json`, `thread commands` and `thread
  options` read stored state and do not build the thread's timeline, so they
  stay cheap on long threads; `pult thread log` builds timeline pages.

Opening threads and files in the app:

  In chat, reference a thread as @thread:thr_abc123, substituting its actual ID.
  Pult renders the correct project-aware link; do not construct thread URLs manually.
  (Pasting a Pult thread URL into the app composer converts it to the same mention;
  CLI prompts are not converted, so use @thread:<id>.)
  Reference one message as @thread:thr_abc123#msg=42, taking the number from
  sourceSeq in `pult thread search --json`. Read it, or a copied message link
  (…/threads/thr_abc123#msg=42), with `pult thread log thr_abc123 --message 42`.

  pult thread open <path>                    Open a file in the current Pult thread panel
  pult thread open <thread-id> [path]        Open a thread, optionally with a panel file
    --line <number>                        Line number to focus
    --split <placement>                    right, down, left, top, or replace (default)
  pult thread pane <action> [thread-id]      Control splits and workspace column widths

  Inside a Pult thread, PULT_THREAD_ID selects the current thread automatically and
  the thread ID argument is omitted for file-only opens. Outside a Pult thread,
  pass the thread ID as the first argument. A thread already open in a pane is focused instead of
  duplicated. Edge placement creates panes through the eighth pane; at eight
  panes, it replaces the focused pane.
  Pane actions broadcast to connected Pult windows and affect the matching
  already-open pane without changing its split tree, and report how many
  clients received the action (SDK: `threads.paneAction({ threadId, action })`).
  Use `maximize`, `restore`, or `toggle` for a split pane. `spotlight` focuses
  that pane and dims the others. `clear-spotlight` focuses it and removes dimming.
  On desktop, `expand-left`, `expand-center`, and `expand-right` give more space
  to the thread list, main area, or right panel in windows showing the thread.
  Hidden panels stay closed. `restore-widths` returns to the saved widths.
  Triple-click empty space in a column to expand it or repeat to restore.
  Dragging a divider ends the temporary layout.
  The app command `pane.maximize.toggle` (default `Mod+Shift+E`) maximizes or
  restores the focused split pane and can be rebound with `pult settings keyboard set`.
  Paths can be thread-relative workspace paths, or absolute paths inside the
  target thread workspace. Absolute paths under PULT_THREAD_STORAGE open as
  thread-storage files for the current thread. Use this for Markdown or HTML
  artifacts you create for the user so they open in the Pult IDE.

Persisted panel tabs:

  The Files tab (`plugin-fixed:pult--core:files`) browses the workspace,
  additional project folders and thread storage. Back in a file preview
  opens this tab. SDK `threads.workspaceFolders` lists additional folders,
  `hosts.directory({ hostId, path, includeHidden: true })` lists a directory’s
  children including dotfiles, and `threads.storageFiles` lists thread storage.
  From the CLI, list files with `pult file paths <absolute-folder>` and open
  workspace or thread-storage files with `pult thread open <thread-id> <path>`.

  pult thread tabs show <thread-id>
  pult thread tabs set <thread-id> --expected-revision <n> --tabs-json '<json>'

Core Info uses plugin id `pult--core` and tab id `info`; Diff belongs to the Git plugin, plugin id `pult--git` and tab id `diff`. Legacy `thread-info`, `git-diff`, `core` `info` and `core` `diff` entries convert automatically without changing their order.

Pinned plugin tabs use `{ "id": "plugin-fixed:<plugin-id>:<tab-id>", "kind": "plugin-fixed", "pluginId": "<plugin-id>", "tabId": "<tab-id>" }`.
The id encodes each plugin/tab id with percent escapes. The app shows registered,
visible tabs and retains saved identities while plugins are hidden or disabled.
The SDK uses `threads.tabs.get({ threadId })` and
`threads.tabs.update({ threadId, expectedRevision, tabs })` for the same state.
Selection stays local to each client. Plugin authors can find registration and
navigation details in the Plugin Guide's Thread side-panel tabs surface.
