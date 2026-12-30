# Worktrees, setup scripts, and teardown scripts

When you start a thread in Pult, you can run it in your project's existing
checkout or in a fresh **managed worktree** — a separate working copy on disk
with its own branch. Worktrees let Pult work on multiple things in parallel
without touching your main checkout, and they make it easy to throw away
whatever the agent does without affecting the rest of your work.

You can pair a worktree with a **`.worktreeinclude` file** that lists the local
files each new worktree needs, and with a **setup script** that Pult runs the
first time the worktree is created — useful for installing dependencies,
generating secrets, or anything else you need before the agent starts.
You can also add a **teardown script** that releases resources outside the
worktree before Pult removes it.

## What is a managed worktree?

A managed worktree is a `git worktree` of your project's repo, on a fresh
branch. Under the hood it's `git worktree add` plus some bookkeeping:

- It shares the repo's `.git` state with your main checkout — cheap to
  create, no full clone.
- It gets its own branch so multiple threads can run in parallel.
- It lives at
  `<PULT_DATA_DIR>/plugins/environment-git-worktree/host-data/worktrees/<thread-id>/<repo-name>`
  — for example, `~/.local/share/pult/plugins/environment-git-worktree/host-data/worktrees/thr_abc.../myrepo`.
- Pult removes it once no thread uses it; see [Cleanup](#cleanup).

Worktrees are created by Pult's built-in **Worktree** plugin, which is enabled by
default. Disabling it in Settings → Installed plugins leaves existing worktrees alone
but stops Pult from making new ones: a thread that asks for one waits until the
plugin is running again.

## Start a thread in a worktree

In the app, pick **Worktree** in the environment picker when starting
a thread.

From the CLI:

```bash
pnpm pult thread spawn \
  --project <project-id> \
  --new-environment worktree \
  --prompt "..."
```

Omit `--base-branch` for Pult's smart default. A bare name such as `main` uses
`origin/main` when the local branch is equal to it or behind it, and the local
branch when it is ahead or has diverged. `origin/main` and full refs such as
`refs/heads/main` are used exactly as given.

New worktree branches start at the selected base without tracking it as an
upstream, even when Git's `branch.autoSetupMerge` is enabled. Publish with
`git push -u origin HEAD` to set the upstream to the task's remote branch.
Reusing an existing branch preserves its upstream configuration.

## Copy local files with `.worktreeinclude`

A new worktree checks out tracked files only. Your `.env`, your local
certificates, and anything else git ignores stay behind in your main checkout.

Commit a `.worktreeinclude` file at the root of your repo to list what a
worktree needs. It uses gitignore syntax — one pattern per line, `#` for
comments, `!` to negate an earlier pattern:

```gitignore
# Local credentials the agent needs
.env
.env.*
!.env.example
certs/
```

Pult copies every untracked file in the source checkout that matches a pattern,
after it creates the worktree and before it runs `.pult-env-setup.sh`. Your
setup script can therefore read the copied files.

Pult reads `.worktreeinclude` from the new worktree, so the base branch decides
what to copy even when the source checkout is on another branch. If the worktree
has no `.worktreeinclude`, Pult reads the file from the source checkout.

Contract:

- Pult copies files. It does not create symlinks, and each worktree gets its own
  copy — an edit inside the worktree does not change your main checkout.
- Pult never replaces anything the worktree already has. If the branch tracks a
  file at that path, the tracked file wins and Pult reports the skip.
- Pult skips symlinks in the source checkout rather than copying their targets,
  and it never writes through a symlink in the worktree.
- A pattern that matches nothing, an unreadable file, or a failed copy is
  reported in the provisioning transcript. Provisioning continues.
- Large directories such as `node_modules` are copied file by file, which is
  slow. Install dependencies in `.pult-env-setup.sh` instead.

## Run setup with `.pult-env-setup.sh`

Drop a file named `.pult-env-setup.sh` at the root of your project. If Pult finds
one after an environment provider creates a path it owns (`ownsPath: true`), Pult
runs the script inside that path before handing the thread to the agent. Core
owns this policy for every provider. Attaching a project checkout or personal
workspace (`ownsPath: false`) does not run either hook. Provider-specific
preparation, including `.worktreeinclude` copying, finishes before setup starts.

Use it for anything the agent will need in a fresh checkout — install
dependencies, sync local state, generate tokens, etc. To bring local files in
from your main checkout, prefer `.worktreeinclude` above.

```bash
#!/usr/bin/env bash
set -euo pipefail

pnpm install
```

Contract:

- The script runs with `env bash`, working directory set to the new worktree.
- It gets the daemon's sanitized environment overlaid with your login shell's
  environment (including its `PATH`), plus the variables you configured for the
  machine and project. Teardown gets the same environment.
- In a new worktree, setup starts while the thread's title, and so its branch
  name, is still being generated: HEAD is detached at the base, and Pult creates
  the branch alongside setup. The branch exists before the agent starts. Don't
  read the branch name in setup.
- stdin is closed. stdout and stderr stream into the thread's provisioning
  transcript in the app.
- A non-zero exit, a signal, or a timeout (15 minutes) fails provisioning and
  the thread doesn't start.
- A bash script on every platform. On native Windows Pult runs it with the bash
  that Git for Windows installs and fails with a message naming Git for Windows
  when there is none.

## Cleanup

You don't need to clean up worktrees by hand. The Worktree plugin watches every
worktree it made and removes the ones nothing is using:

- Deleting the last thread on a worktree removes it right away.
- Archiving the last thread starts a five-minute grace period. Unarchive a
  thread within it and the worktree is kept; let it elapse and the worktree
  goes.
- An archived thread keeps running for 30 seconds so Undo can restore it;
  see `pult guide thread-lifecycle`.

Removal runs `.pult-env-teardown.sh` inside the worktree first, then stops
every process whose working directory is inside the worktree — the agent's
provider process, its background jobs (dev servers, MCP servers, `nohup`
jobs), and any process you started there yourself, such as a shell you `cd`'d
into the worktree or an editor terminal. Each process gets `SIGTERM`, then
`SIGKILL` after a short grace period. Then `git worktree remove --force` runs
and the directory is deleted.

Pult then deletes the branch it created for the worktree, but only when nothing
would be lost: no other worktree has it checked out, and every commit on it is
on a remote, a tag, or the base it started from, or the branch was
squash-merged into that base. Otherwise the branch is kept, so work you
committed but never pushed survives the worktree, even if another local branch
also has it. Branches you check out or create yourself
inside a worktree are never deleted, and neither are the branches of worktrees
Pult did not create. Restoring an archived thread whose branch was deleted
recreates it from the remote branch when one exists, or from the base. If you
want to keep uncommitted work, commit and push (or open a PR) from inside the
worktree before letting the thread go, and move your own shells out of the
worktree first if you want to keep them.

## Run teardown with `.pult-env-teardown.sh`

Commit a file named `.pult-env-teardown.sh` at the project root when setup
creates resources outside the worktree. For example, the script can remove a
database, a proxy registration, a container, or a port reservation.

```bash
#!/usr/bin/env bash
set -euo pipefail

docker rm -f "my-project-${USER}"
```

Contract:

- Pult runs the script before calling a provider to remove a path it owns,
  including cleanup after failed setup. Attached paths do not run it.
- Pult runs `env bash .pult-env-teardown.sh` from the worktree before it removes
  the worktree, so the script can read tracked and generated files.
- stdin is closed. Pult records stdout and stderr in the server lifecycle logs.
- The script gets a separate 15-minute timeout.
- A non-zero exit, a signal, or a timeout reports a failure. It never stops Pult
  from removing the worktree.
- The script receives the same sanitized environment as the setup script.
- A bash script on every platform. On native Windows Pult runs it with the bash
  that Git for Windows installs and fails with a message naming Git for Windows
  when there is none.

A server restart does not rerun a hook that already started. An unreachable
daemon leaves cleanup pending for retry.

## If something isn't working

A few quick checks:

1. If worktree creation fails, look at the thread's provisioning transcript
   in the app. Failures from `git worktree add` (dirty source checkout,
   invalid base branch, conflicting branch name) show up there with the exact
   git error.
2. If `.pult-env-setup.sh` doesn't seem to run, make sure it's committed to
   the branch you're working from. A file that exists only in the working
   copy of your main checkout won't appear in the new worktree.
3. If your setup script hangs, remember stdin is closed. Anything that
   prompts for input will time out at 15 minutes.
4. Run `bash .pult-env-setup.sh` manually in a clean clone to verify it works
   outside Pult before debugging through the provisioning transcript.
5. Run `bash .pult-env-teardown.sh` manually before you delete a test worktree.
   Confirm that repeated runs do not fail or remove shared resources.

## Fresh project clones on machines

Core applies the same setup and teardown policy when a project checkout is freshly
cloned onto a new machine and the environment provider reports that it owns the
checkout. `.pult-env-setup.sh` must succeed before the environment is ready.
`.pult-env-teardown.sh` runs before removal with its own 15-minute timeout; a failure
is reported but does not prevent removal. A user-maintained checkout attached to
Pult remains unowned and runs neither hook.

Fresh machine clones do not apply `.worktreeinclude`, because the new host has
no local source checkout; supply local files and secrets through Machine
environment settings. Restoring a machine filesystem does not rerun
`.pult-env-setup.sh`.
