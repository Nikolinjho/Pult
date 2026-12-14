---
name: pult-cli
description: "Inspect or manage Pult projects, threads, and configuration with the Pult CLI."
---

# Pult CLI

Use `pult` for Pult state and actions. `pult guide` is the reference manual; this skill
says where to look and how to use it.

## Start with context

```sh
pult status --json
```

- `pult guide` prints the concepts and the chapter index. `pult guide <chapter>`
  is the full reference for one area.
- `pult guide commands <group>` prints every command in a group with its options.
  `pult <command> --help` shows current flags and defaults.
- references/command-index.md lists every core command path and alias.

## Find the chapter

| Task                                                                    | Read                           |
| ----------------------------------------------------------------------- | ------------------------------ |
| Spawn, hand off, or fork threads; edit a sent message                   | `pult guide threads`             |
| List, inspect, wait on, or open threads                                 | `pult guide thread-inspection`   |
| Message threads, answer interactions, manage queues                     | `pult guide thread-messaging`    |
| Stop, clear, compact, retry, archive, or delete threads                 | `pult guide thread-lifecycle`    |
| Worktree setup hooks, environment inspection, commits, pull requests    | `pult guide environments`        |
| Inspect, reconnect, or manage execution machines                           | `pult guide machines`            |
| Projects, sources, attachments, project files                           | `pult guide projects`            |
| Providers, models, service tiers, custom models                         | `pult guide providers`           |
| Run a command on another machine; dev servers and long-running commands | `pult guide terminals`           |
| Settings, keyboard shortcuts, sidebar preferences, themes, files, voice | `pult guide customization`       |
| What Pult can do; mark features explored                                | `pult guide features`            |
| `AGENTS.md` and skills                                                  | `pult guide agent-configuration` |
| Plugins and marketplaces                                                | `pult guide plugins`             |
| Scheduled work                                                          | the `automations` skill        |
| Built-in browser tabs                                                   | `pult guide browser`             |
| `--json` output shapes and the error envelope                           | `pult guide json`                |
| Writing theme CSS                                                       | references/theming.md          |

A plugin's commands and settings are documented in that plugin's own skill.
`pult plugin list` shows which commands each plugin contributes.

## Command habits

- Resolve names and IDs with a list or show command before mutation.
- Pass the project explicitly. Pass an environment or machine selector when the
  default host is uncertain, and query provider models on the machine that will
  run the thread.
- Keep file paths on the machine that owns the selected workspace.
- Use `--json` when output controls later work. Parse stdout only: a failure
  prints the error envelope on stdout and the message on stderr, so `2>&1`
  corrupts the JSON.
- Read the whole error before running `--help`; it names the missing flag with
  the current ID filled in.
- Pass long or multi-line text with `--message-file <path>` or
  `--prompt-file <path>` (`-` reads stdin). Inside double quotes the shell runs
  backticks and `$(...)` before Pult sees the text.
- Prefer non-interactive commands. Pass `--yes` only for a destructive command
  the user confirmed.
- Inspect real status, logs, and diffs instead of assuming.
- Examples use POSIX shell syntax. In PowerShell, read an environment variable
  as `$env:NAME`, separate commands with `;`, and continue a line with a
  backtick.

## Working with threads

- Give each task one clear owner. Spawn independent tasks separately.
- Give spawned threads clear prompts: objective, constraints, expected
  deliverable, validation to perform, and what to report back.
- Let threads work. Do not poll with shell sleeps or repeated log and status
  reads; use `pult thread wait <thread-id>` when you must block.
- `pult thread tell` steers the active turn by default. Steer for a wrong
  direction, a hard stop, or a critical clarification; use `--mode queue` for
  non-urgent follow-ups. A send reported as `queued` is not a failure; do not
  resend it.
- For a review or fix pipeline, spawn the follow-up with
  `--environment <environment-id>` from `pult thread show <thread-id> --json` so
  it sees the same files.
- To check whether a thread ever received a message, search
  `pult thread log <thread-id> --all`, not the default page.
- `status` is the run state, so an archived thread can read `idle`. Check
  `thread.archivedAt` in `pult thread show <thread-id> --json` before treating a
  thread as live.
- Before retrying a failed thread, read `pult thread show <thread-id> --json` and
  `pult thread log <thread-id>`. Treat a thread the user stopped as intentionally
  stopped unless they ask you to continue.

## Safety

- Only the owner can change a machine's permission limit, in the app. Read it
  with `pult machine show <id-or-name> --json` and ask the user to change it.
- Keep secrets out of command arguments, logs, and transcripts.
  `pult machine env set` reads its value from stdin, and enrollment bundles travel
  through a private file or environment variable. Machine and environment inputs
  are persisted and readable, so they never carry credentials. Do not print
  `serverHeaders`.
- Install a registry skill or plugin by its ID. Never infer an install source
  from a display name.

## Common checks

```sh
pult project list --json
pult machine list --json
pult environment providers --json
pult provider list --environment "$PULT_ENVIRONMENT_ID" --json
pult thread show "$PULT_THREAD_ID" --json
pult thread context --self --json
pult plugin list --json
pult skill list --environment "$PULT_ENVIRONMENT_ID" --json
```

## Completion

Confirm the command result and any affected thread, environment, plugin, or
remote service. Report the stable ID or URL that the user needs next.
