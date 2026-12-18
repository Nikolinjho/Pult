The sidebar thread list, as a plugin.

## What you get

- **Pinned** and **Threads** sections, plus the custom sections you create.
- Organize by project, by machine, or chronologically, with sort by updated, created, or title.
- Nested child threads, worktree grouping, drag to reorder, pin, nest, and move between sections.
- Sections work as folders: create one from the header menu or from Move to section → New section…, rename or remove it from its menu, drag threads in, collapse it with its chevron.
- Multi-select with Shift-click, Cmd-click while a selection exists, Shift+Up/Down, or Select threads in the header menu, then Mark read, Snooze, Move to section, Archive, or Delete from the bar at the bottom of the list.
- Inline rename, keyboard jump shortcuts, and the same status glyphs Pult draws elsewhere.
- Agent provider icons before thread titles, controlled by Organize → Rows → Provider icons.
- A metadata line under thread titles where plugins show details such as the pull request number, controlled by Organize → Rows → Metadata.
- A thread row builder in Settings → Appearance → Interface → Thread rows: pick the provider icon, branch, updated time, diff size, and pull request, and whether they sit under the title or inline at its right, with a live preview.
- Unread threads listed above read ones, controlled by Organize → Groups → By read status.
- Needs you and Working sections at the top: threads waiting on your answer or approval, with a preview and quick answers, and threads that are running. Other threads appear under Idle. Turn grouping off in Settings → Interface.
- A collapsed Snoozed section that holds snoozed threads with their wake time until they return.

## How it works

The plugin reads Pult's live thread view through the plugin SDK and stores your layout choices (organization, sort, section order, collapsed groups) in its own storage, synced to every open window. Sections and thread moves go through Pult's public API, so `pult thread section` and this list always agree.

Disable the plugin to hide the list; another thread-list plugin can take its place under Settings → Appearance.
