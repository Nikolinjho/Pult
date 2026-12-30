---
kind: instruction
title: Pult Guide — Customization
summary: Command reference for the Pult theme, server-backed settings, keyboard shortcuts, sidebar preferences, host files, and voice transcription.
intent: Explain the CLI theme surface, server-backed app settings, and the remaining app-wide customization commands.
editingNotes: Keep flags accurate against the CLI implementation. Theme details live in the pult-cli skill's references/theming.md. Bundled plugins document their settings in the plugins chapter and their skills, not here.
---

Customization commands

Bundled plugins such as Keep Awake, Concurrency limit, Thread list, and Push
notifications own their settings and commands; run `pult guide plugins`.

In the Settings sidebar, search by setting name, description, option, keyboard
command, or plugin setting key. Select a result to jump to the matching control.

Theming — the app-wide palette and typography

`pult theme` controls a set of CSS-variable overrides for the app palette and
typography, persisted server-side and applied live to every open window.
Light/dark mode is a separate per-client setting the theme layers on top of.
Custom themes live on
disk, one folder per theme, at <pult-data-dir>/theme/<name>/theme.css (the packaged
app uses ~/.local/share/pult/theme/…). The folder name is the theme id.

pult theme list Built-in and custom themes; shows the active one
pult theme dir Print the custom-theme directory (where to author)
pult theme set <id> [--favicon-color <color>]
Activate a theme (built-ins: default, nord,
dracula, solarized, gruvbox, catppuccin),
preserving the favicon color unless the flag
supplies the complete selection
pult theme show [id] [--css] Print the active palette, or resolve <id> without
activating it; --css dumps the CSS
pult theme reset Back to the default theme; preserve favicon color
pult theme import <file> [--name <name>] [--activate]
Create a custom palette from a CSS file; the
name defaults to the file name (or its folder
for theme.css). Never overwrites a palette
pult theme duplicate <id> <name> [--activate]
Copy a custom or plugin palette into a new
custom palette (built-ins: use Settings)
pult theme favicon set <color> Set favicon color; preserve the active theme
pult theme favicon reset Reset favicon color; preserve the active theme

To author a custom theme, run `pult theme dir`, write <that-dir>/<name>/theme.css,
then `pult theme set <name>`. A name has at most 64 characters, starts with a
letter or digit, then uses letters, digits, `.`, `_`, or `-`; avoid built-in
ids. Optional `pierre-dark.json` / `pierre-light.json`
(or a `theme.json` `codeTheme` field) ship the matching code colors. Built-in
palettes use the matching Shiki pair. The full design-token reference is in
the pult-cli skill (references/theming.md).

Theme CSS can override typography as well as colors. `--font-terminal` controls
the integrated terminal's font family independently of `--font-mono`; set it in
the theme's `:root, .light` block and end the stack with a generic fallback.

Favicon colors are `default`, `red`, `orange`, `yellow`, `green`, `teal`,
`blue`, `purple`, and `pink`. Theme and favicon-only commands carry the other
appearance value forward explicitly.

Hovering a palette in Settings → Appearance previews it live in that window
without saving; `pult theme show <id>` is the CLI counterpart. Settings →
Appearance → Palette file exports the active palette as a CSS file, imports one
(`pult theme import`), or duplicates it (`pult theme duplicate`); export from
the CLI with `pult theme show <id> --css > <file>`.

Appearance preferences

Settings → Appearance also stores per-user appearance preferences in the
synced UI preference registry (see Sidebar preferences below), so they reach
every window and device. Each Settings row has a reset button; from the CLI use
`pult settings ui set|reset <key>`:

appearance.darkPalette Palette id used while the app is dark; null (default)
uses the main palette in light and dark
appearance.language Interface language, en (English, default) or ru (Russian).
Run `pult settings ui set appearance.language ru` or
`pult settings ui reset appearance.language`. Agent replies are unchanged.
appearance.chatWidth narrow (760px, default), medium (1000px), or full
appearance.contrast Fill, border, and surface contrast, 50-200 in steps of 5
(default 100)
appearance.panelAnimationMs Sidebar and side panel open/close time, 0 (off)
to 400 ms (default 200)
appearance.interfaceFontSize Interface size in px, 12-20 (default 16); scales
the whole UI except code, terminal, and a set prompt size
appearance.interfaceFontFamily Interface font families, or null for default
appearance.promptFontSize Prompt box size in px, 12-20, or null to follow the
interface text (default)
appearance.promptFontFamily Prompt box font families, or null for the
interface font
appearance.monoFontFamily Code, diff, file preview, and terminal font
families, or null for default
appearance.codeFontSize Code, diff, and file preview size in px, 10-18
(default 12)
appearance.terminalFontSize Terminal size in px, 8-20 (default 12)
appearance.wrapCode Wrap code blocks, diffs, and file previews by default
(default false); a view's own wrap toggle still wins
appearance.fontSmoothing macOS thin grayscale smoothing (default false)

Example: `pult settings ui set appearance.monoFontFamily "JetBrains Mono"`,
`pult settings ui set appearance.codeFontSize 13`, or
`pult settings ui reset appearance.chatWidth`. A font family the device does not
have falls back to the default stack.

Add --json to any theme command for machine-readable output.

Server-backed settings

Settings stored server-side apply to every window and survive restarts.

pult settings show
pult settings ai-services
pult settings ai-services set <thread-title|commit-message|voice|history-search> <automatic|off|service-id> [--plugin <plugin-id>]
pult settings ai-services test <thread-title|commit-message>
pult settings general <key> <value>
pult settings replay-onboarding
pult settings completed-turns [provider-id] [collapse|flat|default]
pult settings tool-timeline [kind] [hidden|title|summary|full]
pult settings experiment <key> <value>
pult settings usage [--machine <id-or-name>] [--refresh]
pult settings mobile-app [--json]
pult settings version [--force] [--changes]
pult settings update <version>
pult settings reload Reload Pult's managed configuration

The download icon next to provider limits in the thread sidebar always opens
Pult updates. Check for updates uses `pult settings version --force`'s fresh
GitHub release check (`sdk.system.version({ force: true })`). On macOS,
`window.pultDesktop.installUpdate(version, language)` requests native confirmation.
The icon then shows the download percentage, the number of threads the installer
waits for, or a failure; the card lists the steps and those threads.
From a terminal outside Pult, the bundled CLI's `pult settings update <version>`
installs the latest stable release or a release candidate that matches the
exact version (without v) on Apple Silicon. It prints the download percentage and the threads it waits for,
then restarts once they are idle. The CLI command itself confirms installation. Provider CLI updates are separate.

After an update, open What's new in Pult updates or run
`pult settings version --changes` (`sdk.system.version({ changes: true })`).
Pult lists published stable releases after `previousVersion` through
`currentVersion`, newest first. The first launch records the current version.
Without a previous lower version, the response omits `previousVersion`
and `changes`. If `changes.complete` is false, `changes.releases` can
contain only part of the list. Retry the request later.

AI services: `pult settings ai-services` shows which AI service writes thread
titles (and so branch names), commit messages, and voice transcripts, plus
every service a plugin registers and whether it is ready. `set` picks
`automatic` (select a compatible installed service), `off`,
or one service id; a picked service is never swapped for another. A service is
identified by its plugin and its id, so two plugins may use the same id; pass
`--plugin <plugin-id>` when they do. `test` runs a sample title or commit
message through the current choice. Settings → AI services has the same
controls. Each plugin chooses its own model. The removed `PULT_INFERENCE`,
`PULT_INFERENCE_FALLBACK`, and `PULT_TRANSCRIPTION` variables are ignored with a
warning in `~/.local/share/pult/config.json`, and `pult-app config set` refuses them.

General keys: `pult settings general` accepts any key from `generalSettings` in
`pult settings show`; an unknown key or wrongly shaped value is rejected with the
list of known keys. Boolean preferences take `true`, `false`, `on`, or `off`,
and `null` clears a preference that can be unset. Most appear in Settings →
General. Machine-related keys (`machineServerUrl`, `defaultMachineAccess`,
`machineGitCredentialsEnabled`) are covered in `pult guide machines`.

- `showDiagnosticEvents` (default false) shows provider environment resolution
  and unhandled provider events in the timeline. Warnings, errors, and model
  fallback stay visible either way.
- `followUpBehavior` (`queue`, `steer` or `interrupt`; default `steer` for a
  new install, while an earlier install keeps the choice it had, `queue` when
  it never chose): what Enter does while the agent is working. `steer` adds the
  message to the running turn and Command+Enter queues it; `queue` swaps
  those; `interrupt` stops the running turn and sends the message as the next
  one, and Command+Enter queues it. The switch next to Send changes it for one
  message. Shift+Enter inserts a newline. Example:
  `pult settings general followUpBehavior interrupt`.
- Git changes above the composer, the Commit button (off by default) and the
  pull request above the composer are plugin settings:
  `pult plugin config pult--git set showGitChanges false`,
  `pult plugin config pult--git set showCommitButton true` and
  `pult plugin config pult--github-pr-status set showPullRequest false`.
- `keepHistoryAfterContextClear` (default false; Settings → General → Show
  messages from before a context clear): true keeps a cleared thread's earlier
  messages above the `Context cleared` boundary in the timeline, outline, and
  message lookups. The next prompt still starts a fresh provider conversation,
  and the context meter still resets.
- `toolTimelineDetail` (Settings → General → Threads & editing → Tool
  timeline) sets how much of each tool call the thread timeline shows; see
  "Tool timeline" below. It replaces `summarizeShellCommands`, which older
  clients may still send and read: `false` maps to shell `full`, `true` to
  shell `summary`.
- `confirmThreadArchive` (default true): set false to archive parent and child
  threads in the app without the confirmation popup; the toast still offers
  Undo. CLI and SDK archive calls are always non-interactive.
- `terminalRenderer` selects the renderer for newly opened terminal views in
  Pult Desktop for macOS (Settings → General → Terminals → Terminal renderer).
  Run `pult settings general terminalRenderer ghostty` to try Ghostty, or
  `pult settings general terminalRenderer xterm` to return to xterm.js, the
  default. Open a new terminal tab to use the saved choice. An open view
  keeps its renderer through reconnects. Opening a new view of the same
  session applies the new choice and preserves the running shell. Other
  clients use xterm.js. Read the saved choice with
  `pult settings show --json` or `sdk.system.config()` and update it with
  `sdk.system.updateGeneralSettings({ ...config.generalSettings, terminalRenderer: "ghostty" })`.
- `terminalCopyOnSelect` (default true; Settings → General → Terminals → Copy
  on select) copies completed terminal selections exactly and shows "Selection
  copied". Text elsewhere in the app is unchanged. Set it with
  `pult settings general terminalCopyOnSelect <true|false|on|off>` or SDK
  `system.updateGeneralSettings`. Explicit Copy/Paste work when off. Supported
  Linux browsers use native primary selection for middle-click paste,
  independently of this preference, never the regular clipboard as a fallback.
- `streamerMode` (default false) hides every `customModels` entry from
  `~/.local/share/pult/config.json` in all model lists (pickers, `pult provider models`, and
  the SDK) during a screen share. The entries stay in the config file; a
  request that names a hidden model still runs with it, and default model
  resolution still sees the full list.
- `allowFastServiceTier` (default true; Settings → Providers): false hides the
  service tier control and runs new turns at the default service tier,
  including explicit requests for any other tier (fast, Codex ultrafast), saved
  project defaults, automations, and messages queued before the change. Project
  defaults saved while it was off retain the default tier.
- `managedBranchPrefix` (default `pult/`, at most 64 characters) prefixes every
  branch Pult creates for a worktree or a new checkout branch: the default gives
  `pult/fix-login-flow-thr_ab12cd34ef`, `sawyer/wt-` gives
  `sawyer/wt-fix-login-flow-thr_ab12cd34ef`, and an empty value gives no
  prefix. Pult rejects a prefix that cannot start a valid git branch name.
  Existing branches keep their names.
- `threadTitleInstructions` (default empty, at most 2000 characters; Settings →
  AI services → Thread title rules) adds your naming rules to the prompt the
  thread title service receives, such as
  `pult settings general threadTitleInstructions '<project> · <task in 2–5 words>'`.
  The rules override the default style, length, and language guidance; titles
  are still clamped to 48 columns. Generated and regenerated titles use them,
  as does `pult settings ai-services test thread-title`. An empty value keeps the
  default style.
- `releaseCandidates` (default false; the switch in the Pult updates card):
  true makes update checks offer release candidates such as `0.70.0-rc.1` and
  stable releases, whichever version is higher. Set it with
  `pult settings general releaseCandidates on`, then run
  `pult settings version --force`. Before a release candidate replaces the app,
  the installer copies the database to `~/.local/share/pult/backups`. False
  offers only stable releases and never downgrades an installed candidate.
- `providerOrder` (default `[]`) is a JSON array of provider ids, and
  `defaultProviderId` (default `null`) names the default provider; `null`
  clears it.
- `idleProviderSessionTimeoutMinutes` (default `30`; Settings → Providers → Configuration → Release idle agent sessions) sets how long an agent can sit idle after its last turn before every machine stops its provider process. Allowed values are `0` (ASAP), `5`, `10`, `30`, and `60`, for example `pult settings general idleProviderSessionTimeoutMinutes 5`. Machines check every five minutes, so release can take up to five minutes beyond the timeout. Changes apply live and on reconnect. Only restorable sessions without active or pending work are eligible; threads keep their history and resume on the next message. `pult thread stop` still releases a runtime manually. This is not a limit on loaded processes or memory. Read the value with `pult settings show`; SDK callers use `system.config()` and `system.updateGeneralSettings({ ...config.generalSettings, idleProviderSessionTimeoutMinutes: 5 })`.
- Usage telemetry is disabled in the local Pult build.

Use `pult settings replay-onboarding` or Settings → General → Setup guide to
repeat setup in the open clients. Choose agents and plugins, then add projects.
An optional tour highlights available controls after setup. Settings → General
also lets you replay only the tour in the current client. To repeat the full
guide via the SDK, read `const config = await pult.sdk.system.config()` and call
`await pult.sdk.system.updateGeneralSettings({ ...config.generalSettings, onboardingCompletedAt: null })`.

`pult settings usage --refresh` fetches fresh provider usage; ordinary reads may
reuse results for 10 seconds. The SDK equivalent is
`pult.sdk.system.usageLimits({ refresh: true })`.

`pult usage report` shows the tokens that turns used and an estimated API cost.

```bash
pult usage report [--days <7|30|90>] [--by <model|project>] [--json]
```

The default is 7 days by model. Pult records each turn as it runs and keeps the
record for 90 days, so the report starts with the first turn after the update
that added it. Deleting a thread or project does not change the report. The
estimate uses standard API prices; it is not a subscription bill. It leaves out
fast mode, long-context surcharges, and paid tools. When a turn writes cache for
both 5 minutes and 1 hour, the estimate prices the whole write at the 1-hour
rate. A model without a known price shows tokens only. The SDK equivalent is
`pult.sdk.system.experimental_usageReport({ days: 30, by: "project" })`.

For account comparisons and history, use the Provider usage plugin.
Run `pult plugin rpc inspect pult--provider-usage --json` to check the available methods and input schemas.
The CLI accepts `pult plugin rpc call pult--provider-usage <method> --input-file <path> --json`.
The SDK uses `pult.sdk.plugins.callRpc`.

- Use `getUsage` for current measurements.
- Use `compareUsage` for one provider and period. Set `comparison.highOnly` to `true` for usage of 80% or more.
- Pass the selected window's `historyId` to `getUsageHistory`. A gap in the samples indicates missing data.

Command line: Pult threads include `pult` on PATH. For a terminal outside
Pult, use the packaged executable or link it into a directory on PATH.
See the Pult guide in the source checkout at `docs/pult.md`.

Completed turns: `pult settings completed-turns` lists how each provider shows a
finished turn: `collapse` folds the turn's work into one "Worked for" row and
keeps the final answer visible, and `flat` keeps every step visible. Each
provider has a default (Claude Code is `flat`, the other first-party providers
`collapse`); `--json` shows whether each value comes from your setting or that
default. `pult settings completed-turns <provider-id> <collapse|flat>` overrides
it for that provider, and `default` removes the override. It applies to
existing threads too, including `pult thread log`. Settings → Providers has the
same per-provider switch.

Tool timeline: `pult settings tool-timeline` lists the detail level for each
tool kind: `fileReads` (file and image reads), `searches` (grep and glob),
`shell` (shell commands), `fileEdits`, `web` (web fetch and search) and `tools`
(MCP and other tools). `pult settings tool-timeline <kind> <level>` sets one:
`hidden` folds the calls into a single "N hidden" row that opens to show them,
`title` shows only the title row, `summary` adds one line of the result under
the title (the last output line of a command, the first of a tool) and still
expands, and `full` shows the row that expands to its full details. Defaults
are `full`, except `shell`, which is `summary`. For shell commands every level
except `full` titles commands that read, list, or search files with a summary
such as `Searched for X`; `full` titles each command with its text. Calls that
wait for approval always show in full. The setting changes only the app
timeline; `pult thread log` keeps every call. SDK:
`system.updateGeneralSettings({ ...config.generalSettings, toolTimelineDetail: { ...config.generalSettings.toolTimelineDetail, shell: "title" } })`.

App links: explicit Markdown links to apps such as Linear and Reflect open on
the viewing device, with confirmation unless that scheme was previously
allowed. Choose Always allow to save an approval on that device. Settings →
General → Links → App links can revoke approvals. All clients store
approvals locally for the current Pult site and device profile. They do not sync
across devices or server addresses. The Plugin SDK can list and revoke the
viewing client's approvals; there is no CLI command that reads or modifies a
remote client's localStorage.

Reading a thread removes a thread's push, web, and desktop
notifications once the thread is read on any client.

Thread row metadata adds Organize → Rows → Metadata to the built-in thread list,
a line under each thread title where plugins show details such as the pull
request number.

Experiments: `pult settings experiment <key> <true|false>` toggles an
experiment (Settings → Experiments). See Server performance diagnostics
below for `performanceDiagnostics`.
`agentCpuPriority` runs agent processes and setup and teardown scripts at a
lower CPU priority (and, on macOS, the Pult server and daemon with application
scheduling) so Pult stays responsive under heavy agent load; it takes full effect
after restarting Pult, and terminals keep normal priority. It defaults on for early adopters.
`compactExpiredCache` offers a Compact chip in the composer when an idle
thread's prompt cache has expired and its context holds at least 100k tokens;
see `pult guide thread-messaging` for `--compact-first`.
`resumeDaemonSessions` keeps a machine connected through a network drop of
under 30 seconds: its daemon resumes the same server session, so terminals and
running requests carry on, instead of opening a new one. It defaults on for
early adopters and applies from the next disconnect.
`keyedPluginCss` loads plugin stylesheets so that style updates inside other
plugins' UI, such as the sidebar and composer, skip them; it applies after a
reload and defaults on for early adopters.
`threadContextCard` moves a running thread's changes, pull request, and parent
and child threads into a card at the upper-right of its pane, opened or pinned from
the header. It defaults on for early adopters.

`walCheckpointWorker` copies recent writes into Pult's SQLite database files on a
background thread instead of during a commit, so heavy writing does not stall
the server. It applies live and defaults on for early adopters.
`pult settings general earlyAdopter on` (Settings → Experiments → Become an early
adopter) turns on the experiments marked Early adopter, currently
`agentCpuPriority`, `compactExpiredCache`, `keyedPluginCss`,
`resumeDaemonSessions`, `threadContextCard`,
and `walCheckpointWorker`; an
experiment you set yourself keeps your value.

Launcher settings

`pult-app config` and `pult-app env` reload runtime settings in a running server,
but the CLI identifies settings that are startup-only, including binding/ports,
data and the dev-app port, telemetry, inherited skill roots, and
`PULT_LOG_LEVEL`. Use `pult-app config`, not `pult-app env`, to change `PULT_APP_URL`
live. After a startup-only change, run `pult-app stop && pult-app start` or restart
the desktop app; until then, changing or unsetting `PULT_SERVER_BIND_HOST` does
not close a previous `0.0.0.0` listener.

`--server-bind-host 0.0.0.0` (or `PULT_SERVER_BIND_HOST=0.0.0.0`) listens on
every interface for direct remote access; containers must also publish the
port. Pult accepts request hosts that are `localhost`, IP addresses (including
LAN and Tailscale IPs), the address of an available machine access provider
(such as the Tailscale plugin's Serve address), or the hostname in
`PULT_APP_URL`. For a custom DNS name
or reverse proxy, run `npx pult-app config set PULT_APP_URL https://pult.example.com`
before connecting, including from the CLI or SDK; forwarded host headers cannot
authorize an unconfigured name. Cloud relay needs no additional configuration.

File preview

Use Preview or Raw to switch between a rendered HTML document and its source in
the same file tab. HTML larger than 5 MiB starts in Raw. Select Preview to load
the document in its sandbox.

Keyboard shortcuts

Settings → Keyboard records per-command shortcut overrides, persisted
server-side and applied live to every connected window, including desktop menu
accelerators. Reset removes an override and returns to Pult's current default;
`disabled` explicitly unbinds a command. `Mod` means Command on macOS and
Control on Windows/Linux. The complete default table is in docs/configuration.md.

pult settings keyboard list
pult settings keyboard hints <true|false>
pult settings keyboard set <command> <shortcut|disabled> [--platform mac|windows|linux]
pult settings keyboard reset [command] [--platform mac|windows|linux]

`keyboard list` prints core command ids with their effective bindings, plus
every saved override; examples include `panel.previousTab` / `panel.nextTab`,
`pane.focus.left|right|up|down`, `pane.maximize.toggle`, and the initially
unbound `panel.fullScreen.toggle`. A focused terminal keeps the keys a shell
reads: keys without Ctrl, Alt or Cmd (Escape, Enter, arrows, typing) and plain
Ctrl+letter, Ctrl+Space, Ctrl+[, Ctrl+], Ctrl+\ and Ctrl+/. Every other bound
shortcut, including function keys, runs its command from the terminal. That is
why `terminal.find` is `Cmd+F` on macOS and `Ctrl+Shift+F` elsewhere. `hints` (default true) shows or hides the delayed shortcut
badges shown while holding the modifier key; shortcuts work either way.

In a file preview, `file.find` (`Mod+F`) searches the open file. Enter moves
to the next match, Shift+Enter moves to the previous one, and Escape closes
the search bar. Back in the file header restores the last open tab in the pane.
On macOS, `Mod+R` reloads the browser page when the browser has focus.

`history.back` / `history.forward` (`Mod+[` / `Mod+]`) follow the pages opened
in the current window, like the sidebar arrows. `thread.previous` /
`thread.next` follow sidebar order instead: `Mod+Shift+[` / `Mod+Shift+]`
on desktop and `Control+Shift+[` / `Control+Shift+]` on the web.

`thread.rename`, `thread.archive`, `thread.markRead`, and `thread.pin` start
unbound and act on the focused pane's open thread; Mark read and Pin toggle
like the matching thread menu item.

An open question card binds `question.select.1`–`9` (`1`–`9`),
`question.submit` (`Mod+Enter`: Next, or Submit on the last question),
`question.previous` / `question.next` (`ArrowLeft` / `ArrowRight` with focus
in the card), and `question.cancel` (`Mod+.`). They skip text fields outside
the card. In the card's answer field, `Enter` goes to the next question or
submits and `Shift+Enter` adds a line.

An override can be scoped with `--platform`; without it, it applies on all
platforms. A platform-specific override takes precedence over a general one,
including when disabled. Scoped `set` and `reset` keep other platforms'
overrides; unscoped `set` updates the general override, and unscoped `reset`
clears every scope for the command (or every command if omitted). The SDK uses
`system.updateKeyboardSettings` to write and `system.config` to read bindings.

Plugin commands use `plugin:<plugin-id>/<command-id>` as their binding ID, for
example `pult settings keyboard set plugin:example/open-issue Mod+Shift+I`;
`reset` restores the plugin's default. Overrides survive plugin disable,
re-enable, and reload. Commands without defaults start unbound, and
conflicting plugin defaults stay unbound. Plugin defaults resolve in each app
window, not in `keyboard list`, so CLI/SDK callers should clear conflicting
explicit bindings in the same update.

Sidebar preferences

`pult settings ui` reads and writes server-side sidebar preferences shared by
every window, device, and the CLI. The same registry stores which thread Info
panel sections are collapsed (`infoPanel.collapsedSections`), whether a
thread pane's thread context card stays pinned open (`threadContextCard.pinned`),
which of its sections are folded (`threadContextCard.collapsedSections`), which
groups inside plugin navigation panels are collapsed
(`pluginPanels.collapsedGroups`, such as the MR dashboard's application groups),
how wide their resizable panes are (`pluginPanels.paneWidths`), how their lists
are sorted, grouped and filtered (`pluginPanels.listViews`), how big the
changed-files navigator is in diff views (`diffView.fileNavigatorSize`, as
`{"stackedHeight":H,"sideWidth":W}` in pixels, null for the default; drag its
edge, double-click to reset), which What's in Pult features you explored
(`features.explored`, as `<pluginId>/<featureId>`; `pult guide features
done|undone <id>` edits it), when the panel was last opened
(`features.lastOpenedAt`, which decides New), whether its navigation entry
shows a badge (`features.showBadge`, Settings → Appearance → Badge for new
features), whether
the sidebar update button includes provider CLI updates
(`sidebar.updates.providerCli`), and which updates its card's Skip button hid
(`sidebar.updates.skipped`). The button stays hidden until an update outside
that list arrives; `pult settings ui reset sidebar.updates.skipped` shows it
again.

`sidebar.attentionSections` (default `true`) adds Needs you and Working
sections at the top of the bundled thread list: Needs you holds threads waiting
on an answer or approval, with a one-line preview of the request and, for
simple approvals and two-choice questions, buttons to answer from the row;
Working holds threads whose agent is running. Pinned and archived threads keep
their place. Turn it off with `pult settings ui set sidebar.attentionSections false`.

pult settings ui list [--json]
pult settings ui get <key> [--json]
pult settings ui set <key> <value> [--json]
pult settings ui reset <key> [--json]

`list` prints every key with its value, revision, and a short description.
`set` takes plain strings for enum and provider keys and JSON for lists and
`null`; it retries once if another writer changed the key. `reset` writes the
default. The SDK offers `sdk.system.uiPreferences.list()`, `.set()`, and
`.reset()`.

`threads.snoozePresets` lists the options a thread menu's Snooze offers, in
order (Settings → Threads & editing → Snooze presets). Each is
`{"kind":"after","minutes":N}` for a duration from now or
`{"kind":"at","day":D,"time":"HH:MM"}` where D is `today`, `tomorrow`, or a
weekday (`monday`…`sunday`, the next one). A `today` option that has passed
snoozes until the same time tomorrow. Up to 8 options; Pick a time… is always
last. The default is in 1 hour, today at 18:00, tomorrow at 9:00, and next
Monday at 9:00:

pult settings ui set threads.snoozePresets '[{"kind":"after","minutes":30},{"kind":"at","day":"tomorrow","time":"09:00"}]'

The thread list is drawn by `sidebar.threadListProvider`, which defaults to
`__automatic__`: the first installed thread list plugin other than the bundled
Thread list plugin (`thread-list/thread-list`), or the bundled plugin when
there is none, so installing a thread list plugin switches to it. Select one
with `pult settings ui set sidebar.threadListProvider <plugin-id>/<slot-id>`, or
reset to restore Automatic. A selected list whose plugin is disabled or
uninstalled behaves as Automatic until it returns. The bundled Thread list
plugin keeps its own layout (organization mode, sort, grouping, hidden and
collapsed groups) and copies the legacy `sidebar.*` layout keys from here only
once; change its layout with `pult thread-list prefs` (see `pult guide plugins`).

The composer's input box is drawn by `composer.provider`, which defaults to
`__automatic__`: the first composer plugin you installed, or the bundled
Composer plugin (`pult--composer/composer`) when there is none. Pick one with
`pult settings ui set composer.provider <plugin-id>/<slot-id>`, or reset to
restore Automatic. A selected composer whose plugin is disabled or
uninstalled behaves as Automatic until it returns. With no composer plugin
enabled, no composer is shown.

A vertical rail of destinations sits on the left edge of the sidebar on every
screen size. Home is at the top and returns to the last thread; the visible
destinations (Plugins, Skills, and plugin panels) follow; More holds hidden
destinations and Customize navigation; Settings is at the bottom. New thread sits in
the sidebar header and cannot be hidden from the rail. The list beside the rail swaps between
the thread list, Plugins, Skills, and Settings, and collapsing the sidebar
hides that list and leaves the rail. Rail order and visibility are
`sidebar.pluginPanelOrder` and `sidebar.visiblePluginPanels`. In the macOS
desktop app, wide windows add a title bar holding the window controls, Back
and Forward, and the sidebar toggle; the sidebar and page sit in a card below
it. On narrow windows and phones the rail sits inside the drawer: Home,
Plugins, Skills, and Settings swap the list beside it and leave the drawer
open, and a plugin page closes it.

The rail and the top list below are the two layouts of the bundled Navigation
plugin, a built-in you can fork like the thread list.
`sidebar.navigationProvider` picks what draws the navigation:
`navigation/rail` (the rail above), `navigation/top-list` (labeled rows above
the thread list), another navigation plugin as `<plugin-id>/<slot-id>`, or
`__automatic__` (the default: the first navigation from another plugin, else
`navigation/rail`). Pick one in Settings → Appearance → Navigation, or:

pult settings ui set sidebar.navigationProvider navigation/top-list
pult settings ui reset sidebar.navigationProvider

The top list puts the visible destinations, New thread among them, and More
above the thread list, moves Settings into the footer, and adds a Back to app
row to the Settings, Plugins, and Skills lists. New thread can be reordered
and hidden like any other row there. Collapsing hides the whole sidebar, and
the macOS desktop app drops the separate title bar. A navigation plugin
declares whether it draws a rail or a list, and gets the matching layout; a
list navigation can also bring its own controls beside the sidebar toggle.
The same order and visibility keys apply to every provider.

Footer actions: `sidebar.footerOrder` and `sidebar.hiddenFooterItems` are
string lists of `builtin:settings` (top list only), `builtin:mobile`,
`builtin:report-bug`, or
`plugin:<encoded pluginId>/<encoded registrationId>`. They survive plugin
reloads and temporarily unavailable plugins; new items are visible by default.

pult settings ui set sidebar.hiddenFooterItems '["plugin:pult--provider-usage/usage"]'
pult settings ui reset sidebar.hiddenFooterItems

In the app, the sidebar footer's More menu holds hidden actions and actions
that don't fit; Settings → Appearance → Sidebar footer, or right-clicking an
action, edits the footer.

The command palette's thread search has its own Active/Archived filter, which
is browser-local: it is not a server setting or a CLI/SDK option. The sidebar
thread list's Active/Archived filter is the Thread list plugin's
`threadLifecycles` preference.

Sidebar width and open state are per window and stay local to the browser.

Host files and voice transcription

pult file read|write|list|paths|mkdir|move|remove ...
pult voice transcribe <audio-file> [--type <mime>] [--prompt <context>]
--type defaults to audio/webm

`pult file` supports `--host` for remote machines and `--root` on mutating
commands to confine access beneath an absolute directory. `pult file write`
takes exactly one of `--content` or `--stdin`; `pult file paths` lists files and
directories unless `--files` or `--directories` narrows it. `pult file list` and
`pult file paths` include dot-prefixed entries; pass `--no-hidden` to skip them.
Both skip a default set of dependency and cache directories such as
`node_modules`, `.venv`, `.pnpm-store`, and root-relative `.claude/worktrees`;
`--exclude <names...>` replaces that set. Entries match basenames at any depth
or exact root-relative paths using `/` separators. Use
`--json` for metadata and machine-readable results.

Search files and actions also searches workspace file contents for queries of
two or more characters. Code results open at the first matching line in a
file. To search contents from the CLI, use
`pult file paths <path> --content 'literal text'`. Code search ignores
Git-ignored paths and skips binary files and files larger than 2 MiB.

`pult file remove` needs `--yes` without a terminal. `pult file remove --recursive`
and `sdk.files.remove({ recursive: true, ... })` first stop processes whose
working directory is inside the directory, including dev servers in nested
checkouts (macOS and Linux only).

History search (⌘K → Search history, `pult thread search --semantic`) uses
the History search service chosen with
`pult settings ai-services set history-search <automatic|off|service-id>`.
Only services that embed text are offered; `off` stops background indexing.

Voice transcription uses the Voice input service chosen with
`pult settings ai-services set voice <automatic|off|service-id>`. Pult accepts
recordings up to 25 MB, and each service may set a lower limit; Codex takes up
to 20 MB. These limits apply to the app, SDK, and CLI. The app's microphone
choice is per browser and has no Pult CLI command. Right-click the composer
microphone, press Shift+F10, or click the Microphone control in Settings →
Voice Input to open preferences in a desktop popover or mobile drawer.
Opening starts a local waveform preview; closing releases it. Recording
controls contain cancel, stop, and send; preferences are available while idle.

Missing or unreadable inputs fall back to the system default, then other
available inputs. Permission denials do not trigger fallback. A disconnect
switches inputs in the same recorder, preserving captured audio. A reconnected
preferred device is used on the next recording. A missing preference alone
shows no warning. Capture failures warn on the idle microphone; five seconds
of near-silent audio warns in the preview or recording row without switching
inputs or stopping capture. Preview audio is never saved or transcribed.

Pult on iPhone

Open Settings → iPhone on the Mac and connect Tailscale. Click the tree to
show the verified QR code and scan it with Camera on an iPhone connected to the
same tailnet, or use the HTTPS link. In Safari, use Share → Add to Home Screen. `pult tailscale qr` prints the code and address.
`pult settings mobile-app --json` returns the same setup steps as the text
command.

Server performance diagnostics

Start with `pult-app --perf-diagnostics` or `PULT_PERF_DIAGNOSTICS=1` (restart to
change), then run `pult settings experiment performanceDiagnostics true|false`.
Collection needs both; it adds overhead and writes CPU profiles every 30 seconds
to `$PULT_DATA_DIR/logs/performance/` (kept 12 hours), which contain local paths.
It also logs `Slow SQLite query plan` warnings to the server log for queries
whose plan walks a large table or picks a weaker index.
Open a `.cpuprofile` in Chrome DevTools.

Desktop Settings → Server → **Show This Mac** (or **Show This Computer** off macOS)
defaults to checked and is disabled while This Mac/Computer is selected.
Unchecking hides the built-in server from server choices
while another server is active and alternatives exist. It stays listed when
active or when it is the only choice. This setting does not stop the local
runtime or change the active server.

The desktop stores `showBuiltinServer: false` in `<userData>/server-target.json`;
missing means shown, and saving the default omits the field. Other top-level
metadata is preserved. This is a desktop-local preference, with no server
settings CLI/SDK endpoint. Builds with tolerant readers ignore the field and
may drop it on save; older strict readers can reject the whole file, so keep a
backup before rolling back to a build predating the tolerant-reader fix #5286.

Outbound networking

Pult's own server, daemon, and worker processes trust OS-managed certificate
authorities and enable Node's environment proxy support by default; terminals,
provider CLIs, and agent shells keep the user's Node networking defaults. Configure `HTTP_PROXY`,
`HTTPS_PROXY`, and `NO_PROXY` with `pult-app env set` or in the launch environment;
include `localhost,127.0.0.1,::1` in `NO_PROXY`. `NODE_EXTRA_CA_CERTS` adds a PEM
bundle. `NODE_USE_SYSTEM_CA=0` and `NODE_USE_ENV_PROXY=0` opt out of the defaults.
Restart Pult after changes. Proxy support requires Node 22.21+, 24.5+, or 26;
daemon WebSockets follow it, but other custom socket/agent libraries can still
bypass it.

Resume interrupted threads after a restart is available in Settings → General (default off). Toggle it with `pult settings general resumeThreadsAfterRestart true` or `false`, or through the SDK’s `system.updateGeneralSettings`. Existing experiment opt-ins are preserved.
