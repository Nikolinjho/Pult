# Pult guide

Shows What's in Pult and controls the Pult introduction and bundled agent
skills in Settings → Installed plugins → Pult guide. The plugin and
its settings default to enabled, except `sharedChildEnvironment`.

## What's in Pult

A navigation entry with a catalog of Pult's features, grouped by section, with
an "Explored X of N" progress bar. Each feature says what it does and where it
lives; expanding it shows its CLI command, **Show me** (which runs the quick
palette action that opens that place, when one is available) and **Mark
explored**. Search, **All**, **New** and **Not explored** narrow the list.

The entry's badge counts features added since the panel was last opened that
you have not explored; turn it off in Settings → Appearance → Badge for new
features. A feature also becomes explored when you first open the place its
manifest names in `exploredOn`: the MR dashboard and Automations pages, the
Diff tab, and the Providers, Remote access and Appearance settings pages.

Every enabled plugin contributes its own entries through
`pult.experimental_features` in its manifest; Pult features without a plugin
are declared in this plugin's manifest. `pult guide features` prints the same
catalog (`--new` and `--section` narrow it), and
`pult guide features done <id>` or `undone <id>` changes a mark.

## Introduction and skills

- `introduction`: send the CLI, thread, and link instructions.
- `sharedChildEnvironment`: tell agents to start child threads for code work in
  the parent thread's environment, so the parent's Diff tab shows every change.
  Off by default. It works independently of `introduction`.
- `skills`: make the selected bundled skills available.
- `pultCli`: include `pult-cli`.
- `pluginAuthoring`: include `pult-plugin-authoring`.
- `skillCreator`: include `skill-creator`.

Use `pult plugin config pult-guide set <key> true|false` from the CLI, or
`pult.sdk.plugins.updateSettings({ pluginId: "pult-guide", values: { ... } })`
through the SDK. Changes apply when agent configuration is next assembled;
they do not erase instructions from an existing conversation.

Disabling the plugin removes its instructions and all three skills. The
settings affect this plugin's copies, not independently installed user or
provider skills. Other plugins keep their own skills. The generated
`plugin-commands` skill continues to describe enabled plugin commands.
