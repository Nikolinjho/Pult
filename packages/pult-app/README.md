<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://github.com/user-attachments/assets/e40bda56-54a4-47f8-a417-6bbadf2e5b40">
    <source media="(prefers-color-scheme: light)" srcset="https://github.com/user-attachments/assets/4d9d02fb-c179-449b-a38a-041955143232">
    <img alt="Pult" src="https://github.com/user-attachments/assets/4d9d02fb-c179-449b-a38a-041955143232" width="128">
  </picture>
</p>

# Pult

[![npm version](https://img.shields.io/npm/v/pult-app.svg)](https://www.npmjs.com/package/pult-app)

Pult is an agentic IDE that builds itself. It can control, customize, and automate
itself, laying the groundwork for your own software factory.

This package provides the `npx pult-app` launcher, bundled `pult` CLI entry, and
Node SDK export. Every surface — the web app, CLI, and HTTP API — is a
first-class way to drive Pult. Work runs in threads you can follow live, steer at
any point, or hand off to another agent.

> Note: Pult is in active development. Workflows and surfaces are still evolving.

## Quick Start

Pult runs from npm and orchestrates coding agents you already have installed.

### Prerequisites

- Node.js 22.19, 24, or 26.
- Git.
- At least one supported agent provider: [Claude Code](https://docs.anthropic.com/en/docs/claude-code), [Codex](https://developers.openai.com/codex/cli), Cursor via ACP, [Pi](https://github.com/earendil-works/pi/tree/main/packages/coding-agent), or another ACP-compatible agent.

If you already use one of these providers, Pult will pick up your existing
credentials. If you use multiple providers, you can mix and match per task.

### Supported host environments

- macOS
- Linux

<details>
<summary>Windows via Ubuntu on WSL2</summary>

Run all `pult` commands inside WSL2, install Node.js, Git, and your provider CLIs
inside that WSL2 distro, and use Linux-style paths such as `/home/me/repo` or
`/mnt/c/Users/me/repo`.

Inside WSL2, use Linux paths rather than drive-letter or UNC paths. Repos
inside the WSL filesystem are recommended;
`/mnt/c/...` is intentionally supported so you can keep an existing Windows
checkout, but it is slower and less reliable for file watching.

</details>

### Install and run

```bash
npx pult-app@latest
```

Then open: `http://localhost:38886`

To opt into the automated nightly channel:

```bash
npx pult-app@nightly
```

Nightly versions are built from `main` and may be unstable. The `nightly`
dist-tag moves independently of the stable `latest` tag.

npm 12 and later block dependency install scripts by default. Pult needs those
scripts to build its native add-ons (`better-sqlite3`, `node-pty`,
`@parcel/watcher`). Without them Pult stops at startup with
`Could not locate the bindings file`. If your npm version is 12 or later, allow
the scripts for the install:

```bash
npx --allow-scripts=better-sqlite3,node-pty,@parcel/watcher pult-app@latest
```

Or set the policy once for all global installs:

```bash
npm config set allow-scripts=better-sqlite3,node-pty,@parcel/watcher --location=user
```

`npx pult-app@latest` downloads the published `pult-app` package, starts the server and
local host daemon, and serves the web app. It stores Pult-managed state under
`~/.local/share/pult/` by default. If either managed child process exits unexpectedly, the
launcher restarts that child without stopping the other one. Press `Ctrl+C` in
the terminal to stop both processes and exit with status `0`.

If another live Pult owns the runtime record for the same data directory and a
healthy server answers on the configured local address, startup exits with
status `1` without starting either child process. The existing instance keeps
running. A runtime record without a healthy server does not prevent startup.

Application logs rotate in `logs/server.N.log` and `logs/host-daemon.N.log`
under the data directory, keeping the five newest files per service. Output that
bypasses the logger, such as startup errors and crashes, goes directly to
`logs/server-stdio.log` and `logs/host-daemon-stdio.log`. These files append
across restarts; when one is over 10 MB as a service starts, it is renamed to
`-stdio.1.log`, replacing the previous one. The launcher prints status and log
locations without forwarding service output to the terminal, so a stalled
terminal cannot block service logging. To follow everything with the default
data directory:

```bash
tail -F ~/.local/share/pult/logs/*.log
```

Launcher status output is plain when stdout is redirected, including in CI.
Set `FORCE_COLOR=1` to request color or `NO_COLOR=1` to disable it; `NO_COLOR`
takes precedence. In-place progress updates require a stdout TTY.

The same output capture applies to `pult-server` and `pult-host-daemon`.

To stop a Pult that runs in another terminal or in the background:

```bash
npx pult-app stop
```

`stop` reads `pult-app-runtime.json` from the data directory, confirms that the
recorded process really is that launcher, then stops it. Pass `--data-dir` when
the Pult you want to stop does not use the default `~/.local/share/pult/`.

### The `pult` command

To control Pult from outside Pult, open **Settings → General → Command line** and
choose **Install** next to **pult CLI**. Threads in Pult already have `pult`; this
is for your own terminals, scripts, and agents running outside Pult, such as
Claude Code or Codex. Pult links a launcher from `~/.local/share/pult/bin/pult` into a folder on
your PATH (`~/.local/bin` on Linux; `/opt/homebrew/bin`, `/usr/local/bin`, or
`~/.local/bin` on macOS). On Windows it adds `~/.local/share/pult/bin` to your user PATH;
open a new terminal afterwards. **Remove** takes it off again. Pult leaves any
other `pult` you already have in place.

From a terminal, before `pult` is on your PATH:

```bash
npx --package pult-app pult settings cli-command install
```

### Updating from the app

When Pult has an update, Settings → Updates shows an **Update** button (or run
`pult updates app apply`). Pult downloads the new version into
`~/.local/share/pult/app-versions/`, restarts into it, and reconnects the page. Pult does not
roll back: if the new version fails to start, run a newer release
(`npx pult-app@latest`) or fix the cause. Later `npx pult-app` runs use the newer
installed version; pass `--bundled` to run the copy npx downloaded instead.
Start Pult with `--no-in-app-updates` to turn in-app updates off.

After the server moves to another machine, the old data directory keeps
`server-moved.json`. `pult-app` there starts no server: it runs this computer's
host daemon against the new server address in `config.json`, restarting it when
it exits, and answers the old server port. API requests get `410 server_moved`
with the new address; browser pages redirect to it for a direct address or link
to it for Pult connect. While a move back to this computer is in progress
(`server-import.json`), it frees that port for the incoming server. When
`server-moved.json` goes away, after that move completes or `pult server unlock`,
it starts the server and co-located daemon again. `pult-server` exits with status
`3` instead of starting, except for the incoming server of a move back.

From the app, add or open a project, start a thread, and choose the provider
you want that thread to use.

## CLI

The package also exposes the `pult` CLI for an already-running Pult server:

```bash
npx --package pult-app pult --help
```

The CLI uses the same `PULT_SERVER_URL` and Pult config resolution as the SDK. When
unset, it targets the default local packaged server at
`http://127.0.0.1:38886`.

## Scripting with the SDK

The package also exposes a Node SDK for scripts that drive an already-running
Pult server:

```ts
import { PULTSdk } from "pult-app";

const pult = new PULTSdk();
const thread = await pult.threads.spawn({
  projectId: "proj_personal",
  environment: { type: "host", workspace: { type: "personal" } },
  prompt: "Summarize my active pult work.",
});
await pult.threads.wait({ threadId: String(thread.id), status: "idle" });
console.log(await pult.threads.output({ threadId: String(thread.id) }));
```

`new PULTSdk()` uses the same `PULT_SERVER_URL` and Pult config resolution as the
CLI. Pass `new PULTSdk({ baseUrl: "http://host:38886" })` for remote or test
targets (see the remote-access note below). Scripts launched by Pult already receive `PULT_SERVER_URL` and
`PULT_THREAD_ID` in their environment.

## Provider Credentials

Pult uses whichever providers you have configured. Common providers:

| Provider       | Setup                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `codex`        | Install the [Codex CLI](https://developers.openai.com/codex/cli). Then run `codex login` or configure credentials per the Codex docs.                                                                                           |
| `claude-code`  | Install [Claude Code](https://docs.anthropic.com/en/docs/claude-code) and authenticate per its docs.                                                                                                                            |
| `cursor`       | Install [Cursor's agent CLI](https://cursor.com/cli) (`cursor-agent`) and authenticate per Cursor's docs.                                                                                                                       |
| `pi`           | Install [Pi](https://github.com/earendil-works/pi/tree/main/packages/coding-agent) with `npm install -g @earendil-works/pi-coding-agent` (0.84.3 or newer) and authenticate per its docs; Pult can run the install from Settings. |
| `opencode`     | Install [opencode](https://opencode.ai/) and authenticate per its docs.                                                                                                                                                         |
| `grok`         | Install [Grok Build](https://docs.x.ai/build/overview) and authenticate with `grok login` or `XAI_API_KEY`.                                                                                                                     |
| `hermes-agent` | Install [Hermes Agent](https://hermes-agent.nousresearch.com/docs/getting-started/installation), configure credentials with `hermes model`, then verify ACP with `hermes acp --check`.                                          |

Pult indexes the documented native skill roots for Codex, Claude Code, Pi,
Cursor, OpenCode, omp, Grok Build, and Hermes Agent. It includes user roots,
project roots, and compatibility roots such as `.agents/skills`. These skills
appear in the selected provider's `/` command menu. The Skills page and
`pult skill list` show the native skills of every enabled, installed provider,
and list a skill file that several of them read once, as Shared. Pult also
reads configured Pi, omp, Grok, and Hermes skill directories, plus enabled
provider plugin skills.

Pult reads Pi's global `~/.pi/agent` files and each workspace's `.pi` files.
This includes settings, credentials, models, packages, extensions, skills,
prompts, themes, and context files. Pi extensions can add models and tools.
Pult loads project resources only after Pi's saved or global trust policy approves
the workspace. An unresolved `ask` decision stays untrusted because Pult has no Pi
trust prompt.
You can still use the Pi CLI and `/login` to create this configuration.

Custom ACP agents are configured through the ACP providers plugin's
`customAgents` setting: `pult plugin config provider-acp set customAgents
'[...]'`. See the configuration docs for the optional `modelCli` and
`reasoningCli` or `nativeReasoning` reasoning settings. The optional
`nativeSkillRoots` field adds provider-native skills to the composer. Its
`user` paths resolve from the target host home directory. Its `project` paths
resolve from the selected workspace.
Top-level `sharedSkillRoots` uses the same `user` and `project` path format.
Pult lists these sources as read-only skills. Pult injects them into Codex, Claude,
Pi, and ACP threads. This permits one physical skill collection for Pult and a
standalone provider CLI.

## Configuration

Use `pult-app config` for persistent non-secret package settings under
`~/.local/share/pult/config.json`:

```bash
npx pult-app config set PULT_APP_URL https://<machine>.<tailnet>.ts.net
npx pult-app config list
npx pult-app config refresh
```

For remote access, use Pult connect or publish the default loopback listener with
Tailscale Serve. Direct tailnet or LAN access to port `38886` requires the
explicit, security-sensitive `--server-bind-host 0.0.0.0` compatibility option;
see the multiple-devices guide.

Use `pult-app client ssh-target` to configure local editor opens for remote
Pult servers under `~/.local/share/pult/client.json`. The target is the value that works after
`ssh`, such as `devbox` or `user@devbox`:

```bash
npx pult-app client ssh-target set https://pult.example.test devbox --host-id host_abc
npx pult-app client ssh-target list
```

Use `pult-app env` for provider credentials under `~/.local/share/pult/env.json`:

```bash
npx pult-app env set OPENAI_API_KEY <key>
npx pult-app env list
npx pult-app env unset OPENAI_API_KEY
```

`env list` redacts all values. Config and env writes ask a running local Pult
server to reload; if Pult is stopped, the values apply on the next start.

For all config keys, precedence, startup flags, and source-development `.env`
behavior, see the
[configuration docs](https://github.com/get-bb/bb/blob/main/docs/configuration.md).

## Further Reading

- [Main README](https://github.com/get-bb/bb#readme)
- [Platform support](https://github.com/get-bb/bb/blob/main/docs/platform-support.md)
- [Configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md)
- [Using Pult on multiple devices](https://github.com/get-bb/bb/blob/main/docs/multiple-devices.md)
- [Worktree setup and teardown scripts](https://github.com/get-bb/bb/blob/main/docs/worktrees.md)
