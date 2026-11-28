---
name: tailscale
description: "Check, set up, or remove Tailscale Serve access to Pult (https://<machine>.<tailnet>.ts.net) with pult tailscale."
---

# Tailscale

The tailscale plugin makes this Pult reachable at
`https://<machine>.<tailnet>.ts.net` through Tailscale Serve. The tailnet is
the access boundary; there is no Pult sign-in on this route.

- `pult tailscale status [--json]` prints the state, the address, the tailnet,
  whether `https://<address>/health` answers from this Pult, and what to fix.
  States: `not-installed`, `not-running`, `logged-out`, `needs-approval`,
  `needs-magicdns`, `needs-https` (turn it on at `adminUrl`), `not-served`
  (run setup), `conflict` (443 and Pult's own port are both used by other
  services), `served`, `error`. `--json` adds `serve` (`port`, `url`,
  `owner` `pult` | `adopted`, `funnel`) and `https` (`ok`, `error`).
- `pult tailscale setup [--json]` runs
  `tailscale serve --bg --yes --https=443 <Pult's loopback URL>` on the server's
  machine, or `--https=<pult's port>` (for example 38886) when 443 is taken. A
  port counts as taken when Tailscale Serve already uses it or something
  already listens on this machine's tailnet address at that port, so it never
  replaces another service's mapping or shadows Pult bound to every interface.
  A mapping to Pult made by hand is adopted unchanged.
- `pult tailscale teardown [--json]` removes only the mapping Pult created; it
  refuses to remove an adopted one and prints the `tailscale serve` command
  that would.

Only run `setup` or `teardown` when the user asks: both change the server
machine's Tailscale configuration.

The plugin changes Serve only on `setup` and `teardown`. Stopping Pult or
disabling the plugin (`pult plugin disable pult--tailscale`) leaves the mapping in
place; `teardown` (Settings → Tailscale → Remove) is how to turn it off.

On Linux, a `setup` that fails with an operator message needs
`sudo tailscale set --operator=$USER` on the server's machine first. Never turn
on Tailscale Funnel for Pult; `status` warns when it is on.

Install the plugin with `pult plugin install tailscale` (it is an official
plugin bundled with Pult but not installed by default).

Once `status` is `served`, Pult accepts the address as a request host without
`PULT_APP_URL`, and it is the server access provider `tailscale`. To enroll new
machines over it, choose Tailscale as the connection method in Settings →
Machines, or run `pult settings general defaultMachineAccess tailscale`.
