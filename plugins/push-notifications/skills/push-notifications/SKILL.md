---
name: push-notifications
description: "Register mobile devices, toggle mobile, web, and desktop notification channels, choose what happens while Pult is focused or you're at the computer, answer approvals and questions from notifications, set per-thread notification levels, send a notification from the CLI or another plugin, or test delivery for Pult push notifications."
---

# Push notifications

The plugin notifies when a thread asks a question, finishes a turn, or stops on
an error, and anyone can send their own through the same channels. Mobile devices receive Expo push messages even when the app is
closed. Web and desktop clients receive system notifications only while a pult
tab or app window stays open, and each browser grants permission separately in
the plugin settings. When a notified
thread is read on any client the plugin sends registered devices a silent push
and tells open web and desktop clients to close the thread's notifications.

```sh
pult push-notifications status [--json]
pult push-notifications list [--json]
pult push-notifications add --token <expo-push-token> --platform <ios|android> --label <device-name> [--json]
pult push-notifications remove <id> [--json]
pult push-notifications test <web|desktop> [--json]
pult push-notifications send --title <text> [--body <text>] [--thread <thread>] [--json]
pult push-notifications thread <thread> [--level inherit|all|input-only|muted]
pult push-notifications answer <thread> <interaction> (--decision allow_once|allow_for_session|deny | --option <value> | --reply <text>) [--json]
pult plugin config push-notifications set foregroundMode <full|quiet|off>
pult plugin config push-notifications set skipMobileAtComputer <true|false>
pult plugin config push-notifications set notificationActions <true|false>
pult plugin config push-notifications set <mobileEnabled|webEnabled|desktopEnabled> <true|false>
pult plugin config push-notifications set macSound <Auto|System|Glass|Ripple|Tick|Silent>
pult plugin rpc call push-notifications notificationSounds.get --input-file <path>
pult plugin rpc call push-notifications notificationSounds.set --input-file <path>
pult plugin config push-notifications set defaultLevel <all|input-only|muted>
pult plugin config push-notifications set childLevel <inherit|all|input-only|muted>
pult plugin config push-notifications set expoPushUrl <url>
```

- `add` upserts by token: a known token refreshes its label and last-seen time
  and keeps its id. Expo tokens that are no longer registered are removed after
  a failed delivery.
- `list` shows token suffixes only.
- On macOS, `macSound` defaults to `Auto`. This mode uses a separate sound for
  each event. Test notifications and messages use `Glass`. Other modes use one
  sound for all notifications. `Silent` keeps the banner without sound.
- Use `sdk.plugins.callRpc` or the CLI to read or change the event sounds.
  The CLI reads the input from the specified JSON file.
  - For `notificationSounds.get`, use `{}`. The result maps each event to its sound.
  - For `notificationSounds.set`, use an input such as
    `{"kind":"thread-error","sound":"Silent"}`. The result is `{"ok":true}`.
    The other events keep their sounds.
  - The defaults are `TwoNotes` for `pending-interaction`, `Chime` for
    `turn-finished`, and `Descending` for `thread-error`. Each event accepts
    any of these sounds or `Silent`.
- `foregroundMode` applies while a Pult window or tab is visible and focused.
  `full` (default) shows banners with sound except for the thread in the
  focused pane. `quiet` shows no web or desktop banner; the unread dot and
  dock badge remain. `off` additionally holds thread notifications on every
  channel, mobile included, while any web or desktop client is focused and was
  used in the last 2 minutes. `send` is not held.
- `skipMobileAtComputer` (default `false`) skips mobile and web delivery while
  a desktop app window was focused and used in the last 2 minutes. `status`
  shows `focusedNow`, `atComputer`, and `lastDesktopActiveAt`.
- `notificationActions` (default `true`) puts answer buttons on macOS desktop
  notifications: Allow once, Allow for session, Deny (Approve plan, Keep
  planning for plans), and a single question's options plus Reply when it
  accepts text. Browsers, other desktop platforms, and phones show none; a
  click opens the thread.
- `answer` resolves a pending interaction the way those buttons do, through
  the same resolve route as the thread view. It fails with `not_pending` once
  the interaction is answered and `invalid_answer` for a decision the approval
  does not offer, an unknown option, a reply to a question without free text,
  or an interaction with several questions. `pult thread interactions` covers
  every other interaction.
- The three channel switches default to `true` and apply immediately to this
  server. `pult plugin disable push-notifications` stops all delivery.
- `test` broadcasts to every connected, permitted client of that type and
  fails when the channel is disabled. Success confirms the broadcast, not that
  the OS showed a banner; system notification settings can still suppress it.
- `send` delivers to every enabled channel, like a thread notification, and
  prints the channels it reached: `web` and `desktop` when they are on, and
  `mobile` when Expo accepted at least one device. The title is cut to 80
  characters and the body to 180. With `--thread`, a click opens that thread;
  without it, a click opens pult. It fails with `not_delivered` when no channel
  received it and `thread_not_found` for an unknown or deleted thread. Thread
  notification levels don't apply.
- `thread` prints a thread's resolved notification level and its source;
  `--level` sets the thread's own level. A thread uses its own level, else
  `childLevel` if it has a parent (default `input-only`; `inherit` follows
  `defaultLevel`), else `defaultLevel` (default `all`). Every ancestor's own
  level also caps its child threads. `all` notifies on finished turns too,
  `input-only` keeps questions, approvals, and errors only, and `muted` sends
  nothing.

A plugin sends the same notification from its server code with:

```ts
const { channels } = await pult.sdk.plugins.callRpc({
  pluginId: "push-notifications",
  method: "notifications.send",
  input: { title: "Deploy failed", body: "api-prod rolled back", threadId },
  outputSchema: z.object({
    ok: z.literal(true),
    channels: z.array(z.enum(["web", "desktop", "mobile"])),
  }),
});
```

`body` and `threadId` are optional. An empty `channels` means nothing was
delivered. `pult plugin rpc inspect push-notifications notifications.send`
prints the published input and output schemas.

Every command takes `--help`. A failure with `--json` prints
`{ "ok": false, "error": { "code", "message" } }` on stdout and the readable
text on stderr.

Change the Mac sound through the same settings API with
`sdk.plugins.updateSettings({ pluginId: "push-notifications", values: { macSound: "Ripple" } })`.
`sdk.plugins.callRpc`
also takes `notifications.test` (`{ channel }`), `notifications.answer`
(`{ threadId, interactionId, answer }` with `answer` one of
`{ kind: "decision", decision }`, `{ kind: "option", value }`, or
`{ kind: "reply", text }`), `presence.report`
(`{ clientId, channel, focused }`, sent by open clients), `threadNotifications.list`
(`{ threadIds }`, up to 200), and `threadNotifications.set`
(`{ threadId, level }`). Permission requests still require a click in the
target client.

Inspect `status` before changing a channel, and change only the requested
channel or device.
