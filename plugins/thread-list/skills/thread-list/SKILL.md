---
name: thread-list
description: "Inspect or change the sidebar thread list's layout preferences: organization mode, sort, section order, hidden groups, collapsed groups, and thread row actions."
---

# Thread list preferences

The Thread list plugin owns the sidebar's layout state. Read it with
`pult thread-list prefs list --json`; keys are `showProviderIcons`, `showRowMetadata`, `showRowBranch`,
`showRowUpdatedAt`, `showRowDiffStats`, `rowMetadataPlacement`, `showEmptyProjects`, `threadLifecycles`, `queueFilter`, `organizationMode`,
`environmentGrouping`, `groupByReadStatus`, `chronologicalSort`, `sortDirection`, `sectionOrder`,
`manualSectionOrder`, `machineSectionOrder`, `hiddenGroups` (including the
built-in `threads` group), `rowActions`,
`snoozedSectionExpanded`, `collapsedSections`, `collapsedProjects`, `collapsedThreads`,
`collapsedEnvironments`, `collapsedThreadSections`, and `collapsedMachines`.

```sh
pult thread-list prefs list [--json]
pult thread-list prefs get <key> [--json]
pult thread-list prefs set <key> <value> [--json]
pult thread-list prefs reset <key> [--json]
```

`set` takes JSON; a bare word is read as a string, so
`pult thread-list prefs set organizationMode machine` and
`pult thread-list prefs set manualSectionOrder '["pinned","sections","threads"]'`
both work. A value the key's schema rejects fails with
`invalid_preference_value` and leaves the stored value alone. Every open
window applies a change immediately. Sections themselves and a thread's
section are Pult core state: use `pult thread section` (alias
`pult thread folder`) and `pult thread update`.

Sections are the list's folders: named groups of the chronological
organization, one level deep and shared by every project. Create one with the
header menu's New section or a thread menu's Move to section → New section…,
which creates the section and moves the thread or selection into it. A
section's own menu renames or removes it; removing moves its threads back to
Threads. Drag threads onto a section, or move several from the CLI:

```sh
pult thread folder create Reviews
pult thread folder move Reviews thr_example1 thr_example2
pult thread folder rename Reviews "Code review"
pult thread folder delete "Code review" --yes
```

Select several threads with Shift-click (a range), Cmd/Ctrl-Shift-click (one
more row), or Shift+Up/Down on a focused row. While a selection exists,
Cmd/Ctrl-click adds or removes a row instead of opening it in a split. The
header menu's Select threads turns on select mode, where every row shows a
checkbox and a click selects instead of opening. A bar at the bottom of the
list shows the count and runs Mark read or unread, Snooze, Move to section,
Archive, and Delete (with its Undo toast) on the whole selection; these are
the same actions as the selection's right-click menu. Escape or the bar's
Done clears the selection and leaves select mode. From the CLI, act on
several threads with `pult thread archive <id> <id>...` and
`pult thread folder move`.

On first load the plugin copies any non-default `sidebar.*` values from
`pult settings ui` once; after that the two are independent.

Collapsed groups stay collapsed when background threads appear or become
unread. Their headers retain activity indicators. Opening a thread reveals
its containing groups in that window only; neither opening a thread nor
background activity changes collapse preferences.

`environmentGrouping` decides whether sibling threads sharing one worktree
collapse into a single row: `"auto"` (default) groups them in every
organization except chronological, `false` never groups, and `true` always
groups. Children sharing their parent’s worktree stay directly beneath the
parent without another worktree header. `sortDirection` is `default` (each field's natural order: newest first
for dates, A–Z for titles), `ascending`, or `descending`.

`hiddenGroups` (default `[]`) moves groups into More, the same as a group
menu's Hide from list. Keys are `threads`, `project:<projectId>`,
`section:<sectionId>`, and `machine:<hostId>` (`machine:no-machine` for the
unassigned group); `threads` applies in every organization. Pinned cannot be
hidden, hiding keeps a group's threads, order, and collapse state, and IDs that
no longer exist stay saved without producing rows. `set` replaces the whole
list across organizations, so include existing keys to keep them hidden;
`reset` shows every group:

```sh
pult thread-list prefs set hiddenGroups '["threads","project:proj_example"]'
```

The header's Filter menu selects Active, Archived, or both; at least one must
remain selected. `pult thread-list prefs set threadLifecycles '["archived"]'`
shows archived threads. The default `'["active","archived"]'` shows muted
archived rows at the bottom of the list, after active groups in every mode.
Use `'["active"]'` to hide archived threads. Archived results load in pages;
use Show more at the end of the list. The same preference is available through
`setPreference` RPC.

The Filter menu counts threads by `queuedWork` within the selected lifecycles.
It includes subthreads of collapsed parents and excludes hidden threads.
Archive counts cover only the pages that Pult loaded. The `setPreference`
RPC accepts the same `queueFilter` values as the CLI.

- For failed sends, run `pult thread-list prefs set queueFilter failed`.
- For queued sends, run `pult thread-list prefs set queueFilter waiting`.
- To restore the grouped list, run `pult thread-list prefs reset queueFilter`.
  The default value is `all`. Clear filter restores the same view.

In `pult thread list --json`, check `runtime.displayStatus` for
`waiting-for-host`. The SDK exposes this value in
`PluginSidebarThread.runtimeStatus`. A request for input takes priority over
the static host indicator.

Snoozed threads (`pult thread snooze`) and their child threads leave their
groups and wait in a Snoozed section after the active groups, sorted by wake
time, each row showing when it returns. The section starts collapsed;
`snoozedSectionExpanded` (default `false`) remembers whether it is open. When
the wake time passes, Pult clears the snooze and the thread returns to its
group as unread. A thread's menu has Unsnooze to bring it back early.

Organized by project, the Filter menu's Empty projects item toggles
`showEmptyProjects` (default `true`). With
`pult thread-list prefs set showEmptyProjects false`, project groups with no
visible threads are left out; hidden threads and threads shown under Pinned
do not count. A project reappears once it has a visible thread.

Every write is broadcast on the plugin's `preferences` realtime channel as
`{ key, value, origin }`. `setPreference` takes an optional `origin` string
that the broadcast repeats, so an open window can ignore the echo of its own
write; CLI writes and resets broadcast `origin: null`.

`rowActions` picks up to three quick-action buttons a thread row shows on
hover, left to right before its actions menu, as thread action keys: Pult's
`pult--core/split`, `pult--core/copyLink`, `pult--core/read`, `pult--core/pin`,
`pult--core/rename`, `pult--core/archive`, `pult--core/delete`, the list's
`thread-list/move` (opens a section menu), or another plugin's
`<pluginId>/<actionId>`. Bare legacy ids such as `archive` and `core/<id>`
keys still work. The default is `'["pult--core/archive"]'` and `'[]'` leaves
only the menu. For example,
`pult thread-list prefs set rowActions '["pult--core/pin","pult--core/archive"]'`.
In the app, a thread
row's actions menu has Customize actions, which turns that row's quick
actions into three editable slots in place; each slot picks an action, a filled
slot can Hide, and filled slots drag to reorder. Done, Escape, or a click
elsewhere finishes.

Organize → Rows → Provider icons toggles the icon before each thread title.
`showProviderIcons` defaults to `true`; use
`pult thread-list prefs set showProviderIcons false` to hide them. Unknown
provider ids have no icon.

Organize → Rows → Metadata adds a line under each thread's title where plugins
draw metadata, such as GitHub PR Status's pull request number. Rows grow to
two lines only when a plugin shows something for them. `showRowMetadata` defaults to `false`; use
`pult thread-list prefs set showRowMetadata true` to turn it on.

Settings → Appearance → Interface → Thread rows (shown while this plugin draws
the sidebar) toggles every row field with a live preview: Provider icon
(`showProviderIcons`), Branch (`showRowBranch`, the environment's git branch),
Updated time (`showRowUpdatedAt`, such as `5m` or `2d`), Diff size
(`showRowDiffStats`, the Git plugin's lines added and removed in the thread's
workspace), and Pull request (`showRowMetadata`, GitHub PR Status and other
plugins' row items except the Git plugin's diff size). All default to off
except Provider icon, so the row looks as before until you turn one on.
Metadata position (`rowMetadataPlacement`) is `below` (default, a second line
under the title) or `inline` (at the right of the title, keeping one line):

```sh
pult thread-list prefs set showRowBranch true
pult thread-list prefs set showRowDiffStats true
pult thread-list prefs set rowMetadataPlacement inline
```

Organize → Groups → By read status lists threads that show the unread dot above
the rest, keeping the selected sort within each group. `groupByReadStatus`
defaults to `false`; use `pult thread-list prefs set groupByReadStatus true` to
turn it on. Parents start collapsed while it is on, without changing
`collapsedThreads`, and `environmentGrouping` is ignored. The open thread keeps
its place until another thread is opened.

Needs you and Working sections come from Pult's UI preference
`sidebar.attentionSections` (default `true`), not from these preferences:
`pult settings ui set sidebar.attentionSections true` or Settings → Interface →
Show Needs you and Working sections. When on, unpinned active threads whose
agent waits on an answer or approval (or that have such a child) move with
their child threads into Needs you at the top of the list; each row shows a
one-line preview of the request, and a single command, file change, or tool
approval offers Approve and Deny, a single two-option question its two answers.
Threads whose agent is running move into Working. Pinned and archived threads
keep their place, and threads return to their group when they stop. Both
sections collapse like Pinned; `collapsedSections` stores them as `needsYou`
and `working`.

New threads inherit the sidebar group where creation was invoked. Pinned
creates pinned threads; custom sections supply their section; project, machine,
and general thread groups start unsectioned and unpinned. Environment rows
reuse their environment and the containing group's placement. In Pinned,
they retain the group's common underlying section for unpinning; mixed-section
groups use no underlying section.
