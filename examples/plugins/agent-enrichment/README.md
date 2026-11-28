# pult-plugin-agent-enrichment

The "agent enrichment" hero plugin: no UI bundle, no background services —
its entire surface is agent-facing. It demonstrates:

- **`pult.cli.register`** — a `pult docs` command. Agents run it through bash
  exactly like humans do (`pult docs search <query...>`); the handler runs
  server-side and text-searches the bundled `docs/` folder of markdown files.
  Agents discover it through the server-generated `plugin-commands` skill.
- **`pult.agents.registerTool`** — `docs_search`, the same search as a native
  dynamic tool. Parameters are a zod schema: validated per call (a model's
  bad arguments become a tool error, not a plugin error) and converted to the
  JSON schema providers see. The tool rides the session's `dynamicTools`, so
  it appears on the next thread/turn start.
- **`pult.agents.configure`** — selects `docs_search` and the
  `repo-conventions` skill for standard projects at session resolution time,
  and adds short project/host-specific instructions. Personal-project
  sessions select neither registration.
- **`pult.ui.registerMentionProvider`** — type `@` in the composer and search
  the bundled docs by title; picking one inserts a pill, and the doc's full
  body is resolved at send time and attached as agent-only context.
- **`pult.settings.define`** — a boolean (`caseSensitive`) rendered in Pult's
  settings UI and editable with `pult plugin config agent-enrichment`.
- **`pult.storage.kv`** — caches the last search (`pult docs last` prints it;
  the CLI command and the native tool share the cache).
- **`skills/repo-conventions/`** — the conventional plugin skills directory;
  its static definition is conditionally selected by `pult.agents.configure`.

Dependencies: only `zod`, for the tool parameters. When Pult runs from a
source checkout the import resolves from Pult's own dependencies, so the
plugin works as-is from `examples/`; if you copy it elsewhere, run
`npm install` in the plugin directory first.

## Install

```
pult plugin install ./examples/plugins/agent-enrichment
pult plugin list
```

## Try it

```
pult docs search "conventional commits"
pult docs last
pult plugin config agent-enrichment set caseSensitive true
```

In a thread (next turn start after install): ask the agent to call the
`docs_search` tool, `@`-mention a doc (type `@testing` in the composer), or
just ask about repo conventions — the `repo-conventions` skill is already
available to it.

After editing sources, `pult plugin reload agent-enrichment`.
