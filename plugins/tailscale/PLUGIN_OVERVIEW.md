Reach this Pult privately at `https://<machine>.<tailnet>.ts.net` through Tailscale Serve. Your tailnet is the access boundary: only devices that its access rules allow can open the address.

## What you get

- **Open on your phone.** Choose the iPhone icon in the sidebar, click the tree to turn it into a QR code, and scan it with a phone on the same tailnet.
- **Connect from Pult.** Settings → Tailscale → **Connect** starts sign-in and finishes the setup after you authorize in the browser. The sign-in survives a Pult restart.
- **One-click setup.** If Tailscale already runs on this machine, **Set up** publishes the address. Pult adopts a mapping you made for it by hand and never changes the mappings of other services.
- **Status.** Settings shows whether the address answers over HTTPS and what to fix when it doesn't.
- **A route for machines.** Choose Tailscale as the connection method in Settings → Machines to enroll new machines on the same tailnet.
- **Public access, behind sign-in.** For a phone that can't join your tailnet, **Turn on** under Public access publishes Pult through Tailscale Funnel. It needs Pult's sign-in gate (Settings → Remote access) and turns off by itself if the gate goes off.

Agents and scripts can do the same with `pult tailscale`.

## Requirements

Tailscale on the server's machine, with MagicDNS and HTTPS certificates turned on for your tailnet. On Linux, run `sudo tailscale set --operator=$USER` once. Public access also needs Funnel enabled in the Tailscale admin console. Never point a Funnel you make by hand at Pult: Pult refuses public traffic on its main port.
