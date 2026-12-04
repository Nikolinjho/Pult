---
name: tailscale
description: "Connect Tailscale, check, set up, or remove private Tailscale Serve access to Pult with pult tailscale."
---

# Tailscale

Settings → iPhone displays a QR code after the private HTTPS address passes the
Pult server identity check. Scan it on a phone connected to the same tailnet.
`pult tailscale qr` prints the code in the terminal. With `--json` it returns
`{url, svg}`. The plugin RPC `qr` returns the same object, or null until ready.

The tailscale plugin makes this Pult reachable at
`https://<machine>.<tailnet>.ts.net` through Tailscale Serve. The tailnet is
the access boundary; there is no Pult sign-in on this route.

- `pult tailscale connect [--json]` connects Tailscale and sets up Serve after
  sign-in. On macOS, when the Homebrew `tailscale` CLI has a sibling
  `tailscaled`, Pult can start a private userspace service itself. It uses
  `TS_BIND_TO_INTERFACE_BY_ROUTE=1`, a separate socket, and `--state=mem:`.
  An explicit `PULT_TAILSCALE_SOCKET` remains externally managed. It never
  starts the GUI or changes a system or another userspace service. While logged out,
  `adminUrl` is the HTTPS sign-in link. Open it for user authentication;
  never request an auth key in chat. The running plugin completes Serve
  after authentication. Managed sessions end on Pult exit or plugin
  reload/disable; sign in again after restarting. Closing a window keeps
  Pult running. Status adds explicit `canConnect` and `managed` booleans.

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

Only run `connect`, `setup`, or `teardown` when the user asks: these change the server
machine's Tailscale configuration.

Status only reads; it never starts a service or initiates sign-in. The plugin
changes Serve on `setup`, `teardown`, or after an explicit `connect`.
Stopping/disabling it leaves external services and their mappings in place.
It stops its own daemon and removes its temporary files. Remove also cancels
a pending connection's automatic Serve setup.

SDK callers use `sdk.plugins.callRpc({ pluginId: "pult--tailscale", method:
"connect", input: null, outputSchema })`, with the status schema from RPC
discovery. UI, CLI, and SDK calls share the same operation.

On Linux, a `setup` that fails with an operator message needs
`sudo tailscale set --operator=$USER` on the server's machine first. Never turn
on Tailscale Funnel for Pult; `status` warns when it is on.

The plugin is installed and enabled by default. After removal, restore it in
Settings → iPhone or run `pult plugin install tailscale`.

Once `status` is `served`, Pult accepts the address as a request host without
`PULT_APP_URL`, and it is the server access provider `tailscale`. To enroll new
machines over it, choose Tailscale as the connection method in Settings →
Machines, or run `pult settings general defaultMachineAccess tailscale`.
