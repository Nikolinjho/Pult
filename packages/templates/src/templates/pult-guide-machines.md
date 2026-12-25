---
kind: instruction
title: Pult Guide — Machines
summary: Command reference for listing and targeting execution machines.
intent: Explain execution-machine discovery and selection from the CLI.
editingNotes: Keep the user-facing noun machine; internal APIs and types use Host.
---

Machine commands

A host is an identity and daemon connection. A machine is a host with a
provider-owned lifecycle. The local host has no machine provider. Every other
host is a machine, including existing machines enrolled with the built-in
`manual` provider (Manual machine setup). Settings → Machines lists
registered machines and provides their management and reconnect actions.

One machine runs the Pult server. It stores threads, the database, and settings,
and every other machine and app connects to it. Settings → Machines badges it
`server` once there are several persistent machines, and `pult machine list` shows
`server` in its Role column. Keep the server machine on: while it is asleep or
off, nothing can reach Pult and running threads may stop. The server machine
cannot be removed.

The server listens on loopback by default. Remote execution machines need
a reachable server URL, such as a private Tailscale Serve address.

  pult machine list                         List persistent machines with role, ID, type,
                                          connection status, and relative last-seen time
    --all                                 Include disposable provider sandboxes
    --json                                Print the raw host list
  pult machine providers                    List installed machine providers
    --json                                Include inputs schemas and policy
  pult machine create --provider <id>       Create a standalone machine
    --key <idempotency-key>               Reuse this creation on retries
    --inputs <JSON>                       Non-secret provider inputs
    --no-wait                             Return the creating host ID immediately
    --json                                Print the created machine as JSON
  pult machine enroll --bootstrap-file <path>
    --bootstrap-env <NAME>                Alternative private bundle source
  pult machine show <id-or-name>            Show machine details
  pult machine rename <id-or-name> <name>   Rename a machine
  pult machine retry-update <id-or-name>    Retry a pending daemon update now
  pult machine reconcile <id-or-name>       Reconcile compute with core’s recorded state
  pult machine suspend <id-or-name>         Suspend a provider-managed machine
  pult machine resume <id-or-name>          Resume a machine (already active is a no-op)
  pult machine retry-cleanup <id-or-name>   Retry failed teardown now with a fresh retry budget
  pult machine remove <id-or-name> [--yes]  Revoke and remove a machine
    --force                               Finish removing a disconnected machine whose
                                          environment cleanup failed; the provider's
                                          removal still runs
  pult machine provider-cli status <machine>
  pult machine provider-cli install <machine> <provider-id>
    --action <install|update>

`pult machine show` includes `threadStorageRootPath` from the latest daemon
session without waking the machine (null before the first session).
`pult machine list --json` includes lifecycle phase, progress, and any suspension
or resume error.

Each machine has a permission limit: the highest permission mode any thread on
that machine can run with. The default is Full Access. A thread that asks for
more resolves down to the limit, and a provider that supports no mode under the
limit cannot run there. Set it in Settings → Machines → the machine → Permission
limit. There is no CLI or SDK command to set it, and a paired machine cannot set
it for any machine, so a sandbox machine can stay at Full Access while your
laptop stays lower. `pult machine list --json` and `pult machine show` report the
current limit.

Standalone create does not create a thread or workspace. Omit inputs to use the
provider defaults; supply JSON when its schema requires additional values. Omit
`--key` to let the server generate one, or supply a stable key for retries.
Creation is durable: `--no-wait` returns the creating host ID immediately;
otherwise the CLI polls that host until active. SIGINT stops following and
exits 130 while creation continues. `pult machine list` includes machines still
being created. Use `pult machine show <host-id>` to inspect progress and
`pult machine remove <host-id>` to cancel and clean up. The SDK provides
`hosts.experimental_create`; pass `wait: false` to receive the creating host and
poll it with `hosts.get`. Aborting a caller signal never cancels the server
operation. A connected daemon does not yet imply an agent-ready checkout and
authenticated provider: thread startup does not install or update agent CLIs or
probe authentication, so use `pult machine provider-cli` for that.

Suspend and resume are available only when the machine provider implements
both operations. Suspending interrupts active turns and closes terminals before
saving; interrupted turns are never reported successful, so submit a new turn
after restore. `pult machine suspend` polls until the machine is paused, and
`pult machine resume` waits for the provider restore; resume does not rerun
environment setup. `pult machine reconcile` / `hosts.experimental_reconcile` is an
explicit request, not a timer: for a machine core records as suspended, it runs
the provider's save-and-stop operation, and the CLI polls until completion.
Active machines and lifecycle operations already in progress are left alone.
Failed provider teardown retries after 1, 2, 4, and 8 minutes. After five
failed attempts the machine needs recovery: its lifecycle message starts with
"Needs recovery", `lifecycle.teardown.needsRecovery` is true, `pult machine list`
prints a retry-cleanup hint, and teardown keeps retrying once an hour so an
orphaned cloud machine is still deleted. A machine waiting on an environment
whose cleanup needs recovery also needs recovery: it shows that environment's
message, `lifecycle.teardown.blockedByEnvironmentId` names the environment, and
`pult machine list` tells you to run `pult environment cleanup <id> --recover`. Retry cleanup is
accepted only for a retiring machine whose provider teardown failed; it resets
the five-attempt budget and retries now. `pult machine remove` and
`pult machine retry-cleanup` (`hosts.delete`, `hosts.experimental_retryCleanup`)
answer `progress: "complete"` once the machine is gone and `"in-progress"` while
teardown is still running; both exit 0. When the provider teardown or
environment cleanup fails they fail with `machine_teardown_failed` (HTTP 502)
and exit non-zero; the machine stays removing and Pult keeps retrying the
teardown on that schedule. `pult machine remove --force` / `hosts.delete({ hostId, force: true })`
finishes removing a persistent machine that is disconnected and whose
environment cleanup failed, for example because the computer no longer exists:
it marks the machine's environments destroyed without running their teardown on
the machine (files stay on its disk), then runs the provider's removal and
revokes the machine. It is refused (409) while the machine is connected,
before teardown has failed, or when no environment cleanup is blocking removal;
use retry cleanup then.

Machines installed from Settings run as launchd or systemd services with
`--auto-update`: when the server is upgraded, each daemon updates its private
Pult install to match and restarts. A daemon never downgrades. Use Settings →
Machines or `pult machine retry-update` to retry a failed update now. To opt out,
remove `--auto-update` from the launchd plist or systemd user unit and reload
that service; foreground `pult-app host-daemon` runs leave it off unless you pass
`--auto-update`.

Application logs rotate in `logs/server.N.log` and `logs/host-daemon.N.log`
under the selected data directory. Startup errors, crashes, and other output
that bypasses the logger are appended to `logs/server-stdio.log` and
`logs/host-daemon-stdio.log`; a file over 10 MB is renamed to `-stdio.1.log`
when its service starts. Follow them with `tail -F`.

Server sweeps

The server retries background sweep items that fail (for example an
environment cleanup step or a retention pass) after 1, 2, 4, 8, 16, 32, and 60
minutes. After eight failed attempts an item needs recovery: it keeps retrying
once an hour, and the first success clears it. `pult server sweeps retry` gives it
a fresh budget and runs it on the next sweep. Other items keep running.

  pult server sweeps                        List failing sweep items and their state
    --json                                Print machine-readable JSON output
  pult server sweeps retry                  Run every item that needs recovery again
    --json                                Print machine-readable JSON output

SDK: `experimental_server.sweepFailures()` and
`experimental_server.retrySweepFailures()`.

Updates commands

Inspect and apply provider CLI updates across connected machines.

  pult updates [status]                     Show provider CLI update status
    --machine <id-or-name>                Limit to one machine (including a sandbox)
    --json                                Print the status as JSON
  pult updates apply                        Run available provider CLI installs and updates
    --machine <id-or-name>                Limit to one machine
    --json                                Print per-target results as JSON

`pult updates apply` exits nonzero if an install fails or the status of a
connected machine's provider CLI cannot be read.

Targeting machines

Machine selectors accept either an exact machine ID or an unambiguous machine
name. `--host` is an alias for `--machine`.

  pult thread spawn --project <id> --machine <id-or-name> --prompt "..."
  pult thread spawn --project <id> --new-machine <provider-id> --prompt "..."
    --machine-inputs <json>
  pult project create --name "..." --root <path> --machine <id-or-name>
  pult project source add <projectId> --machine <id-or-name> --path <path>

For thread spawning, machine targeting works with an unmanaged workspace path,
a new managed worktree, or the personal workspace. Do not combine it with an
existing environment ID: the reused environment already selects its machine.
`--new-machine` creates through a machine provider and always needs an explicit
`--environment-provider <id>`; machine providers do not choose an environment.
Use `--environment-inputs <json>` for workspace configuration, separately from
`--machine-inputs <json>`. Machine inputs are persisted and readable by
plugins; never put secrets there. Store credentials in plugin settings and pass
only non-secret configuration or references.

An environment provider that composes its own machine, such as
`modal-sandbox`, chooses that machine:
`pult thread spawn --project <id> --environment-provider modal-sandbox --prompt "..."`
creates the machine, prepares the project checkout, and runs environment setup.
Machine selectors are refused, and `--machine-inputs <json>` configures the
machine (for example `{"preset":"Large","image":"Node 22"}`). Progress and
failures appear in the thread's provisioning details; if cloning fails, the
machine remains available for retry or explicit removal.

When `--new-machine` or a composed provider needs a project checkout, core
clones the project's Git remote and registers a source on the new machine
before creating the environment. Existing sources are reused, and a completed
checkout whose remote matches is registered instead of cloned again; a
conflicting target is refused. Pult owns a checkout it cloned (here or with
`project source add --clone`), so environments in it run `.pult-env-setup.sh`
and `.pult-env-teardown.sh`. The project needs a Git remote and the machine needs
Git access to it. Choosing Personal workspace does not clone a project.
Standalone `pult machine create` does not set up a project source and remains
available until explicitly removed. Machines created for threads retire after
their last live thread is archived when the provider declares them ephemeral.

For project creation and sources, `--root`/`--path` refers to a path on the
selected connected machine. Omit the selector to keep the existing local CLI
machine fallback (normally the server machine). Pass `--clone` to source add
instead of `--path` to clone the project's Git remote there; `--remote-url` and
`--target-path` optionally override the clone inputs.

## Server access

Set Machines → Server URL reachable by machines, or run `pult settings general
machineServerUrl https://pult.example.com`. An unset value uses PULT_EXTERNAL_URL.
Set Default machine access with
`pult settings general defaultMachineAccess direct` or `tailscale` (with the
Tailscale plugin enabled). `null` uses the provider of the earliest-installed
plugin, or direct when none is registered. `pult settings show --json` includes
provider availability and the effective selection.

For iPhone access, use **Settings → iPhone**: click the tree to show the QR code
and scan it to open the HTTPS address in Safari from a device on the same private tailnet.

## Remote access (sign-in gate)

Remote access lets a phone or browser outside the tailnet open Pult through a
public route such as Tailscale Funnel. Pult then listens on a second loopback
port that only accepts signed-in devices; the main port stays loopback-only and
keeps working without sign-in for this machine, the desktop app and the CLI.

- `pult remote status [--json]` shows whether the listener runs, the sign-in
  gate is active, and which public addresses are registered.
- `pult remote enable` / `pult remote disable` start or stop the listener.
  Disabling it cuts every public route immediately.
- `pult remote sign-in-link [--json]` prints a one-time link that signs a
  device in at once, without a password or approval. It works once, for 2
  minutes, and gives full access, so never share it. `pult tailscale qr`
  shows such a link as a QR code while Funnel is on. A public address must be
  registered first.
- `pult remote password set` prompts for the sign-in password (at least 12
  characters); `--stdin` reads it from stdin. Never pass it as an argument.
  A password is optional. `pult remote password clear` removes it; QR codes
  and passkeys keep working.
- A device that signs in with the password shows a six-digit code. Pult on
  this machine asks to allow it; or run `pult remote devices`, then
  `pult remote approve <code|id>` or `pult remote deny <code|id>`.
- `pult remote revoke <id>` signs a device out and removes its passkeys.
- Passkeys are added from the signed-in device ("Use Face ID next time");
  `pult remote passkey list` and `pult remote passkey remove <id>` manage them.
- `pult remote audit [--limit N]` lists sign-ins, approvals and denied
  requests. `pult remote unlock` lifts the lockout after repeated failures.

Sessions last 30 days and end after 7 idle days. Settings → Remote access shows
the same controls. Turn on the public route with `pult tailscale funnel-on`.

## Back up and restore Pult data

  pult server export --out <file>      Export the running Pult server
  pult server import <file>            Restore an archive into a local data directory
    --data-dir <dir>                 Target data directory
    --json                           Print the result as JSON

The gzip archive contains server data, including the database, settings,
attachments, credentials, and plugin secrets. Keep the file private. It is
unencrypted and saved with mode 0600. Export is also available through
`sdk.experimental_server.export`.

Import runs offline. Use a data directory without `pult.db` or a running server.
The default is `PULT_DATA_DIR` or `~/.local/share/pult`. Start Pult.app with `PULT_DATA_DIR` set to the restored
directory. An archive made by a newer server requires that version or newer.
Retrying an interrupted import rolls back the partial copy first.

## Local daemon lifecycle

Reconnect a disconnected machine whose server access or host key was revoked
or became stale, without changing its Pult host ID:

  pult machine reconnect <id-or-name>       Print a short-lived reconnect command and wait for reconnection
                                          (refused for a connected machine)
    --json                                Print the command and expiry without waiting

Run the printed command on the affected machine; if it fails, run it again. The
machine re-enrolls with a new host key and server access and restarts its
daemon service. Environments, workspaces, and thread associations are kept. The
command reuses the data directory the daemon last reported (an explicit
`PULT_DATA_DIR` takes precedence) and refuses a directory that does not hold this
machine. The server's own machine cannot be reconnected this way.

`install-machine.sh --start|--stop|--uninstall --host-id <id>` starts, stops, or
removes an owned local installation; optional `--server-url <url>` and
`--data-dir <path>` (or `PULT_DATA_DIR`) assert the expected installation, and a
mismatch refuses the operation. Stop and uninstall succeed when no matching
installation exists; start requires one. They refuse the default Pult data
directory. `install-machine.sh --adopt --data-dir <path>` installs the service
for a directory that is already enrolled. These are local primitives:
`pult machine remove` asks the server to remove the provider resource, and
`pult machine suspend` invokes provider suspension.

## Enroll a preinstalled machine

`pult machine enroll --bootstrap-file <path>` or `pult machine enroll --bootstrap-env <NAME>` consumes a private enrollment bundle prepared by core. Supply exactly one source. The environment variable is removed from the CLI process after reading it; files remain under the caller's ownership. Neither command prints the bundle or credentials.

The CLI refuses another host or server identity in the selected machine directory. Repeating enrollment with the same persisted identity succeeds, including after the original bundle expired. Machine data defaults to `~/.pult-machines/<server-host>`; `PULT_DATA_DIR` can select another isolated machine directory, but enrollment refuses the default `~/.pult` directory unless its `host-id` already names this machine.

The installer accepts `--bootstrap-env <NAME>` and installs a private CLI at `~/.local/bin/pult` without replacing an existing path; non-login transports can use `command -v pult` with `~/.local/bin/pult` as a fallback. On a systemd host whose user bus is unreachable, installation fails before enrolling; containers and machines without systemd as init run a detached daemon. `PULT_INSTALL_SKIP_SERVICE=1` leaves a detached daemon that does not start after reboot.

## Existing machines

`pult machine create --provider manual` waits for a private enrollment command,
prints it once with its expiry, and follows the host until the daemon connects.
Run that command on the target machine; it installs Pult if needed. The CLI
prints a command for macOS and Linux and a PowerShell command for Windows.
Treat it as a credential. It cannot be renewed and does not survive a server
restart: after it expires, remove the machine and create it again (the app
offers Generate new command). Server access is resolved through the selected
default access provider. `--no-wait` returns the creating host ID.

On Windows, the command installs under
`%USERPROFILE%\.pult-machines\<server-host>`, starts the daemon at sign-in, and
needs Node.js 22.19 or newer on PATH. Manage it with
`node <machine-dir>\install-machine-windows.mjs --stop|--start|--uninstall --host-id <id>`.

Use `pult machine show <host-id>` to recover progress and
`pult machine remove <host-id>` to cancel and revoke enrollment/access. Stopping
the CLI or closing the dialog only stops following; creation continues.
Manual machines never idle-suspend or automatically retire and do not expose
suspend/resume. Removing one revokes its server access without executing on the
machine. Run the original installer with `--uninstall --host-id <host-id>` on that box, with its
original `PULT_DATA_DIR` if explicitly configured, to remove its installation.

## Machine environment

  pult machine env list [--project <id>] [--json]
  pult machine env set NAME [--project <id>] [--note text] [--json]
  pult machine env unset NAME [--project <id>] [--json]

`set` reads the value from stdin, removing one trailing newline; values are
never accepted in argv and never returned by list or set. List masks all values,
includes built-in GitHub health, and for project scope includes inherited
global rows. Set and unset update one variable atomically. SDK:
`system.machineEnvironment()` and `system.replaceMachineEnvironment({ variables })`;
replacement is atomic, so pass every row to retain, using `value: null` for an
unchanged saved secret. Settings → Environment variables (and Project settings →
Advanced settings for one project) edits the same variables; saved secrets can be
replaced but never revealed.

Omit `--project` for global variables. Project overrides follow the project
across machines and worktrees, including the primary host, and override global
values. Empty strings override; unset restores inheritance. User variables
override built-in values on every connected host; agent-provider variables win
over them for agent turns. All values are encrypted at rest.

Changes apply to the next agent turn, new terminals and commands (including git
and gh operations), and repository setup, which receives freshly resolved values
on each run. Existing processes, terminals, and cached provider runtimes keep
their launch environment until recreated. Removing an override restores the
daemon's original value. Runtime output is forwarded as-is, so commands and
providers can print these values.

The server's gh login provides GitHub credentials, Git HTTPS and SSH access,
and commit identity to non-primary hosts. The primary host uses its local Git
authentication unless a user supplies an explicit global or project GH_TOKEN.
The built-in GH_TOKEN row reports logged in, not logged in, or overridden; a
custom GH_TOKEN overrides it. No credentials are installed in images or global
Git config. `pult settings general machineGitCredentialsEnabled false` (the
automatic GH_TOKEN switch in Settings → Environment variables) stops forwarding
the server's gh credentials; `true` enables it again. This does not log the
server out or suppress an explicit custom GH_TOKEN.

Resume interrupted threads after a restart is available in Settings → General (default off). Toggle it with `pult settings general resumeThreadsAfterRestart true` or `false`, or through the SDK’s `system.updateGeneralSettings`. Existing experiment opt-ins are preserved.
