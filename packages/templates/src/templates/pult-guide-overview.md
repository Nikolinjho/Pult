---
kind: instruction
title: Pult Guide Overview
summary: System overview and chapter index for the Pult CLI guide.
intent: Orient agents to Pult core concepts and help them find the right guide chapter.
editingNotes: Keep this concise. Concepts only — command details belong in chapter files.
---
Pult is an agent orchestration tool for managing multiple agents.

Core concepts:

- Project — maps to a repository. All threads belong to a project.
- Thread — a single agent conversation. The fundamental unit of work.
- Environment — where a thread runs. Kinds: project checkout or isolated worktree. Multiple threads can share an environment.
- Machine — an execution host where project sources and thread environments live.
- Terminal — a persistent PTY session scoped to a thread, environment, or machine path. Use terminals for long-running commands such as dev servers, and `pult terminal run` to run one command on another machine and get its output and exit code.
- Provider — the agent backend powering a thread (e.g., codex, claude-code). Each provider supports different models.

Threads can have a parent-child relationship. The parent coordinates the child and receives lifecycle notifications when it completes, fails, or is interrupted. Threads without a parent are managed directly by the user.

Context variables set automatically inside a thread environment:

- PULT_PROJECT_ID — current project
- PULT_THREAD_ID — current thread
- PULT_ENVIRONMENT_ID — current environment
- PULT_CLI — absolute path to the daemon-managed `pult` executable (prefer this if bare `pult` is wrong; official entrypoints also re-exec to it)

`pult` is the CLI. Existing `pult` invocations are compatible.
Outside a thread the CLI targets the running Pult app recorded in
`<data dir>/pult-app-runtime.json`; without a running app it falls back to
http://127.0.0.1:38986 and host daemon port 38987. Set PULT_SERVER_URL (or
PULT_SERVER_PORT) and PULT_HOST_DAEMON_PORT only for a deliberate non-default
target; explicit values always win.

Run `pult status` to see your current context (resolved project and thread IDs).
It exits non-zero when the Pult server does not answer (`server_unreachable`) or
does not know the context project or thread (`context_not_found`), after
printing the context it could resolve locally. It also warns when an
enabled plugin is not running (incompatible after a Pult upgrade, failed to load,
or missing); run `pult plugin list` for the detail.

All commands support --json for machine-readable output. With --json a failure
prints `{"ok": false, "error": {code, message, hint}}` on stdout; `pult guide json`
lists the output shape of each command.

Pass long or multi-line text from a file, not inline: `pult thread tell <id>
--message-file <path>` and `pult thread spawn --prompt-file <path>` (use `-` for
stdin). Inside double quotes the shell runs `backticks` and `$(...)` before Pult
sees the message.

Transcribe audio files, such as attached voice memos, with `pult voice transcribe
<path>`. It uses the voice service chosen with `pult settings ai-services`;
`pult guide customization` lists its size limits.

When a command fails, read the whole error: Pult prints the nearest command or
option, the flag to add with the current project, thread, or machine ID filled
in, and the usage line. `pult guide commands <group>` lists every command in a
group with its options on one page. Failures are logged without argument values
to <dataDir>/logs/cli-errors.jsonl; `pult diagnostics cli-errors [--since 7d]
[--clear]` tallies or deletes it, and PULT_CLI_ERROR_LOG=0 turns logging off.

`pult guide features [--new] [--section <section>] [--json]` lists what Pult
can do, grouped like the What's in Pult panel in the navigation rail: each
feature's id, where to find it, its CLI command, and whether you explored it.
`--new` keeps features added since the panel was last opened. `pult guide
features done <id>` and `pult guide features undone <id>` change the explored
mark; the short id works when it is unique. Plugins add entries through
`experimental_features` in their manifest.

To make a repo work with Pult worktrees, run `pult guide environments` for the
repo-level `.pult-env-setup.sh` and `.pult-env-teardown.sh` hooks. Run `pult guide
agent-configuration` for the data-dir and workspace files that customize agent
behavior.

Run `pult guide <chapter>` for command details:

  threads              Spawning, handing off, forking, and editing threads
  thread-inspection    Listing, inspecting, waiting on, and opening threads
  thread-messaging     Messages, interactions, and queued messages
  thread-lifecycle     Stopping, clearing, retrying, archiving, and deleting
  environments         Environment lifecycle hooks, operations, commits, and merges
  agent-configuration  AGENTS.md and skills files that shape agents
  providers            Discovering providers and models
  projects             Project CRUD and sources
  machines             Listing and targeting execution machines, moving the
                       server
  terminals            Persistent PTY sessions across all supported scopes,
                       and running one command on another machine
  browser              Experimental built-in browser tabs and control leases
  customization        Theme, server-backed settings, keyboard shortcuts,
                       sidebar preferences, host files, voice
  plugins              Installing plugins, plugin marketplaces, bundled
                       plugins, and their contributed CLI commands
  json                 The --json contract: output shapes and the error envelope
  commands [group]     Every core command on one page; add a group for options
