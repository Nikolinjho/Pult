# Built-in browser automation

Browser Tools is enabled by default. Use its native `browser_tabs`, `browser_snapshot`, `browser_frames`, `browser_inspect`, `browser_click`, `browser_fill`, `browser_errors`, and `browser_release` tools to read and control pages in Pult. Follow its browser-tools skill: select an exact tab from discovery, use the current snapshot's element refs, and use the fresh snapshot returned after clicking or filling. The equivalent commands are available under `pult browser-tools`.

`browser_errors` lists console errors, uncaught exceptions and failed requests of the page. Set `reload` to `true` (`pult browser-tools errors <snapshot-id> --reload`) to collect all errors from page load. The reload returns a new snapshot ID.

`pult browser-tools auto-check on --project <id> [--url <address>]` asks agents in new threads of the project to open and check the page after they change the interface. `auto-check off` and `auto-check status` take the same `--project`. Change this setting only when the user asks for it.

`pult browser` is the experimental core API for integrations controlling Pult desktop tabs. It exposes tab leases and private CDP connections. The optional Browser Automation plugin provides separate `pult browser-automation` session commands; another plugin can use the same core connection independently.

Start with `pult browser instances --host <host-id> --json`. For every tab/control operation provide `--host <host-id> --instance <instance-id> --generation <generation> --thread <thread-id>`. The browser host can differ from the agent host. Never infer an active desktop window.

- `tabs`: list native tabs and their control state.
- `create [--url <http(s)-url>] [--reveal]`: create a tab in the Pult browser profile, with the user's signed-in cookies. Defaults: hidden, about:blank.
- `acquire <tab-ids...> --controller <label> [--ttl-ms <ms>]`: acquire exclusive tab control. It reveals the first tab only when the owning thread is already focused; it never switches threads or activates a desktop window. Default expiry is five minutes, maximum thirty minutes. Controlled tabs carry the Pult browser profile's signed-in authority.
- `connection <lease-id> --output <new-file>`: write private connection JSON with mode 0600 on the CLI host. The loopback WebSocket endpoint is usable only on the browser host. Pass it privately to an integration worker; never expose it through a shared port or chat output.
- `release <lease-id>`: revoke automation while keeping tabs open.
- `reveal <tab-id>`: open the side panel and select the existing native tab only if its thread is already focused; otherwise leave the current view unchanged.
- `capture <tab-id> --output <new-file>`: save a bounded JPEG to the CLI host without focusing the tab.
- `close <tab-id>`: explicitly close that native tab.
- `watch`: print changed tab snapshots every two seconds until interrupted. Disconnects report errors; this is not a lossless event log.

For Playwright, pass the connection's `wsEndpoint` to `chromium.connectOverCDP(wsEndpoint, { noDefaults: true })`. Use the existing browser context and its pages. This leaves download handling with the desktop browser.

Cookie import copies signed-in sessions from a browser installed on the desktop host into the Pult browser profile. These two commands take `--host`, `--instance`, and `--generation` but no `--thread`:

- `import-sources`: combine known-browser entries (Chrome, Chromium, Helium (macOS), Edge, Brave, Vivaldi, Opera, Arc (macOS), Dia (macOS), Firefox, Zen, Safari (macOS)) with automatically detected Chromium/Firefox cookie stores, their profiles with cookie counts, and why one is unavailable (`notInstalled`, `browserRunning`, `needsFullDiskAccess`, `needsKeychainApproval`, `unsupportedPlatform`).
- `import-cookies --from <source-id> --profile <directory>`: read that profile's cookie store and write it into the Pult browser profile. The source browser must be quit first. macOS prompts for Keychain access for Chromium browsers and needs Full Disk Access for Safari. The result reports imported and skipped counts plus skipped hosts; `ok: false` carries a reason. A one-time copy, never a sync; partitioned cookies and non-default Firefox containers are skipped. Desktop only (macOS and Linux). Use the exact source ID returned by `import-sources`; additional stores have stable opaque `storage-…` IDs.

Discovery finds known browsers plus other Chromium and Firefox cookie stores in standard per-user locations, including Flatpak and Snap; it reads no encryption secrets and excludes Pult's own desktop profile. Arbitrary custom locations, other cookie formats, and custom encryption are not supported. Refresh rescans.

## Automatic sign-in

The desktop app on macOS can sign in to saved sites in the Pult browser. The user saves each site in the Pult window. No command reads or accepts a username or a password. The passwords are in the macOS Keychain. Do not read them from there. If the Keychain already has an item for the site, the form offers it, and the user confirms it.

When a browser tab shows the sign-in form of a site that is not saved, Pult opens the same form in its window. The user can save the site, sign in one time, or turn off this offer for the site. If the user signs in, the tab returns to the requested page.

If the site asks for a one-time code, Pult shows a window for the code and waits for the user for up to five minutes. The user enters the code there, and Pult finishes the sign-in. Pult does not save the code. No command reads or accepts a code. Do not ask the user to send the code to you. Pult cannot complete a passkey step or an approval in a phone app. For these, the user signs in manually.

When a page shows a sign-in form, do these steps:

1. Run `pult browser logins sign-in <url>`. Allow seven minutes for the command, because it waits for the one-time code.
2. If the result is `signed-in`, open the page again.
3. If the result is `needs-user`, run `pult browser logins list` and find the site:
   - If its status is `needs-user`, ask the user to sign in from the Pult window.
   - If the site is disabled, tell the user that automatic sign-in is off.
   - If the status is different, make sure that the site opens. The site can be unreachable, or its form is not the sign-in form.
4. If the result is `not-saved`, the command opens the sign-in form in the Pult window. Ask the user to complete the form. When the user answers, open the page again. Do not run the command again: the user can sign in without saving the site. If the command says that the form is not open, run `pult browser logins add <url>`.

These commands take `--host`, `--instance`, and `--generation` but no `--thread`:

- `logins list`: show each saved origin, whether it is enabled, and its status. The status is `never`, `signed-in`, or `needs-user` with a reason.
- `logins sign-in <url>`: wait for sign-in to the origin of the address. The wait includes the time in which the user enters a one-time code. The command exits with code 1 for `needs-user` and `not-saved`. For `not-saved`, it opens the sign-in form with that address, and the JSON output has `formOpened`.
- `logins enable <url>`, `logins disable <url>`, `logins remove <url>`: change the saved site. `remove` also deletes its password. `enable` does not clear a `needs-user` stop. Only the user can clear a stop or allow HTTP, in the Pult window.
- `logins add [url]`: open the sign-in form in the Pult window. The command does not submit the form.

All commands support JSON output. In plugin code use `pult.sdk.experimental_desktopBrowsers`; the Plugin Guide documents the typed surface. Stop/Take over revokes native control; stopping the owning thread also releases its server control leases. Old connection generations cannot control replacement windows.

Cloud browsers are not supported. Headless Chrome on an enrolled host belongs to the Browser Automation plugin.
