# Using Pult on multiple devices

There are two separate ways to use more than one device with Pult:

- A browser device is a control surface for one Pult server. It can view projects,
  send prompts, and manage threads, but it does not execute them.
- An execution machine runs a host daemon. One Pult server can dispatch project
  sources and thread environments across several enrolled machines.

You can use either story independently or combine them.

In both stories one computer runs the Pult server. It stores your threads, the
database, and settings, and every browser and execution machine connects to it.
Pick a computer that stays on, such as a desktop, home server, or VM: while the
server machine is asleep or off, nothing can reach Pult and running threads may
stop. Settings → Machines badges it `server` once several machines are
connected, `pult machine list` shows `server` in its Role column, and the server
machine cannot be removed.

## Open Pult from another browser

Pult has no hosted relay. The optional cloud relay (`apps/connect` with its
account backend in `apps/web`) stays in the source tree for teams that deploy it
themselves; it has no default address, ships no sign-in plugin, and nothing
starts until a relay address is configured (`PULT_CONNECT_BASE_URL`).

For a private tailnet route, open the iPhone icon in the sidebar and choose
**Set up**. When the address has been verified, a tree appears: click it to show
the QR code, then scan the code on a phone connected to the same tailnet. The CLI can show the same address:

```bash
pult tailscale setup
pult tailscale qr
```

If the service is stopped or signed out, choose **Connect** (or run
`pult tailscale connect`) and follow **Sign in**. On macOS with the Homebrew
CLI, Pult can start a separate userspace service itself. After authentication,
it sets up the private address automatically. The managed service stops with
Pult, but its sign-in is saved in Pult's data folder (owner-only permissions),
so it reconnects by itself after Pult restarts or is reinstalled. Existing
system and other userspace services are left externally managed.

Setup publishes pult through Tailscale Serve at
`https://<machine>.<tailnet>.ts.net` (on pult's own port, such as `:38886`, when
another service already uses 443), and pult accepts that address without
`PULT_APP_URL`. A Serve mapping to pult that you made by hand is adopted unchanged. Tailscale must be installed
and signed in on the server's machine, with MagicDNS and HTTPS certificates on
in the tailnet; `pult tailscale status` says what is missing. **Remove** (or
`pult tailscale teardown`) turns off only the mapping Pult created. Tailscale ACLs
are the access boundary for this route. To open Pult from a device that cannot
join the tailnet, use the gated Funnel route below, never a hand-made Funnel or
another public proxy to Pult's main port.

### Open Pult from a phone outside the tailnet (Funnel with sign-in)

When a phone cannot run Tailscale (for example because another VPN is always
on), Pult can be public at `https://<machine>.<tailnet>.ts.net` through
Tailscale Funnel, behind a sign-in that Pult enforces itself:

1. Settings → Remote access → **Allow sign-in from other devices**.
   CLI: `pult remote enable`. A password is optional.
2. Settings → Tailscale → Public access → **Turn on**, or
   `pult tailscale funnel-on`. Funnel must be allowed for the tailnet in the
   Tailscale admin console.
3. Settings → iPhone → **Connect phone**, click the tree to show the QR code,
   then scan it with the phone camera. Pult opens already signed in. `pult tailscale qr` shows the
   same kind of code in the terminal, and `pult remote sign-in-link` prints the
   link itself.

A device that cannot scan the code can use a password instead: **Set password**
in Settings → Remote access (at least 12 characters, only from the server's
machine) or `pult remote password set`. After the password it shows a six-digit
code; this machine shows "Allow iPhone (Safari) to access Pult?" with the same
code. Choose **Allow** (or `pult remote approve <code>`). A signed-in device can
add a passkey for Face ID at `/remote-auth/sign-in`.

How it is protected:

- Funnel points at a second loopback listener that exists only while remote
  access is on. Every request arriving there is treated as remote, whatever its
  source address or headers, so a proxied public request is never mistaken for
  this machine. Requests on the main port that carry Tailscale's Funnel header
  are refused, which blocks a Funnel aimed at the main port by mistake.
- Without a valid device session, API and WebSocket requests get 401 and pages
  get the sign-in page. Machine enrollment, `/internal`, installers and the
  remote access management API are not reachable through the listener at all.
- Sessions are HttpOnly, Secure, SameSite=Strict cookies bound to an approved
  device; they expire after 30 days and after 7 idle days. Revoking a device
  ends its sessions and removes its passkeys.
- A QR code carries a random 256-bit token that works once and expires after 2
  minutes. Whoever scans it first is signed in without approval, so show it only
  to your own phone. The token sits in the URL fragment, which browsers do not
  send to servers; Pult keeps only its hash, in memory, and drops all codes when
  remote access is turned off.
- State-changing requests and WebSockets must come from the public origin
  (`Origin` checked, cross-site `Sec-Fetch-Site` refused); CORS allows only that
  origin, and only the registered public host is accepted.
- Failed sign-ins are rate limited per client and lock all sign-in after
  repeated failures until the lock expires or `pult remote unlock`. Sign-ins,
  approvals and denied requests are in Settings → Remote access and
  `pult remote audit`. Passwords are stored as scrypt hashes; no secret is
  placed in logs.
- `funnel-on` refuses while the gate is off, checks that the listener answers
  401, and checks from outside that an anonymous request gets 401 before it
  reports success. The plugin turns Funnel off when remote access is turned off,
  and `pult remote disable` closes the listener
  immediately.

What remains exposed: anyone can reach the sign-in page and try passwords
(within the rate limits), and a signed-in device has the same power as this
machine's user, including running commands. Approve only devices you are
signing in with, prefer passkeys, and revoke lost devices.

Existing remote host daemons that target a direct tailnet IP or
`http://<machine>.<tailnet>.ts.net:38886` must migrate before restarting an
upgraded server. Set up the Tailscale plugin, choose Tailscale as the
connection method in Settings → Machines, and re-run the Add machine
installer.

For compatibility only, `npx pult-app --server-bind-host 0.0.0.0` restores direct
IPv4 network access. The public API is unauthenticated and permits command
execution and file reads, so use wildcard binding only behind a trusted network
boundary and never through a public proxy; use the gated Funnel route above
for public access.

Inside a container, `0.0.0.0` listens on the container's IPv4 interfaces; the
container runtime must still publish that port to the host (for example,
`docker run -p 3000:3000 ...`). Host firewall and upstream network rules also
remain separate from Pult's bind setting.

### Use editors installed on the browser device

Local editor integration is optional. It connects the remote Pult page to the
loopback-only helper started by the Pult desktop app or `npx pult-app` on the
computer running the browser. The helper discovers installed editors and opens
paths without exposing its API to the network.

If that browser should open work-host files in its local editor, first make
sure Pult is running on the browser device. Verify `ssh <work-host>` succeeds
there, then map the server/work-host to that SSH target:

```bash
npx pult-app client ssh-target set <pult-server-origin> <ssh-target> --host-id <work-host-id>
```

Copy the work-host ID from `pult machine list`. `--host-id` may be omitted when
the server has exactly one machine. A browser running on an enrolled execution
machine needs no SSH mapping for that same machine: connected daemons report
their helper ports to the server, and the browser discovers the matching local
helper after you enable integration.

Then open Settings → Files in that browser and enable **Local editor
integration**. The browser may ask once for permission to connect to software
on the computer. Pult does not request that permission during normal remote page
loads; it is only needed for discovering and launching local editors.

If Settings reports that it cannot connect to the helper:

1. Confirm the Pult desktop app or `npx pult-app` is running on the browser device.
2. Confirm the browser allows local network access for the Pult page.
3. A helper enrolled with this exact server trusts its origin automatically.
   For a separate local Pult helper serving a custom HTTPS or Tailscale browser,
   configure that exact origin with
   `npx pult-app config set PULT_APP_URL <origin>` and restart Pult.
4. Return to Settings → Files and choose **Retry**.

Phones and tablets need no helper; editor-launch actions are simply unavailable.

## Use the Pult mobile app

The mobile client in `apps/mobile` is not shipped. It can still be built from
source and pointed at a Pult server by direct URL (Tailscale Serve or
`--server-bind-host 0.0.0.0`), with the same caveats as a browser. Pairing
through a cloud relay works only against a relay you deploy yourself. What the
phone cannot do is listed in
[platform-support.md](platform-support.md#mobile-app).

### Push notifications on a self-hosted server

The built-in Push notifications plugin sends each notification's thread title
and a short plain-text preview through Expo, so a self-hosted server must reach
`https://exp.host`; it needs no Apple or Google key. An Expo push token can only
send notifications to one app installation, but treat it as private. Device
commands are in the `push-notifications` plugin skill; the relay URL and proxy
settings are in [configuration.md](configuration.md).

## Point the desktop app at another Pult

The desktop app's Server menu lists "This Mac" and a custom URL. When you select
a remote server, the app stops starting a Pult server on this Mac. It starts one
again only when you select "This Mac".

A remote server has no realtime link for keybindings and theme. The app re-reads
them when it starts, when it becomes active, and every five minutes.

## Add an execution machine

Open Settings → Machines and choose Add a machine. Run the generated one-line
installer on the computer that should
execute work. Choose Windows in the dialog for a PowerShell command; a Windows
machine needs Node.js 22.19 or newer and Git for Windows, and its daemon starts
when you sign in to Windows. It installs and enrolls a host daemon. To reach
the server from another machine, set up the Tailscale plugin and
choose Tailscale as the connection method in Settings → Machines, so the
installer targets `https://<machine>.<tailnet>.ts.net`; the loopback listener
is not directly reachable from another machine. When
the server URL is a loopback or unspecified address, the dialog does not show an
installer. It asks you to set up machine access first by choosing the address
machines should use. Once access is ready, the dialog also names the server
machine the new machine will depend on.

The installer always installs the exact host-only `pult-app` package exposed by
that server at `/install/pult-app.tgz`: the host daemon, provider/plugin workers,
native host dependencies, and bundled `pult` CLI, but no web app or server. A
`pult-app` already on PATH, or the npm registry, is used only when the server
provides no package. The installer verifies the route's SHA-256 digest and
skips reinstalling an identical artifact. Like `/install.sh`, the package route
is public. npm installs the package into the machine's Pult data directory, not
its system-wide global prefix, so enrollment needs neither `sudo` nor a PATH
change.

Each joined server gets its own daemon instance, data directory
(`~/.pult-machines/<server-host>`, override with `PULT_DATA_DIR` when running the
installer), local API port, and launchd/systemd service. The installer persists
the selected port in that data directory. Subsequent runs reuse it; pass
`--host-daemon-port <port>` to the installer to override the selection. One machine can therefore
serve several Pult servers at once, and joining never touches a full local Pult
install's `~/.pult`. Each instance keeps its own `pult-app` under that data
directory and self-updates against its own server, so servers running different
Pult versions on one machine remain isolated.

On Linux, the installer uses the current user's systemd manager (or a system
unit when run as root on a non-container systemd host). If the user bus is
unavailable on a systemd host, installation fails before enrolling or creating
a unit; rerun it from a systemd user session. In containers and on machines without systemd
as init, the installer runs a detached daemon instead. Set
`PULT_INSTALL_SKIP_SERVICE=1` only when a detached daemon is acceptable: no
service starts it after a reboot. The temporary daemon used
for a first join is not supervised. When the installer starts a previously
joined daemon without a service, its launcher restarts it after crashes and
self-updates while the launcher remains running.

The installed launchd/systemd service enables `--auto-update`. If session open
reports a newer server protocol, the daemon downloads the server artifact,
verifies its SHA-256 digest, updates its private install, then exits so the
service manager restarts it. Failed attempts fall back to normal reconnect behavior with a persisted
exponential retry backoff from 5 seconds to 5 minutes. Settings → Machines and
`pult machine retry-update <id-or-name>` can bypass the current backoff. A daemon
never downgrades itself to an older server protocol. To opt out, remove
`--auto-update` from
`~/Library/LaunchAgents/dev.pult.host-daemon.<server>.plist` or
`~/.config/systemd/user/pult-host-daemon-<server>.service`, then reload the
service.

After it connects:

1. To create a project from that machine, choose New project, select the
   machine, and browse to its folder. To map an existing project there instead,
   add its path or clone source in project settings.
2. Select the machine when creating a thread, or use `pult thread spawn --machine
<id-or-name> ...`.
3. Inspect enrolled machines with `pult machine list`.

Machine names are conveniences and may be duplicated; CLI targeting by name
requires an unambiguous match. IDs are always accepted. Removing a machine from
Settings stops Pult from dispatching new work to it.

Browser access and execution remain independent: opening Pult on a laptop does
not enroll that laptop, and enrolling it as a machine does not expose the Pult UI.
