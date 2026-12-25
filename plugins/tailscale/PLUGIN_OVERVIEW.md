Reach this Pult privately at `https://<machine>.<tailnet>.ts.net` through Tailscale Serve. Your tailnet is the access boundary: only devices on your tailnet that its access rules allow can reach the address, over WireGuard with a real TLS certificate.

## What you get

- **Open on your phone.** Choose the iPhone icon in the sidebar, click the tree to turn it into a QR code, and scan it with a phone on the same tailnet. The tree changes with the seasons. `pult tailscale qr` prints the code and address after verifying that HTTPS reaches this server.

- **Connect from Pult.** Settings → Tailscale → **Connect** (or `pult tailscale connect`) starts sign-in and completes Serve after authorization. On macOS with the Homebrew CLI, it can start a separate userspace daemon, compatible with the Tunnelblick route. It needs no administrator command. Follow **Sign in** to authorize in your browser.
- **Stays signed in.** The managed daemon stops with Pult, but its sign-in is saved in Pult's data folder with owner-only permissions, so it reconnects by itself after Pult restarts or is reinstalled. Existing system or other userspace services remain externally managed.
- **Public access (Funnel), behind sign-in.** For a phone that can't join your tailnet, **Turn on** under Public access (or `pult tailscale funnel-on`) publishes Pult at its ts.net address through Tailscale Funnel. It only works behind Pult's sign-in gate (Settings → Remote access): **Connect phone** in Settings → iPhone shows a one-time QR code that signs the phone in. Pult checks from outside that an anonymous request gets 401 before it reports success, and turns Funnel off by itself if the gate goes off. `pult tailscale funnel-off` and **Remove** turn it off.

- **One-click setup.** Settings → Tailscale → **Set up** (or `pult tailscale setup`) runs `tailscale serve --bg --https=443 <Pult's loopback address>` on the server's machine. When another service already uses port 443, Pult uses its own port instead (for example `https://<machine>.<tailnet>.ts.net:38986`). It never replaces a Serve mapping it didn't create.
- **Adopts what you already have.** If you set up Tailscale Serve for Pult by hand, the plugin finds that mapping and uses it as it is.
- **Status** in Settings and `pult tailscale status`: the address, your tailnet, whether the address answers over HTTPS, and what to fix when it doesn't (install or sign in to Tailscale, turn on MagicDNS or HTTPS certificates).
- **No `PULT_APP_URL` needed.** Once Serve reaches Pult, Pult accepts the address as its own, so browsers on your tailnet can open it right away.
- **A machine access route.** Choose Tailscale as the connection method in Settings → Machines, and new execution machines on the same tailnet enroll over this address.
- `pult tailscale connect`, `pult tailscale status`, `pult tailscale setup`, `pult tailscale teardown`, and `pult tailscale funnel-on|funnel-off|funnel-status`. Add `--json` for machine-readable output. SDK clients call the plugin's `connect` RPC through `sdk.plugins.callRpc` with the discovered output schema.

## How it works

The plugin runs the `tailscale` CLI by its absolute path and normally checks status every 30 seconds. During a requested connection it checks once per second and finishes Serve after sign-in. It remembers the mapping it created, and **Remove** or `pult tailscale teardown` removes only that one and cancels pending automatic setup. External mappings stay in place when Pult stops; a managed daemon stops with Pult. Mappings you made yourself are never changed.

## Requirements

Tailscale installed and signed in on the server's machine, with MagicDNS and HTTPS certificates turned on in your tailnet's DNS settings. On Linux, Serve changes need root or an operator: run `sudo tailscale set --operator=$USER` once. Devices that open the private address must be on the same tailnet. Funnel needs Funnel enabled for your tailnet in the Tailscale admin console. Never point a Funnel you make by hand at Pult: Pult refuses public traffic on its main port.
