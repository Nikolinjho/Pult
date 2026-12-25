# tailscale (`pult--tailscale`)

Settings → iPhone displays a QR code after the private HTTPS address passes the
Pult server identity check. Scan it on a phone connected to the same tailnet.
With Funnel on, **Connect phone** shows a one-time code instead: it signs the
phone in without a password, works once and expires after 2 minutes.
Both screens show a tree first: click it and its leaves form the code, click
again to bring the tree back. The season follows the date and can be changed
below the tree; the device remembers the choice. Without WebGL the plain QR code
is shown.
`pult tailscale qr` prints the code in the terminal. With `--json` it returns
`{url, svg, kind, linkId, expiresAt}`; `linkId` and `expiresAt` are null for the
private address. The plugin RPC `qr` returns the same object, or null until
ready, and creates a new one-time code on every call while Funnel is on. The RPC
`qrState` with `{linkId}` returns `waiting`, `used` or `expired`.

Built-in plugin (installed and enabled by default) that makes the Pult
server reachable at `https://<machine>.<tailnet>.ts.net` through Tailscale
Serve, and offers that address as the `tailscale` server access provider.

## Pieces

- `src/tailscale-cli.ts` finds the `tailscale` CLI by absolute path (plugin
  workers don't get the launcher's PATH) and runs it with `execFile`.
  `PULT_TAILSCALE_CLI` names a binary to use instead.
- `src/connection.ts` starts an owned macOS userspace daemon when the CLI has
  a sibling `tailscaled`. It keeps its state file in the plugin's data folder
  (0700 directory, 0600 file) so the login survives restarts, uses a private
  temporary socket, and sets `TS_BIND_TO_INTERFACE_BY_ROUTE=1`. The monitor
  restarts it on plugin start when a saved login exists. Dispose terminates
  only this child and removes its temporary files.
- `src/funnel-probe.ts` checks the sign-in gate: directly on Pult's remote
  access listener with the public Host, and from outside through the public
  Funnel address. Only a 401 carrying this Pult's `x-pult-gate` id counts.
  Explicit `PULT_TAILSCALE_SOCKET` connections remain externally managed.
- `src/serve-config.ts` parses `tailscale status --json` (BackendState,
  `Self.DNSName`, `CurrentTailnet.MagicDNSEnabled`, `CertDomains`) and
  `tailscale serve status --json`, and finds an HTTPS mapping whose `/`
  handler proxies to Pult's loopback port.
- `src/tailscale.ts` holds the state machine: status (cached for 5 s for
  `availability()`, which never waits for the HTTPS probe), setup, and
  teardown, and connection reconciliation. Connect starts sign-in with
  `tailscale up --json --timeout=5s`; `AuthURL` is validated as HTTPS at the
  CLI boundary. The monitor completes Serve after login, including after
  DNS/HTTPS prerequisites are enabled. Writes are serialized and concurrent
  Connect calls are deduplicated. It records the mapping it created in
  `pult.storage.kv` (`owned-serve-mapping`: `{ port, target }`) and only ever
  turns off a mapping that still matches that record.
- `src/plugin.ts` registers the provider, the RPC (`connect`, `status`, `qr`, `setup`,
  `teardown`), the CLI, a 30 s poll that publishes changes on the `tailscale`
  realtime channel and calls `pult.experimental_serverAccess.recheck()` when
  availability changes.

The monitor checks once per second during a requested connection. `status`
does not initiate login or start a daemon. With a managed daemon, the HTTPS
probe connects through its socket using `tailscale nc`, verifies the certificate
for the Serve hostname, and compares the remote and loopback `/health` launch IDs. Stopping/disabling the plugin
stops its own daemon; external services and their mappings remain untouched.
Managed sessions need sign-in again after plugin reload or application exit.

SDK callers use `sdk.plugins.callRpc({ pluginId: "pult--tailscale", method:
"connect", input: null, outputSchema })`. The same controller handles UI,
CLI, and RPC; `canConnect` and `managed` are explicit status booleans.

## Tests

`pnpm exec turbo run test --filter=pult-plugin-pult--tailscale` runs against
`src/testing/fake-tailscale.ts`, an in-memory CLI that models the node state
and the Serve config. Nothing touches a real tailnet.
