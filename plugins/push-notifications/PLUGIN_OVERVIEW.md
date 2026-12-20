Get a notification when an agent asks a question, finishes a turn, or stops on an error. Plugins and the CLI can send their own too. Choose mobile, web, and desktop delivery independently in Settings → Push notifications.

## Delivery

Mobile devices get Expo push, even when the app is closed. Browsers and the desktop app get system notifications while a tab or window is open; web needs HTTPS (or localhost) and permission.

Each thread has a level: `all`, `input-only` (no finished turns), or `muted`. It uses its own level, else `childLevel` for children, else `defaultLevel`; an ancestor's level caps it, so muting a parent mutes its subtree.

Clicking a notification opens its thread. On macOS, desktop notifications for an approval or a single question carry answer buttons and Reply; a failed answer opens the thread.

While a Pult window or tab is visible and focused, **When Pult is focused** decides: Banner and sound skips only the thread in the focused pane, Badge and dot only shows no banner, and Off also holds the thread's notifications on every channel while any client was focused and used in the last 2 minutes. **Don't send to my phone while I'm at the computer** skips mobile and web delivery for 2 minutes after the last activity in a desktop app window. Read, archived, deleted, and hidden threads are suppressed, and reading a thread anywhere clears its notifications everywhere.

## Thread menu

Every thread menu has a **Notifications** entry: Default, All activity, Needs input only, Muted. It shows the current level and notes when a parent limits it.

## Settings

- `mobileEnabled` / **Mobile notifications**: send to registered phones and tablets. Default: true.
- `webEnabled` / **Web notifications**: notify connected browsers with permission. Default: true.
- `desktopEnabled` / **Desktop notifications**: notify running desktop clients. Default: true.
- `foregroundMode` / **When Pult is focused**: `full`, `quiet`, or `off`. Default: `full`.
- `skipMobileAtComputer` / **Don't send to my phone while I'm at the computer**. Default: false.
- `notificationActions` / **Answer from notifications**: buttons and Reply on macOS desktop notifications. Default: true.
- **Mac notification sound** (`macSound`) defaults to `Auto`. In **Background event sounds on macOS**, choose Two notes, Chime, Descending, or Silent for each event. Click the speaker to listen on this device. Test notifications and messages use Glass. A saved choice of System, Glass, Ripple, Tick, or Silent overrides all event sounds. To use the individual sounds again, select Auto or run `pult plugin config push-notifications set macSound Auto`.
- `defaultLevel` / **Default notifications**: `all`, `input-only`, or `muted`, for threads you haven't set. Default: `all`.
- `childLevel` / **Child thread notifications**: `inherit` (same as `defaultLevel`), `all`, `input-only`, or `muted`. Default: `input-only`.
- `expoPushUrl` / **Expo push relay URL**: mobile relay endpoint. Defaults to `https://exp.host/--/api/v2/push/send`.

Channel switches apply to this server and save immediately. Browser permission is granted per device with **Allow notifications**. **Send test notification** confirms broadcast, not OS display.

## CLI and SDK

`pult push-notifications` manages mobile devices, shows status and presence, sends and tests notifications, answers a pending interaction like a notification button, and reads or sets a thread's level; `pult plugin config push-notifications` changes the settings above. The bundled `push-notifications` skill documents every command and RPC method. Plugins and agents send notifications with the discoverable `notifications.send` RPC; `pult plugin rpc inspect push-notifications notifications.send` prints its schemas. Permission requests still require a click in the target client.
