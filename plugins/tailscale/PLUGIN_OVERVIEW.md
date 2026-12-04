Reach this Pult privately at `https://<machine>.<tailnet>.ts.net` through Tailscale Serve. Your tailnet is the access boundary: only devices on your tailnet that its access rules allow can reach the address, over WireGuard with a real TLS certificate.

## What you get

- **Open on your phone.** Choose the iPhone icon in the sidebar and scan the QR code with a phone on the same tailnet. `pult tailscale qr` prints the code and address after verifying that HTTPS reaches this server.

- **Connect from Pult.** Settings → Tailscale → **Connect** (or `pult tailscale connect`) starts sign-in and completes Serve after authorization. On macOS with the Homebrew CLI, it can start a separate userspace daemon, compatible with the Tunnelblick route. It needs no administrator command. Follow **Sign in** to authorize in your browser.
- **Managed session lifetime.** This daemon's authentication lives in memory. It stops on Pult exit or plugin reload/disable, and its temporary files are removed. Sign in again after restarting. Closing the window keeps the application running. Existing system or other userspace services remain externally managed.

- **One-click setup.** Settings → Tailscale → **Set up** (or `pult tailscale setup`) runs `tailscale serve --bg --https=443 <Pult's loopback address>` on the server's machine. When another service already uses port 443, Pult uses its own port instead (for example `https://<machine>.<tailnet>.ts.net:38986`). It never replaces a Serve mapping it didn't create.
- **Adopts what you already have.** If you set up Tailscale Serve for Pult by hand, the plugin finds that mapping and uses it as it is.
- **Status** in Settings and `pult tailscale status`: the address, your tailnet, whether the address answers over HTTPS, and what to fix when it doesn't (install or sign in to Tailscale, turn on MagicDNS or HTTPS certificates).
- **No `PULT_APP_URL` needed.** Once Serve reaches Pult, Pult accepts the address as its own, so browsers on your tailnet can open it right away.
- **A machine access route.** Choose Tailscale as the connection method in Settings → Machines, and new execution machines on the same tailnet enroll over this address.
- `pult tailscale connect`, `pult tailscale status`, `pult tailscale setup`, and `pult tailscale teardown`. Add `--json` for machine-readable output. SDK clients call the plugin's `connect` RPC through `sdk.plugins.callRpc` with the discovered output schema.

## How it works

The plugin runs the `tailscale` CLI by its absolute path and normally checks status every 30 seconds. During a requested connection it checks once per second and finishes Serve after sign-in. It remembers the mapping it created, and **Remove** or `pult tailscale teardown` removes only that one and cancels pending automatic setup. External mappings stay in place when Pult stops; a managed daemon stops with Pult. Mappings you made yourself are never changed.

## Requirements

Tailscale installed and signed in on the server's machine, with MagicDNS and HTTPS certificates turned on in your tailnet's DNS settings. On Linux, Serve changes need root or an operator: run `sudo tailscale set --operator=$USER` once. Devices that open the address must be on the same tailnet. Do not turn on Tailscale Funnel for Pult: that makes it public on the internet.
