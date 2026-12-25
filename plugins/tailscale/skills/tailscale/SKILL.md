---
name: tailscale
description: "Connect Tailscale, check, set up, or remove private Tailscale Serve access to Pult, or turn public Funnel access behind Pult's sign-in gate on or off, with pult tailscale."
---

# Tailscale

Settings → iPhone displays a QR code after the address is verified. When Funnel
is on, **Connect phone** shows a one-time sign-in code (`kind: "public"`): the
phone that scans it first is signed in at once, without a password or approval.
The code expires after 2 minutes. Otherwise the code holds the private tailnet
address (`kind: "tailnet"`), for a phone on the same tailnet. Both screens show
a tree first: the user clicks it to see the code.
`pult tailscale qr` prints the code in the terminal. With `--json` it returns
`{url, svg, kind, linkId, expiresAt}`. The plugin RPC `qr` returns the same
object, or null until ready; `qrState` with `{linkId}` returns `waiting`, `used`
or `expired`. While Funnel is on, the code gives full access to Pult: run `qr`
only when the user asks, and never put its URL in messages, files or logs.

The tailscale plugin makes this Pult reachable at
`https://<machine>.<tailnet>.ts.net` through Tailscale Serve. On the Serve
route the tailnet is the access boundary; there is no Pult sign-in on it.

- `pult tailscale connect [--json]` connects Tailscale and sets up Serve after
  sign-in. On macOS, when the Homebrew `tailscale` CLI has a sibling
  `tailscaled`, Pult can start a private userspace service itself. It uses
  `TS_BIND_TO_INTERFACE_BY_ROUTE=1`, a separate socket, and a state file in
  the plugin's data folder (`plugins/pult--tailscale/files/tailscaled/`, mode
  0700, file 0600).
  An explicit `PULT_TAILSCALE_SOCKET` remains externally managed. It never
  starts the GUI or changes a system or another userspace service. While logged out,
  `adminUrl` is the HTTPS sign-in link. Open it for user authentication;
  never request an auth key in chat. The running plugin completes Serve
  after authentication. The managed daemon stops with Pult, but its sign-in is
  saved: on the next start the plugin restarts it without a new sign-in,
  including after reinstalling Pult. Closing a window keeps Pult running.
  Status adds explicit `canConnect` and `managed` booleans.

- `pult tailscale status [--json]` prints the state, the address, the tailnet,
  whether `https://<address>/health` answers from this Pult, and what to fix.
  States: `not-installed`, `not-running`, `logged-out`, `needs-approval`,
  `needs-magicdns`, `needs-https` (turn it on at `adminUrl`), `not-served`
  (run setup), `conflict` (443 and Pult's own port are both used by other
  services), `served`, `error`. `--json` adds `serve` (`port`, `url`,
  `owner` `pult` | `adopted`, `funnel`) and `https` (`ok`, `error`).
- `pult tailscale setup [--json]` runs
  `tailscale serve --bg --yes --https=443 <Pult's loopback URL>` on the server's
  machine, or `--https=<Pult's port>` (for example 38886) when 443 is taken. A
  port counts as taken when Tailscale Serve already uses it or something
  already listens on this machine's tailnet address at that port, so it never
  replaces another service's mapping or shadows Pult bound to every interface.
  A mapping to Pult made by hand is adopted unchanged.
- `pult tailscale teardown [--json]` removes only the mapping Pult created; it
  refuses to remove an adopted one and prints the `tailscale serve` command
  that would.

Only run `connect`, `setup`, `teardown`, or `funnel-on|funnel-off` when the user
asks: these change the server machine's Tailscale configuration.

Status only reads; it never starts a service or initiates sign-in. The plugin
changes Serve on `setup`, `teardown`, or after an explicit `connect`.
Stopping/disabling it leaves external services and their mappings in place.
It stops its own daemon and removes its temporary files. Remove also cancels
a pending connection's automatic Serve setup.

SDK callers use `sdk.plugins.callRpc({ pluginId: "pult--tailscale", method:
"connect", input: null, outputSchema })`, with the status schema from RPC
discovery. UI, CLI, and SDK calls share the same operation.

On Linux, a `setup` that fails with an operator message needs
`sudo tailscale set --operator=$USER` on the server's machine first.

## Public access (Funnel)

For a phone that cannot join the tailnet, Funnel makes Pult public at
`https://<machine>.<tailnet>.ts.net`, always behind Pult's own sign-in gate.

- `pult tailscale funnel-on [--json]` refuses unless remote access is on
  (`pult remote enable`). A password is optional.
  It points Funnel at Pult's separate sign-in listener, never at the main
  port, checks locally that the listener answers 401, runs
  `tailscale funnel --bg --yes --https=<port> <listener>`, then checks from
  outside that an anonymous request gets 401 before reporting success. If the
  public address answers without asking to sign in, it turns Funnel off and
  fails. If the address does not answer yet, `funnel.state` is `verifying`
  and the monitor keeps checking. Port 443 is preferred; Pult's own Serve
  mapping on 443 moves to Pult's port so both routes keep working; otherwise
  8443 or 10000.
- `pult tailscale funnel-off [--json]` turns it off. `teardown` also does.
- `pult tailscale funnel-status [--json]` prints `funnel` (`state` `off` |
  `on` | `verifying` | `blocked`, `url`, `port`, `message`).
- The monitor turns Funnel off by itself when remote access is disabled, and retargets it when the listener port changes.

Only run `funnel-on` when the user asks: it publishes the server to the
internet. A Funnel made by hand that points at Pult's main port is refused by
Pult (403); `status` explains how to replace it.

The plugin is installed and enabled by default. After removal, restore it in
Settings → iPhone or run `pult plugin install tailscale`.

Once `status` is `served`, Pult accepts the address as a request host without
`PULT_APP_URL`, and it is the server access provider `tailscale`. To enroll new
machines over it, choose Tailscale as the connection method in Settings →
Machines, or run `pult settings general defaultMachineAccess tailscale`.
