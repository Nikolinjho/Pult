---
kind: instruction
title: Pult Guide — Plugins
summary: Command reference for installing, configuring, and running Pult plugins, a summary of the bundled plugins, and the plugin authoring loop.
intent: Provide complete plugin management documentation, route each bundled plugin to its own skill, and route plugin authors to the pult-plugin-authoring skill.
editingNotes: Keep flags accurate against the CLI implementation (apps/cli/src/commands/plugin.ts, apps/cli/src/commands/marketplace.ts) and the server plugin service; a CLI test asserts every `pult plugin` and `pult marketplace` subcommand and flag appears in this chapter. Each bundled plugin gets a two-to-three-line summary here; its manual lives in the plugin's own skill. The full authoring reference is the pult-plugin-authoring builtin skill.
---
Plugin commands

A Pult plugin is a TypeScript package that extends Pult with server code, an
optional entry that runs on enrolled hosts, UI, agent skills and tools, and
Pult CLI subcommands. Plugins are full-trust code.

Builtin plugins (`builtin:<name>`) ship with Pult and install automatically.
Official store plugins ship with the app and install on request; third-party
plugins come from marketplaces, Git, npm, or a local path. Plugin state lives
under `<pult-data-dir>/plugins/<id>/` (SQLite database, secrets, logs).

  pult plugin search <query>       Search the store: the bundled official
                                 plugins plus every registered marketplace.
                                 Matches id, name, description, category,
                                 marketplace, or tag; entries with the same id
                                 and source in several marketplaces share one
                                 row. Status shows installed, compatible,
                                 requires a newer Pult version, or `id in use by <source>`
  pult plugin install <entry>      Install an official plugin by name (docs,
                                 memory, tasks, github, ...),
                                 <entry-id>@<marketplace>, a Git repository
                                 URL, a local path, builtin:<name>,
                                 git:<url>[@<ref|semver-range>], or
                                 npm:<package>[@<version|tag|range>].
                                 Installs ask for confirmation; --yes skips it.
                                 --subdirectory <path> or --plugin <name>
                                 selects one plugin of a multi-plugin
                                 repository; --tag-prefix <prefix> scopes a
                                 git: semver range. Installing a local path
                                 for an id already installed from another
                                 path moves it and keeps its settings.
                                 Installs run one at a time as server jobs
                                 that continue if the CLI or app disconnects;
                                 a repeat request joins the active job.
                                 --no-wait starts the job and prints its id
  pult plugin install-jobs         List queued, running, and recently finished
                                 installs (--json for the jobs)
  pult plugin cancel-install <job> Cancel an install: a queued job is dropped;
                                 a running job stops its download or build
                                 and installs nothing, unless it already
                                 started registering, which then finishes
  pult plugin list                 Status, services, schedules, handler timings,
                                 and contributed CLI commands. `pult status`
                                 also names enabled plugins that are
                                 incompatible, failed, or missing
  pult plugin source <id> [--json] Requested and resolved source, subdirectory,
                                 semver range and resolved tag, engine ranges,
                                 install time, and recent activation history
  pult plugin enable|disable <id>  Load or unload an installed plugin. A
                                 builtin you never toggled follows Pult’s
                                 default; an explicit choice persists across
                                 releases. Enable exits 1 with the load error
                                 when the plugin does not start
  pult plugin safe-mode [on|off]   Show or change safe mode. `on` stops every
                                 plugin you installed (official store plugins
                                 included) without changing its enabled
                                 setting; builtins keep running. `off`
                                 restarts them and exits 1 if any fail.
                                 Installs and updates of stopped plugins are
                                 refused until it is off
  pult plugin reload [id]          Restart plugins on their current sources.
                                 Exits 1 when one does not come up (the
                                 previous instance is kept or degraded)
  pult plugin config <id> [set <key> <value> | unset <key>]
                                 Show or change a plugin's declared settings.
                                 Running plugins receive changes live; a
                                 plugin waiting for configuration retries
  pult plugin logs <id> [-n N] [-f]  Print (or follow) a plugin's log: pult.log
                                 output plus its load, handler, service and
                                 host-worker failures
  pult plugin run <id> [args...]   Run a plugin command explicitly (also works
                                 when a core command owns its name)
  pult plugin token <id> [--rotate]  Print the token for a plugin's
                                 token-authenticated HTTP routes; --rotate
                                 replaces it
  pult plugin remove <id>          Uninstall and delete the plugin's settings,
                                 secrets, stored files, and schedules (local
                                 path sources stay on disk; builtin removals
                                 are remembered)
  pult plugin prune [--dry-run]    Delete cached git:/npm: plugin versions no
                                 installed plugin uses (left by earlier Pult
                                 releases, rolled-back updates, or
                                 interrupted operations) and leftover cache
                                 directories, and print what was freed.
                                 Updates and removals already delete what
                                 they replace. Never touches a running
                                 version or a local path source. Also in the
                                 command palette

  pult marketplace list            Display name, source, entry count, and last refresh
  pult marketplace refresh [name]  Re-read the bundled catalog. A failed refresh
                                   keeps the last valid catalog and exits non-zero.

Installed plugins and their settings also appear under Settings → Installed
plugins.

Plugin CLI commands

A plugin can register one top-level `pult` subcommand (for example
`pult github …`); run it like any core command. Core command names win on a
collision, and `pult plugin list` then shows the `pult plugin run <id>` form.
Inside agent threads the generated `plugin-commands` skill lists every
available plugin command. Most plugin commands accept `--json` and `--help`.

Bundled plugins

Each bundled plugin documents its commands and behavior in its own skill.

- Push notifications (builtin) delivers thread activity to desktop, web, and
  mobile. The `push-notifications` skill covers levels, Mac sounds, permission,
  focused-window and at-the-computer behavior, answering from notifications,
  and test delivery.
- Prompt Library (builtin, disabled by default): enable with
  `pult plugin enable pult--prompt-library`. Open **+ → Prompts…** or press
  **Ctrl+R** to search, preview, star, and insert prompts. Its commands and
  behavior are documented in the `prompt-library` skill.
- Custom instructions (builtin): up to 4,096 characters saved under
  Settings → Custom instructions are added to every agent task on this host.
  `pult instructions get`, `pult instructions set <text...>`, and
  `pult instructions clear`.
- Keep Awake (builtin): prevents idle sleep on selected macOS and Windows
  hosts while agents work. Threads waiting for input allow idle sleep. The status command reports the sleep state and active thread count for each selected host.
  `pult keep-awake status|enable|disable [--json]`, `pult keep-awake hosts all`,
  or `pult keep-awake hosts <host-id>...`.
- Concurrency limit (builtin): caps running threads overall and per host, and
  queues agent git pushes that run a pre-push hook.
  `pult concurrency-limit status|global|host|push`; see the
  `concurrency-limit` skill.
- Provider retry (builtin): queues an automatic retry after provider
  overloads, server or connection errors, and subscription-window limits.
  `pult provider-retry status|explain|retry|cancel`; see the `provider-retry`
  skill.
- Thread list (builtin): owns the sidebar's layout preferences, synced to
  every window. `pult thread-list prefs list|get|set|reset`; see the
  `thread-list` skill.
- Secrets (builtin): `pult secret request <NAME...> --write-env <path>` collects
  credentials through a secure form into a dotenv file without exposing them
  to the agent; see the `secrets` skill.
- Inline previews (builtin): shows an HTML page inline in a reply, from a
  fenced `inline-vis` code block or a `::inline-vis{file="demo.html"}`
  workspace or thread-storage file; see the `inline-vis` skill.
- MCP server (builtin, disabled by default): `pult plugin enable pult--mcp` lets
  ChatGPT, Claude, or another MCP client control Pult; an approved app can
  run any Pult CLI command. `pult mcp status|clients|revoke`; see the `mcp` skill.
- Storage & retention (builtin, disabled by default): enable with
  `pult plugin enable pult--storage-retention`. Owns thread retention policies
  and machine storage cleanup through its sidebar panel and `pult storage`
  commands; see the `storage-retention` skill.
- Automations (builtin): recurring or one-shot agent prompts, stored server
  scripts, and agents that start for new events (`--watch-script`).
  `pult automation create|list|show|update|pause|resume|run|runs|delete`;
  see the `automations` skill.
- Memory (official, `pult plugin install memory`): durable cross-provider
  agent memory. `pult memory catalog|search|get|add|update|forget|history`;
  see the `memory` skill.
- Docs (official, `pult plugin install docs`): document vaults with a
  pull/edit/push loop and reviewable proposals.
  `pult docs vaults|list|read|pull|status|push|propose`; see the `docs` skill.
- Tasks (official, `pult plugin install tasks`): a task tracker with agent
  delegation. `pult tasks show|list|comment|update|attach`, and
  `pult tasks --help` for the rest; see the `tasks` skill.
- Modal sandboxes (official, `pult plugin install environment-modal-sandbox`):
  reusable Modal cloud machines. `pult modal account inspect`,
  `pult machine create --provider modal-sandbox`, and `pult modal image|sandbox`;
  see the `modal-sandboxes` skill.
- Tailscale (bundled): reach Pult at
  `https://<machine>.<tailnet>.ts.net` through Tailscale Serve, set up in one
  click, and offer that address as the `tailscale` machine access provider.
  `pult tailscale connect|status|qr|setup|teardown [--json]`; Connect can start a
  private userspace service on macOS and completes Serve after sign-in. See
  the `tailscale` skill for phone QR codes and session lifetime.

Multi-plugin repositories

One repository can hold several plugins, each an ordinary plugin directory
with its own package.json. An optional `.pult/plugins.json` collection manifest
indexes them:

  {
    "$schema": "urn:pult:schema:plugins:v1",
    "schemaVersion": 1,
    "name": "acme-plugins",
    "plugins": [
      { "name": "sidebar", "source": "./plugins/sidebar" },
      { "name": "status", "source": "./apps/status" }
    ]
  }

Every source is a repository-relative directory starting with "./"; absolute
paths, "..", the repository root, duplicate names, and unknown fields are
rejected. The file is an index only: identity, branding, entry points, and
engine ranges stay in each plugin's manifest.

  pult plugin install git:github.com/acme/repo@main --plugin sidebar
  pult plugin install git:github.com/acme/repo@main --subdirectory plugins/sidebar
  pult plugin install path:/work/repo --plugin sidebar

--subdirectory works without a collection manifest; --plugin resolves a name
from .pult/plugins.json. When a repository with a collection manifest is not a
plugin itself and neither flag is given, the install fails and lists the
entry names. Pult stores the subdirectory so it can reload or remove a plugin individually.

Bundled catalog

**Bundled with Pult** lists the plugins shipped with the app. The stable
catalog identifier is `pult-official`. `pult marketplace list --json` includes
the identifier for scripts. `pult plugin search <query>` searches the catalog,
and `pult plugin install <id>` installs an entry. To install an external
plugin, use its direct local, Git, or npm source.


Local path plugins

Edit a local path plugin in place and run `pult plugin reload <id>`, or move it
with `pult plugin install path:<new dir>`. Both keep its configuration. Before
Pult deletes a thread's storage folder or removes a managed workspace such as
a worktree, it copies any path plugin installed from inside it to
<dataDir>/plugins/<id>/preserved-source. The plugin's `sourceNotice` reports the
new path in `pult plugin install`, `pult plugin list`, and Plugin details.

Managed git:/npm: installs refuse engines.pult and engines.pultPluginSdk
mismatches, manifest and artifact identity mismatches, and ids reserved by
bundled plugins. Git and path installs build the plugin on install (git
sources need `git`; Pult ships its own npm), and a build failure fails the
install. npm packages must ship their prebuilt app and host bundles.

Git semver ranges

A git source can track releases over the repository's tags:

  pult plugin install git:github.com/acme/repo@^1.2.0
  pult plugin install git:github.com/acme/repo@semver:^1.2.0
  pult plugin install git:github.com/acme/repo@^1.2.0 --tag-prefix notes/

Pult keeps tags named [<tag-prefix>]vX.Y.Z and installs the highest one the
range allows. Prereleases are excluded unless the range names one. Without
--tag-prefix tags are repository-wide (v1.2.3); with it they version one
plugin (notes/v1.2.3).

Pult records the selected tag and its commit. If that tag later points at
another commit, Pult refuses it and names both commits; remove and reinstall
the plugin to accept the new commit.

A bare spec that reads as a range (`^1.2.0`, `1.x`, `>=1 <2`) resolves over
tags only when no branch or tag has that literal name; when one does, the
install fails and asks you to choose `@semver:<range>` or `@ref:<name>`. Bare
version tags such as `v1` and `v1.2.3` are always the literal tag.

Authoring a plugin

  pult plugin new <name>           Scaffold ./pult-plugin-<name> (backend, sidebar
                                 page, `pult <name>` command, skill) and install
                                 its npm dependencies; no server required
  pult plugin install .            Register the directory in place
  pult plugin dev [path]           Watch sources, rebuild, and reload the
                                 installed plugin on every save
  pult plugin build [path]         Compile the plugin into dist/; no server
                                 required
  pult plugin types [path] [--check]  Sync the plugin's SDK and shimmed-package
                                 type pins to this Pult; keep the SDK in
                                 dependencies when an entry needs its own
                                 SDK install; --check reports stale pins
                                 and the wrong dependency field
  pult plugin migrate [path] [--yes]  Move a plugin that vendors types/ to the
                                 @pult/plugin-sdk npm package

The full authoring reference (manifest, every API surface, build and release,
testing, and marketplace publishing) is the built-in `pult-plugin-authoring`
skill; in a checkout it lives under plugins/pult-guide/skills/pult-plugin-authoring/.
`plugins/` holds every bundled plugin and `examples/plugins/` holds reference
plugins.

## Inspect plugin RPC

`pult plugin rpc list [plugin-id] [--method <exact-name>] [--json]` lists discoverable methods from running plugins, optionally restricted to one plugin. `pult plugin rpc inspect <plugin-id> [method] [--json]` dumps registration and method descriptions plus input/output JSON Schemas. Copy the relevant schema into your consumer and call the existing plugin RPC endpoint. Discovery is opt-in advertising, not access control; method names may carry versions such as `provider-usage.v1.listResources`.

`pult plugin rpc call <plugin-id> <method> [--input-file <json-path>] [--json]` invokes a method using server-side schema validation. Omitting the input file sends JSON null. Input files avoid putting sensitive values in command arguments. Handler refusals print their code and message and exit non-zero: `forbidden` (403), `not_found` (404), `conflict` (409), or `invalid` (422).
