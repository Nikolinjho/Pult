---
kind: instruction
title: Pult Guide — Providers
summary: Command reference for discovering providers and models.
intent: Provide complete provider command documentation for agents.
editingNotes: Keep flags accurate against the CLI implementation.
---
Provider commands

Manually choosing a model in a thread also remembers its provider and model for
the next New thread composer. Existing threads open with their own model.

Providers are agent backends (e.g., codex, claude-code). Each supports different models.

  pult provider list [--machine <id-or-name> | --environment <id>]
                                          List available providers
  pult provider models [providerId] [--machine <id-or-name> | --environment <id>]
                     [--project <id>]
    [--selected-model <model-id>]
                                          List models for a provider

Use these before spawning threads if you are unsure which provider or model to use.
`--host` is an alias for `--machine`. Machine and environment selectors are
mutually exclusive because an environment already selects its machine. When no
selector is supplied, both commands intentionally inspect the server machine.
`pult guide threads` describes how `pult thread spawn` picks a default provider and
model.

Some providers read their models and options from the directory they run in
(Pi, and opencode's project-level agents, for example). `--environment` lists
what the provider reports in that environment's directory. `--project` lists
what it reports in the project's checkout on the chosen machine, which is what
a new thread in that project is offered; it cannot be combined with
`--environment`. Other providers answer the same for every directory.

When a provider's models declare options (a mode, an on/off switch), `pult provider
models` lists them under the table with their ids, values and defaults; `--json`
carries them per model as `sessionOptions`. Choose values at creation with
`pult thread spawn --option <id>=<value>` and on an existing thread with
`pult thread options --set <id>=<value>`. A model may accept only some values
(`fixed: true` on an on/off option, or a shorter `values` list): a spawn
without `--model` starts on a model that fits the chosen options, and a spawn
whose `--model` cannot run with them is refused with the name of one that can.

Service tiers are provider-defined ids. `pult provider list --json` reports each
provider's `serviceTiers` ({id, label, description?}); `default` always means
the provider's standard tier. A model may narrow that list: `pult provider
models` shows a Service tiers column, and `--json` reports
`supportedServiceTiers` per model (absent when the provider does not report
tiers per model, in which case the model accepts every tier the provider
lists). Pass a tier id to `--service-tier`; a tier the provider does not list
is rejected.

Model lists answer from the machine's last stored list. A request for a list
more than a minute old starts a background refresh, and open model pickers
update when it changes the list. The first request after a quiet period can
therefore return a list that is hours old. A provider whose refresh keeps
failing or timing out keeps answering from its last stored list.

When no list can be served, pult provider models prints the failing provider,
the failure code, and the underlying host message on stderr, then reports the
empty catalog on stdout. The model pickers show the same underlying message
beneath their summary line.

Enabling and disabling providers

Manage agents in Settings → Providers. Install provider plugins in Settings →
Plugins.

  pult provider disable <id>
  pult provider enable <id>
  pult provider list --all

Disable hides one provider from pickers and the ordinary list and rejects new
sessions and turns. It preserves its CLI, plugin, siblings and thread history;
in-flight turns can finish. Enable also enables its supplying plugin if needed,
while preserving other providers' individual opt-outs. list --all shows the global
catalog including disabled plugins, without machine/environment selectors.
SDK: providers.catalog() and providers.setEnabled({ providerId, enabled }).
Enable restores automatic discovery, so installed-only agents again appear only
where their CLI is installed. Disabling the default clears its selection; new
threads use the next enabled provider in saved order, including in projects whose
last-used provider is disabled. Explicit or existing-thread choices never
silently switch.

Provider-native memory can be controlled on the Settings → Plugins → Codex
provider and Settings → Plugins → Claude Code provider pages, or with
`pult plugin config provider-codex set memoryEnabled false` and
`pult plugin config provider-claude-code set memoryEnabled false`. Codex memory
controls both recall (`memories.use_memories`) and future generation
(`memories.generate_memories`). Claude Code memory controls native auto-memory
reads and writes (`autoMemoryEnabled`). Both preferences default on and apply
when a provider thread is started, resumed, or forked; they do not interrupt
an active turn. These settings are separate from Pult's optional Memory plugin,
an official plugin bundled with the app.

Codex delegates authorized tasks to Pult child threads by default. Each child
shares the calling thread’s workspace and reports its result to that parent.
Turn off **Disable provider subagents** to restore native Codex tools. Enabling
this setting for Claude Code removes its native Agent, Task, ListAgents, and Workflow tools. Claude uses Pult child threads for authorized
delegation, including a Subagent-Driven execution choice, without asking for
permission again. Disabling native subagents alone does not authorize delegation.
The Claude Code preference defaults off. Both preferences apply
when a provider thread is started, resumed, or forked; they do not modify the
provider's global configuration.

Claude Code's native Workflow tool can be disabled separately on its provider
page. Workflow is available only when both Disable provider subagents and
Disable Workflow tool are off. This preference also defaults off and applies to newly started, resumed,
or forked provider sessions. Claude Code plugin settings (`disable1MContext`,
`chromeEnabled`, `artifactsEnabled`, `sandboxEnabled`,
`fullAccessApprovalsEnabled`, `commandDescriptionsEnabled`) are set with
`pult plugin config provider-claude-code set <key> <value>` and documented in the
claude-code-provider skill.

Automatic retries after provider overloads, server or connection errors, and
subscription-window limits come from the bundled Provider retry plugin
(`pult provider-retry status`); see `pult guide plugins`. For a manual retry of a
failed turn, use `pult thread retry`.

Known ACP agents can appear automatically when their CLI is installed on the
host. For example, opencode, omp, Grok Build's grok CLI, or Hermes' hermes CLI
on PATH appears as provider acp-opencode, acp-omp, acp-grok, or
acp-hermes-agent. The acp-provider skill covers OpenCode launch settings,
OpenCode Go usage, and per-agent compaction support.

Pult indexes the native user and project skill roots for Codex, Claude Code, Pi,
Cursor, OpenCode, omp, Grok Build, and Hermes Agent. This includes compatibility
roots such as .agents/skills and .claude/skills when the provider supports them.
It also includes project ancestor roots for providers that search to the Git
repository root. Configured Pi, omp, Grok, and Hermes directories are included.
Enabled provider plugins also contribute skills to the selected provider's `/`
command menu. `pult skill list` shows the native skills of every enabled,
installed provider that declares skill roots. Each skill's providers field names
every such provider that reads its file; a file that more than one reads (for
example under ~/.agents/skills) is listed once, as shared.

ACP agents (acp-*), including custom agents set in the ACP providers plugin's
customAgents setting, are documented in the acp-provider skill.

Top-level customModels in the app data-dir config.json adds extra picker
entries. Each entry has a providerId (a built-in provider id or any acp-*
provider id), a model id, and an optional displayName. Pult skips an invalid
entry with a warning. The entry then appears in pult provider models output and
in the model picker, but the provider must still accept the id: claude-code
and codex accept unlisted ids, while an ACP agent can reject an id it does
not know at session start. OpenCode rejects unlisted ids, so add an OpenCode
model to the OpenCode config instead. Edit the JSON and run pult-app config
refresh; there is no set/unset CLI surface. The streamerMode
General setting hides every entry from these lists; see the customization
chapter.

Use top-level sharedSkillRoots for one provider-neutral skill collection. The
user and project paths use the same relative-path rules. Pult indexes these roots
as read-only sources. It then injects the selected skills into all providers.
The Pult user and project roots keep higher precedence than matching shared roots.

Use --selected-model to discover an unprobed model's reasoning choices and
include a selected-only model; ACP probes only that model and caches the result.
Each model reports reasoningDiscovery: unknown means its choices have not been
discovered yet, and known with an empty supportedReasoningEfforts list means it
has no selectable reasoning levels. Sending never waits for discovery. When the
cached catalog lists a model without the thread's reasoning level, Pult leaves
reasoning out of the provider request and the agent keeps its own setting.
