# Browser Tools

Default Pult agent tools for the built-in browser, powered by Playwright 1.64.
The plugin is bundled, installed and enabled by default as `pult--browser-tools`.
It uses the public Plugin SDK browser-control and host RPC APIs.

| Tool               | Result                                                                |
| ------------------ | --------------------------------------------------------------------- |
| `browser_tabs`     | Native tabs owned by the calling thread and their exact targets       |
| `browser_snapshot` | Semantic page tree, frame hierarchy, element refs and snapshot ID     |
| `browser_frames`   | Frame names, ancestry and URLs                                        |
| `browser_inspect`  | Element text, attributes, accessibility description, state and bounds |
| `browser_click`    | Click the selected ref and return a fresh snapshot                    |
| `browser_fill`     | Fill the selected ref and return a fresh snapshot                     |
| `browser_errors`   | Console errors, uncaught exceptions and failed requests of the page   |
| `browser_release`  | Disconnect and release control, preserving the user tab               |

List tabs first, then pass a returned target to snapshot. Refs come from
Playwright's public `ariaSnapshotJSON({ mode: "ai" })` API and resolve through
`getByRef`, including refs inside iframes. Snapshot IDs are scoped to the
caller. A new snapshot, navigation, disconnect, expiry or takeover invalidates
older IDs. Commands serialize within a connection. Actions never reacquire
control or guess another element after an invalid reference.

The host worker retains a Playwright connection for the duration of the lease.
The server owns scope checks, lease acquisition and cleanup. Endpoints travel
only from the server to the selected browser host and are redacted from errors.
The plugin connects with `noDefaults: true`; browser download policy and
isolated contexts remain outside the scoped bridge. It launches no external
browser and installs no browser binaries.

## Page errors

`browser_errors` merges repeated errors into one entry with a count and keeps up
to 100 different errors. A new document clears the list, navigation inside the
application does not. Requests that the page cancels itself are left out. Query
strings, credentials, tokens and values of password fields are removed from
every field. Errors from before the connection come from Chrome's replay, where
a failed request is only a console error. `reload: true` collects the complete
list from page load and returns a new snapshot ID.

## Interface check

The interface check is a setting for each project. It adds instructions to
threads created after it was turned on: open the page, read the errors, look at
an image, fix what the change broke and show the last image. It is off by
default. The setting lives in the plugin's key-value storage under
`auto-check`. After a restart the plugin reads the project's threads to tell
earlier threads from new ones. Until it reads them, it adds no instructions.
Side chats never get them.

```sh
pult browser-tools auto-check on --project <id> --url http://localhost:3000
pult browser-tools auto-check status --project <id>
pult browser-tools auto-check off --project <id>
```

## Commands and checks

CLI and typed plugin RPC expose the same operations. Use
`pult browser-tools --help` and command-specific help for exact flags. Control
ends when the thread settles, the lease expires, the user takes over or the
plugin is disabled. Cleanup preserves user tabs.

Verification:

```sh
pnpm exec turbo run test typecheck build --filter=pult-plugin-pult--browser-tools
```

Live checks use a separately built Pult instance and its built-in tabs. Check
main and cross-origin iframe trees, inspect an element, fill and click with
observable results, reject an old snapshot, take over the tab and verify
cleanup. The native browser session and user profile remain in Pult.

Before updating the running core, append `--harness` to the native smoke task.
It runs the production plugin server, CLI and host handlers through the official
SDK harness while forwarding browser leases to the real Pult server. It does not
install the new plugin or restart the main application. Without `--harness`,
the task uses the installed `pult browser-tools` command.

Use `--harness --built` to run the same native checks against compiled server
and the single host artifact that the daemon receives. Both harness modes use real Pult tabs and real Playwright
connections; no fake browser is involved.

The generator embeds the pinned Playwright distribution, its license and runtime
assets as a compressed archive inside the host artifact. The daemon transfers
one file; the host unpacks the library into its SDK worker temp directory.
The daemon removes that directory when the worker ends. No host wire changes
or installed node_modules are required. Native `--built` checks use the real daemon PluginHostManager to verify,
cache and execute only host.mjs in a child process before connecting to Pult.
